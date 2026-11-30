import { z } from "zod";
import { getDbConnection, runMigrations } from "@/db";
import { ensureMasterDataSeeded } from "@/lib/swp-analytics";
import {
  createOrUpdateOutlookSource,
  ensureOutlookSourcesSeeded,
  getIndustryOutlookData,
  listAllOutlookSources,
  setOutlookSourceStatus,
} from "@/lib/swp-outlook";
import {
  getCorrelationId,
  jsonErrorResponse,
  jsonResponse,
  verifyAdminAuth,
} from "@/lib/api-guard";
import { swpCache } from "@/lib/cache";
import { logStructured, recordAuditLog } from "@/lib/logger";

export const dynamic = "force-dynamic";

const createOutlookSchema = z.object({
  sourceCode: z.string().trim().min(3).max(64),
  outlookIndustry: z.string().trim().min(2).max(64),
  publisher: z.string().trim().min(2).max(120),
  publisherCategory: z.enum(["MULTILATERAL", "ENERGY_AGENCY", "REGULATOR", "INDUSTRY_RESEARCH"]),
  reportTitle: z.string().trim().min(3).max(200),
  publicationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  sourceUrl: z.string().url(),
  outlookHorizon: z.string().trim().min(4).max(80),
  verificationStatus: z.enum(["VERIFIED_APPROVED", "PENDING_REVIEW", "ARCHIVED"]).optional(),
  macroSignals: z.object({
    demand: z.string().min(1),
    pricingOrCommodity: z.string().min(1),
    regulation: z.string().min(1),
    technology: z.string().min(1),
    keyRisks: z.array(z.string()),
  }),
  workforceImplications: z.object({
    capacity: z.string().min(1),
    fixedVsVariable: z.string().min(1),
    productivityLens: z.string().min(1),
    capabilityRisks: z.array(z.string()),
  }),
  uncertaintyNotes: z.string().trim().min(5).max(800),
});

const patchOutlookSchema = z.object({
  sourceCode: z.string().trim().min(2).max(64),
  verificationStatus: z.enum(["VERIFIED_APPROVED", "PENDING_REVIEW", "ARCHIVED"]),
});

export async function GET(req: Request) {
  const correlationId = getCorrelationId(req);
  try {
    const conn = await getDbConnection();
    await runMigrations(conn);
    await ensureMasterDataSeeded(conn.db);
    await ensureOutlookSourcesSeeded(conn.db);

    const url = new URL(req.url);
    const industry = url.searchParams.get("industry");
    const bu = url.searchParams.get("bu");
    const horizon = url.searchParams.get("horizon") || "2027–2029";

    const cacheKey = `swp:outlook:${industry ?? ""}:${bu ?? ""}:${horizon}`;
    const cached = swpCache.get<unknown>(cacheKey);
    if (cached) {
      return jsonResponse(cached, { correlationId, headers: { "X-Cache": "HIT" } });
    }

    const data =
      industry || bu
        ? await getIndustryOutlookData(conn.db, {
            industryQuery: industry ?? undefined,
            buQuery: bu ?? undefined,
            horizon,
          })
        : await listAllOutlookSources(conn.db);

    swpCache.set(cacheKey, data, 60_000);
    return jsonResponse(data, { correlationId, headers: { "X-Cache": "MISS" } });
  } catch (err) {
    logStructured("error", "swp_outlook_get_error", {
      correlationId,
      error: err instanceof Error ? err.message : String(err),
    });
    return jsonErrorResponse({
      code: "OUTLOOK_LOAD_ERROR",
      message: err instanceof Error ? err.message : "Failed to load industry outlook",
      status: 500,
      correlationId,
    });
  }
}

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

    const conn = await getDbConnection();
    await runMigrations(conn);

    const raw = await req.json();
    const parsed = createOutlookSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonErrorResponse({
        code: "VALIDATION_ERROR",
        message: "Payload sumber outlook tidak valid.",
        status: 400,
        correlationId,
        details: parsed.error.flatten(),
      });
    }

    const saved = await createOrUpdateOutlookSource(conn.db, parsed.data);
    swpCache.invalidatePrefix("swp:outlook");

    await recordAuditLog(conn.db, {
      correlationId,
      actor: auth.actor,
      action: "OUTLOOK_SOURCE_UPSERT",
      resourceType: "industry_outlook_source",
      resourceId: saved.sourceCode,
      status: "SUCCESS",
      httpStatus: 201,
      latencyMs: Date.now() - start,
      metadata: { industry: saved.outlookIndustry, publisher: saved.publisher },
    });

    return jsonResponse({ ok: true, correlationId, source: saved }, { status: 201, correlationId });
  } catch (err) {
    return jsonErrorResponse({
      code: "OUTLOOK_UPSERT_ERROR",
      message: err instanceof Error ? err.message : "Invalid outlook source payload",
      status: 400,
      correlationId,
    });
  }
}

export async function PATCH(req: Request) {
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

    const conn = await getDbConnection();
    await runMigrations(conn);

    const parsed = patchOutlookSchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonErrorResponse({
        code: "VALIDATION_ERROR",
        message: "sourceCode dan verificationStatus wajib valid.",
        status: 400,
        correlationId,
        details: parsed.error.flatten(),
      });
    }

    const updated = await setOutlookSourceStatus(
      conn.db,
      parsed.data.sourceCode,
      parsed.data.verificationStatus
    );
    if (!updated) {
      return jsonErrorResponse({
        code: "NOT_FOUND",
        message: "Source code tidak ditemukan.",
        status: 404,
        correlationId,
      });
    }

    swpCache.invalidatePrefix("swp:outlook");

    await recordAuditLog(conn.db, {
      correlationId,
      actor: auth.actor,
      action: "OUTLOOK_STATUS_UPDATE",
      resourceType: "industry_outlook_source",
      resourceId: updated.sourceCode,
      status: "SUCCESS",
      httpStatus: 200,
      latencyMs: Date.now() - start,
      metadata: { verificationStatus: updated.verificationStatus },
    });

    return jsonResponse({ ok: true, correlationId, source: updated }, { status: 200, correlationId });
  } catch (err) {
    return jsonErrorResponse({
      code: "OUTLOOK_UPDATE_ERROR",
      message: err instanceof Error ? err.message : "Failed to update status",
      status: 500,
      correlationId,
    });
  }
}
