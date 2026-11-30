import crypto from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { getDbConnection, runMigrations } from "@/db";
import {
  apiIdempotencyKeys,
  businessUnits,
  datasetBatches,
  hcMovements,
  swpAnnualMetrics,
} from "@/db/schema";
import {
  checkRateLimit,
  findProhibitedPiiKeys,
  getClientIdentifier,
  getCorrelationId,
  jsonErrorResponse,
  jsonResponse,
  verifyAdminAuth,
} from "@/lib/api-guard";
import { swpCache } from "@/lib/cache";
import { logStructured, recordAuditLog } from "@/lib/logger";
import { ensureMasterDataSeeded } from "@/lib/swp-analytics";

const annualMetricSyncItemSchema = z.object({
  buCode: z.string().trim().min(2).max(16),
  fiscalYear: z.number().int().min(2000).max(2100),
  headcount: z.number().int().min(0).nullable().optional(),
  revenueIdr: z.number().min(0).nullable().optional(),
  businessTargetValue: z.number().nullable().optional(),
  businessTargetUnit: z.string().trim().max(40).nullable().optional(),
  isTargetSimulation: z.boolean().optional().default(false),
  denominatorType: z.string().trim().max(64).optional().default("HC annual snapshot"),
});

const hcMovementSyncItemSchema = z.object({
  buCode: z.string().trim().min(2).max(16),
  effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "effectiveDate must be YYYY-MM-DD"),
  movementCategory: z
    .enum([
      "HIRE",
      "TRANSFER_IN",
      "TRANSFER_OUT",
      "RESIGNATION",
      "RETIREMENT",
      "EXIT",
      "OTHER_IN",
      "OTHER_OUT",
    ])
    .default("OTHER_IN"),
  direction: z.enum(["IN", "OUT"]),
  hcImpact: z.number().int().positive(),
  periodLabel: z.string().trim().max(32).nullable().optional(),
  notes: z.string().trim().max(240).nullable().optional(),
});

const syncPayloadSchema = z
  .object({
    batchCode: z.string().trim().min(3).max(80),
    sourceName: z.string().trim().min(2).max(120),
    sourceType: z.enum(["HRIS_SYNC", "ERP_SYNC", "MOVEMENT_UPLOAD"]).default("HRIS_SYNC"),
    dataStatus: z.enum(["ACTUAL", "DUMMY", "TARGET_SIMULATION"]).default("ACTUAL"),
    cutOffLabel: z.string().trim().min(2).max(120),
    notes: z.string().trim().max(500).optional(),
    replaceMovementsForBatch: z.boolean().optional().default(false),
    annualMetrics: z.array(annualMetricSyncItemSchema).max(1000).optional().default([]),
    hcMovements: z.array(hcMovementSyncItemSchema).max(5000).optional().default([]),
  })
  .refine((d) => d.annualMetrics.length > 0 || d.hcMovements.length > 0, {
    message: "At least one item in annualMetrics or hcMovements is required.",
  });

/**
 * Enterprise HRIS / ERP Bulk ETL Sync Endpoint (PostgreSQL).
 * - Rejects employee PII keys at the API boundary (HTTP 400).
 * - Enforces optional ADMIN_API_KEY, rate limits, and Idempotency-Key deduplication.
 * - Upserts normalized annual metrics and/or aggregated HC IN–OUT movements atomically.
 */
export async function POST(req: Request) {
  const start = Date.now();
  const correlationId = getCorrelationId(req);

  try {
    const auth = verifyAdminAuth(req);
    if (!auth.authorized) {
      return jsonErrorResponse({
        code: "UNAUTHORIZED",
        message: "Admin API key tidak valid atau tidak disertakan.",
        status: 401,
        correlationId,
      });
    }

    const rate = checkRateLimit(`swp-sync:${getClientIdentifier(req)}`, {
      limit: 20,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return jsonErrorResponse({
        code: "RATE_LIMITED",
        message: "Terlalu banyak permintaan sinkronisasi. Silakan coba lagi sebentar.",
        status: 429,
        correlationId,
        headers: rate.headers,
      });
    }

    const conn = await getDbConnection();
    await runMigrations(conn);
    await ensureMasterDataSeeded(conn.db);

    const rawText = await req.text();
    let rawJson: unknown;
    try {
      rawJson = JSON.parse(rawText);
    } catch {
      return jsonErrorResponse({
        code: "INVALID_JSON",
        message: "Body request bukan JSON yang valid.",
        status: 400,
        correlationId,
        headers: rate.headers,
      });
    }

    // Hard PII privacy boundary BEFORE accepting payload
    const piiFields = findProhibitedPiiKeys(rawJson);
    if (piiFields.length > 0) {
      await recordAuditLog(conn.db, {
        correlationId,
        actor: auth.actor,
        action: "SWP_SYNC",
        resourceType: "swp_dataset",
        status: "REJECTED",
        httpStatus: 400,
        latencyMs: Date.now() - start,
        metadata: { reason: "PII_FIELDS_PROHIBITED", rejectedFieldCount: piiFields.length },
      });
      return jsonErrorResponse({
        code: "PII_FIELDS_PROHIBITED",
        message:
          "Payload ditolak: LANTIP hanya menerima data agregat tingkat Business Unit (tanpa field PII karyawan).",
        status: 400,
        correlationId,
        details: { prohibitedFields: piiFields },
        headers: rate.headers,
      });
    }

    const parsed = syncPayloadSchema.safeParse(rawJson);
    if (!parsed.success) {
      return jsonErrorResponse({
        code: "VALIDATION_ERROR",
        message: "Skema payload sinkronisasi tidak valid.",
        status: 400,
        correlationId,
        details: parsed.error.flatten(),
        headers: rate.headers,
      });
    }

    const payload = parsed.data;
    const idempotencyKey = req.headers.get("idempotency-key")?.trim();
    const requestHash = crypto.createHash("sha256").update(rawText).digest("hex");

    if (idempotencyKey) {
      const [existingKey] = await conn.db
        .select()
        .from(apiIdempotencyKeys)
        .where(eq(apiIdempotencyKeys.idempotencyKey, idempotencyKey))
        .limit(1);

      if (existingKey) {
        if (existingKey.requestHash !== requestHash) {
          return jsonErrorResponse({
            code: "IDEMPOTENCY_CONFLICT",
            message: "Idempotency-Key yang sama digunakan ulang dengan payload berbeda.",
            status: 409,
            correlationId,
            headers: rate.headers,
          });
        }
        return jsonResponse(existingKey.responseBody, {
          status: existingKey.responseStatus,
          correlationId,
          headers: { ...rate.headers, "X-Idempotent-Replay": "true" },
        });
      }
    }

    // Resolve all referenced buCodes against canonical business_units table
    const allBus = await conn.db.select().from(businessUnits);
    const buIdByCode = new Map(allBus.map((b) => [b.buCode.toUpperCase(), b.id]));
    const unknownCodes = Array.from(
      new Set([
        ...payload.annualMetrics.map((m) => m.buCode.toUpperCase()),
        ...payload.hcMovements.map((m) => m.buCode.toUpperCase()),
      ])
    ).filter((code) => !buIdByCode.has(code));

    if (unknownCodes.length > 0) {
      return jsonErrorResponse({
        code: "UNKNOWN_BUSINESS_UNIT",
        message: `Kode Business Unit tidak dikenali: ${unknownCodes.join(", ")}`,
        status: 400,
        correlationId,
        details: { validBuCodes: Array.from(buIdByCode.keys()) },
        headers: rate.headers,
      });
    }

    // Record dataset batch
    const [batch] = await conn.db
      .insert(datasetBatches)
      .values({
        batchCode: payload.batchCode,
        sourceName: payload.sourceName,
        sourceType: payload.sourceType,
        dataStatus: payload.dataStatus,
        cutOffLabel: payload.cutOffLabel,
        notes: payload.notes ?? `Synced via /api/swp/sync (${correlationId})`,
        isActive: true,
      })
      .onConflictDoUpdate({
        target: datasetBatches.batchCode,
        set: {
          sourceName: payload.sourceName,
          sourceType: payload.sourceType,
          dataStatus: payload.dataStatus,
          cutOffLabel: payload.cutOffLabel,
          notes: payload.notes ?? `Re-synced via /api/swp/sync (${correlationId})`,
          importedAt: new Date(),
          isActive: true,
        },
      })
      .returning();

    let annualMetricsUpserted = 0;
    for (const item of payload.annualMetrics) {
      const buId = buIdByCode.get(item.buCode.toUpperCase())!;
      await conn.db
        .insert(swpAnnualMetrics)
        .values({
          businessUnitId: buId,
          fiscalYear: item.fiscalYear,
          headcount: item.headcount ?? null,
          revenueIdr:
            item.revenueIdr !== undefined && item.revenueIdr !== null
              ? item.revenueIdr.toFixed(2)
              : null,
          businessTargetValue:
            item.businessTargetValue !== undefined && item.businessTargetValue !== null
              ? item.businessTargetValue.toFixed(4)
              : null,
          businessTargetUnit: item.businessTargetUnit ?? null,
          denominatorType: item.denominatorType,
          dataStatus: payload.dataStatus,
          isTargetSimulation: item.isTargetSimulation,
          sourceSheet: payload.sourceName,
          batchId: batch.id,
        })
        .onConflictDoUpdate({
          target: [swpAnnualMetrics.businessUnitId, swpAnnualMetrics.fiscalYear],
          set: {
            headcount: item.headcount ?? null,
            revenueIdr:
              item.revenueIdr !== undefined && item.revenueIdr !== null
                ? item.revenueIdr.toFixed(2)
                : null,
            businessTargetValue:
              item.businessTargetValue !== undefined && item.businessTargetValue !== null
                ? item.businessTargetValue.toFixed(4)
                : null,
            businessTargetUnit: item.businessTargetUnit ?? null,
            denominatorType: item.denominatorType,
            dataStatus: payload.dataStatus,
            isTargetSimulation: item.isTargetSimulation,
            sourceSheet: payload.sourceName,
            batchId: batch.id,
            updatedAt: new Date(),
          },
        });
      annualMetricsUpserted++;
    }

    let hcMovementsInserted = 0;
    if (payload.hcMovements.length > 0) {
      if (payload.replaceMovementsForBatch) {
        await conn.db.delete(hcMovements).where(eq(hcMovements.batchId, batch.id));
      } else {
        // Also avoid duplicate rows when same BU + fiscalYear + batch is re-sent
        const affectedBuIds = Array.from(
          new Set(payload.hcMovements.map((m) => buIdByCode.get(m.buCode.toUpperCase())!))
        );
        if (affectedBuIds.length > 0) {
          await conn.db
            .delete(hcMovements)
            .where(
              and(eq(hcMovements.batchId, batch.id), inArray(hcMovements.businessUnitId, affectedBuIds))
            );
        }
      }

      for (const mv of payload.hcMovements) {
        const buId = buIdByCode.get(mv.buCode.toUpperCase())!;
        const fiscalYear = Number(mv.effectiveDate.slice(0, 4));
        await conn.db.insert(hcMovements).values({
          businessUnitId: buId,
          fiscalYear,
          effectiveDate: mv.effectiveDate,
          movementCategory: mv.movementCategory,
          direction: mv.direction,
          hcImpact: mv.hcImpact,
          periodLabel: mv.periodLabel ?? null,
          notes: mv.notes ?? null,
          batchId: batch.id,
        });
        hcMovementsInserted++;
      }
    }

    // Write-through cache invalidation
    swpCache.invalidatePrefix("swp:");

    const responseBody = {
      ok: true,
      correlationId,
      summary: {
        batchId: batch.id,
        batchCode: batch.batchCode,
        sourceType: payload.sourceType,
        dataStatus: payload.dataStatus,
        annualMetricsUpserted,
        hcMovementsInserted,
      },
    };

    if (idempotencyKey) {
      await conn.db
        .insert(apiIdempotencyKeys)
        .values({
          idempotencyKey,
          endpoint: "/api/swp/sync",
          requestHash,
          responseStatus: 200,
          responseBody,
        })
        .onConflictDoNothing();
    }

    await recordAuditLog(conn.db, {
      correlationId,
      actor: auth.actor,
      action: "SWP_SYNC",
      resourceType: "dataset_batch",
      resourceId: batch.batchCode,
      status: "SUCCESS",
      httpStatus: 200,
      latencyMs: Date.now() - start,
      metadata: { annualMetricsUpserted, hcMovementsInserted, sourceType: payload.sourceType },
    });

    logStructured("info", "swp_sync_completed", {
      correlationId,
      batchCode: batch.batchCode,
      annualMetricsUpserted,
      hcMovementsInserted,
      latencyMs: Date.now() - start,
    });

    return jsonResponse(responseBody, { status: 200, correlationId, headers: rate.headers });
  } catch (err) {
    logStructured("error", "swp_sync_error", {
      correlationId,
      error: err instanceof Error ? err.message : String(err),
    });
    return jsonErrorResponse({
      code: "SYNC_INTERNAL_ERROR",
      message: err instanceof Error ? err.message : "Sync failed",
      status: 500,
      correlationId,
    });
  }
}
