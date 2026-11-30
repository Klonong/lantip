import { getDbConnection, runMigrations } from "@/db";
import { auditLogs } from "@/db/schema";
import { ensureMasterDataSeeded, getPortfolioOverview } from "@/lib/swp-analytics";
import { ensureOutlookSourcesSeeded, listAllOutlookSources } from "@/lib/swp-outlook";
import { getConfiguredGeminiModel } from "@/lib/gemini-client";
import { PROMPT_VERSION } from "@/lib/prompt-loader";
import { getCorrelationId, jsonErrorResponse, jsonResponse } from "@/lib/api-guard";
import { swpCache } from "@/lib/cache";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const correlationId = getCorrelationId(req);
  try {
    const conn = await getDbConnection();
    await runMigrations(conn);
    await ensureMasterDataSeeded(conn.db);
    await ensureOutlookSourcesSeeded(conn.db);

    const [ping, overview, outlookMeta, migrationsRows, auditCountRows] = await Promise.all([
      conn.ping(),
      getPortfolioOverview(conn.db),
      listAllOutlookSources(conn.db),
      conn.queryRawRows<{ version: string }>("SELECT version FROM schema_migrations ORDER BY version"),
      conn.db.select({ id: auditLogs.id }).from(auditLogs),
    ]);

    const verifiedOutlookCount = outlookMeta.sources.filter(
      (s) => s.verificationStatus === "VERIFIED_APPROVED"
    ).length;

    const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
    const geminiConfigured = Boolean(apiKey && apiKey !== "your_gemini_api_key_here");
    const adminAuthEnforced = Boolean(process.env.ADMIN_API_KEY?.trim());

    return jsonResponse(
      {
        ok: true,
        correlationId,
        database: {
          driver: conn.driver,
          label: conn.label,
          pingLatencyMs: ping.latencyMs,
          appliedMigrations: migrationsRows.map((r) => r.version),
          businessUnitsCount: overview.businessUnits.length,
          years: overview.availableYears,
          hcMovementsCount: overview.hcMovementsCount,
          hcWaterfallReady: overview.hcWaterfallReady,
          verifiedOutlookSourcesCount: verifiedOutlookCount,
          auditLogsCount: auditCountRows.length,
          activeBatch: overview.activeBatch,
        },
        security: {
          adminAuthMode: adminAuthEnforced ? "enforced" : "dev-open",
          chatRateLimitPerMin: Number(process.env.CHAT_RATE_LIMIT_PER_MIN ?? 30),
        },
        cache: swpCache.stats(),
        llm: {
          provider: "Google Gemini",
          model: getConfiguredGeminiModel(),
          configured: geminiConfigured,
          promptVersion: PROMPT_VERSION,
        },
      },
      { correlationId }
    );
  } catch (err) {
    return jsonErrorResponse({
      code: "HEALTH_CHECK_FAILED",
      message: err instanceof Error ? err.message : "Health check failed",
      status: 500,
      correlationId,
    });
  }
}
