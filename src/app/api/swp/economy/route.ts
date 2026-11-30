import { getDbConnection, runMigrations } from "@/db";
import { ensureMasterDataSeeded } from "@/lib/swp-analytics";
import {
  ensureGlobalEconomySeeded,
  getGlobalEconomyDashboard,
  syncLiveGlobalEconomy,
} from "@/lib/global-economy";
import { generateSwpMacroForecast } from "@/lib/swp-forecast";
import {
  checkRateLimit,
  getClientIdentifier,
  getCorrelationId,
  jsonErrorResponse,
  jsonResponse,
  verifyAdminAuth,
} from "@/lib/api-guard";
import { swpCache } from "@/lib/cache";
import { logStructured, recordAuditLog } from "@/lib/logger";

export const dynamic = "force-dynamic";

const ALLOWED_METRICS = new Set(["productivity", "revenue", "headcount"]);

export async function GET(req: Request) {
  const correlationId = getCorrelationId(req);
  try {
    const conn = await getDbConnection();
    await runMigrations(conn);
    await ensureMasterDataSeeded(conn.db);
    await ensureGlobalEconomySeeded(conn.db);

    const url = new URL(req.url);
    const bu = url.searchParams.get("bu")?.trim() ?? "";
    const rawMetric = url.searchParams.get("metric")?.trim() ?? "productivity";
    const metric = (ALLOWED_METRICS.has(rawMetric) ? rawMetric : "productivity") as
      | "productivity"
      | "revenue"
      | "headcount";
    const horizonRaw = Number(url.searchParams.get("horizon") ?? 3);
    const horizonYears = Number.isFinite(horizonRaw)
      ? Math.max(1, Math.min(4, Math.round(horizonRaw)))
      : 3;

    // Normalized, whitelisted cache key (prevents query-string cache pollution)
    const cacheKey = bu
      ? `swp:economy:forecast:${bu.toLowerCase()}:${metric}:${horizonYears}`
      : "swp:economy:dashboard";

    const cached = swpCache.get<unknown>(cacheKey);
    if (cached) {
      return jsonResponse(cached, { correlationId, headers: { "X-Cache": "HIT" } });
    }

    const data = bu
      ? await generateSwpMacroForecast(conn.db, { buQuery: bu, metric, horizonYears })
      : await getGlobalEconomyDashboard(conn.db);

    swpCache.set(cacheKey, data, 60_000);
    return jsonResponse(data, { correlationId, headers: { "X-Cache": "MISS" } });
  } catch (err) {
    logStructured("error", "swp_economy_get_error", {
      correlationId,
      error: err instanceof Error ? err.message : String(err),
    });
    return jsonErrorResponse({
      code: "ECONOMY_LOAD_ERROR",
      message: "Gagal memuat data ekonomi global atau proyeksi SWP.",
      status: 500,
      correlationId,
    });
  }
}

/**
 * Triggers a live sync from official IMF WEO DataMapper API v1 and World Bank Open Data API v2
 * into PostgreSQL global_economic_indicators.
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

    const rate = checkRateLimit(`swp-economy-sync:${getClientIdentifier(req)}`, {
      limit: 6,
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return jsonErrorResponse({
        code: "RATE_LIMITED",
        message: "Batas frekuensi sinkronisasi data ekonomi global tercapai. Coba lagi sebentar.",
        status: 429,
        correlationId,
        headers: rate.headers,
      });
    }

    const conn = await getDbConnection();
    await runMigrations(conn);
    await ensureGlobalEconomySeeded(conn.db);

    const syncResult = await syncLiveGlobalEconomy(conn.db);
    swpCache.invalidatePrefix("swp:economy");
    const dashboard = await getGlobalEconomyDashboard(conn.db);

    await recordAuditLog(conn.db, {
      correlationId,
      actor: auth.actor,
      action: "GLOBAL_ECONOMY_SYNC",
      resourceType: "global_economic_indicators",
      resourceId: "imf_wb_live",
      status: syncResult.liveFetchSucceeded ? "SUCCESS" : "ERROR",
      httpStatus: 200,
      latencyMs: Date.now() - start,
      metadata: {
        imfRowsSynced: syncResult.imfRowsSynced,
        worldBankRowsSynced: syncResult.worldBankRowsSynced,
        warningsCount: syncResult.warnings.length,
      },
    });

    return jsonResponse(
      { ok: true, correlationId, sync: syncResult, dashboard },
      { status: 200, correlationId, headers: rate.headers }
    );
  } catch (err) {
    logStructured("error", "swp_economy_sync_error", {
      correlationId,
      error: err instanceof Error ? err.message : String(err),
    });
    return jsonErrorResponse({
      code: "ECONOMY_SYNC_ERROR",
      message: "Sinkronisasi live data ekonomi global gagal.",
      status: 500,
      correlationId,
    });
  }
}
