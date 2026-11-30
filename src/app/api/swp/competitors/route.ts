import { z } from "zod";
import { getDbConnection, runMigrations } from "@/db";
import { ensureMasterDataSeeded } from "@/lib/swp-analytics";
import {
  benchmarkWithCompetitors,
  listCompetitorBenchmarks,
  upsertCompetitorBenchmark,
} from "@/lib/swp-benchmark";
import {
  getCorrelationId,
  jsonErrorResponse,
  verifyAdminAuth,
} from "@/lib/api-guard";
import { recordAuditLog } from "@/lib/logger";

export const runtime = "nodejs";

const upsertSchema = z.object({
  companyCode: z.string().trim().min(2).max(20),
  companyName: z.string().trim().min(2).max(160),
  ticker: z.string().trim().min(2).max(40),
  outlookIndustry: z.string().trim().min(2).max(60),
  country: z.string().trim().max(60).optional(),
  fiscalYear: z.number().int().min(2018).max(2030),
  revenueIdr: z.number().finite().nonnegative().nullable(),
  revenueOriginalText: z.string().trim().min(2).max(200),
  productionValue: z.number().finite().nonnegative().nullable(),
  productionUnit: z.string().trim().max(60).nullable(),
  productionMetricLabel: z.string().trim().max(120).nullable().optional(),
  headcount: z.number().int().positive().nullable(),
  headcountScope: z.string().trim().max(160).optional(),
  sourceName: z.string().trim().min(4).max(240),
  sourceUrl: z
    .string()
    .trim()
    .url()
    .refine((u) => u.startsWith("https://"), { message: "Source URL wajib menggunakan HTTPS." }),
  filingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format filingDate wajib YYYY-MM-DD."),
  notes: z.string().trim().max(600).nullable().optional(),
  verificationStatus: z
    .enum(["VERIFIED_PUBLIC_FILING", "UNVERIFIED", "ARCHIVED"])
    .optional(),
});

export async function GET(req: Request) {
  const correlationId = getCorrelationId(req);

  try {
    const conn = await getDbConnection();
    await runMigrations(conn);
    await ensureMasterDataSeeded(conn.db);

    const url = new URL(req.url);
    const bu = url.searchParams.get("bu")?.trim();
    const industry = url.searchParams.get("industry")?.trim() || undefined;
    const companyCode = url.searchParams.get("companyCode")?.trim() || undefined;

    if (bu) {
      const peerCountParam = url.searchParams.get("peerCount");
      const peerCount = peerCountParam ? Number(peerCountParam) : 3;
      const peersParam = url.searchParams.get("peers");
      const competitorQueries = peersParam
        ? peersParam
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean)
        : undefined;
      const includeInternalPeers = url.searchParams.get("includeInternalPeers") === "true";

      const result = await benchmarkWithCompetitors(conn.db, {
        buQuery: bu,
        peerCount: Number.isFinite(peerCount) ? peerCount : 3,
        competitorQueries,
        includeInternalPeers,
      });

      return Response.json(result, {
        status: result.found ? 200 : 404,
        headers: { "X-Correlation-ID": correlationId },
      });
    }

    const list = await listCompetitorBenchmarks(conn.db, { industry, companyCode });
    return Response.json(list, {
      status: 200,
      headers: { "X-Correlation-ID": correlationId },
    });
  } catch (err) {
    return jsonErrorResponse({
      code: "COMPETITOR_QUERY_ERROR",
      message: err instanceof Error ? err.message : "Gagal memuat data kompetitor.",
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
        message: "Header Authorization / X-Admin-Api-Key tidak valid.",
        status: 401,
        correlationId,
      });
    }

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return jsonErrorResponse({
        code: "INVALID_JSON",
        message: "Body harus berupa JSON yang valid.",
        status: 400,
        correlationId,
      });
    }

    const parsed = upsertSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonErrorResponse({
        code: "INVALID_COMPETITOR_PAYLOAD",
        message: "Data kompetitor tidak valid. Pastikan sourceName, sourceUrl (HTTPS), dan fiscalYear terisi.",
        status: 400,
        correlationId,
        details: parsed.error.flatten(),
      });
    }

    const conn = await getDbConnection();
    await runMigrations(conn);

    const saved = await upsertCompetitorBenchmark(conn.db, parsed.data);

    await recordAuditLog(conn.db, {
      correlationId,
      actor: auth.mode === "enforced" ? "admin-api-key" : "dev-admin",
      action: "UPSERT_COMPETITOR_BENCHMARK",
      resourceType: "competitor_benchmarks",
      resourceId: `${saved.companyCode}:${saved.fiscalYear}`,
      status: "SUCCESS",
      httpStatus: 200,
      latencyMs: Date.now() - start,
      metadata: {
        outlookIndustry: saved.outlookIndustry,
        sourceUrl: saved.sourceUrl,
      },
    });

    return Response.json(
      { ok: true, record: saved },
      { status: 200, headers: { "X-Correlation-ID": correlationId } }
    );
  } catch (err) {
    return jsonErrorResponse({
      code: "COMPETITOR_UPSERT_ERROR",
      message: err instanceof Error ? err.message : "Gagal menyimpan data kompetitor.",
      status: 500,
      correlationId,
    });
  }
}
