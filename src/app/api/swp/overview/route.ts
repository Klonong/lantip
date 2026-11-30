import { getDbConnection, runMigrations } from "@/db";
import {
  compareBusinessUnitsData,
  ensureMasterDataSeeded,
  generatePortfolioVisualData,
  generateTrendChartData,
  getHcWaterfallData,
  getPortfolioOverview,
} from "@/lib/swp-analytics";
import { getCorrelationId, jsonErrorResponse, jsonResponse } from "@/lib/api-guard";
import { swpCache } from "@/lib/cache";
import { logStructured } from "@/lib/logger";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const correlationId = getCorrelationId(req);
  try {
    const conn = await getDbConnection();
    await runMigrations(conn);
    await ensureMasterDataSeeded(conn.db);

    const url = new URL(req.url);
    const cacheKey = `swp:overview:${url.searchParams.toString()}`;
    const cached = swpCache.get<unknown>(cacheKey);
    if (cached) {
      return jsonResponse(cached, { correlationId, headers: { "X-Cache": "HIT" } });
    }

    const mode = url.searchParams.get("mode");
    let data: unknown;

    if (mode === "trend") {
      const bu = url.searchParams.get("bu") ?? "BUNGA BATU BARA";
      const metric = (url.searchParams.get("metric") ?? "productivity") as
        | "headcount"
        | "revenue"
        | "productivity"
        | "revenue_vs_hc";
      const startYear = url.searchParams.get("startYear")
        ? Number(url.searchParams.get("startYear"))
        : undefined;
      const endYear = url.searchParams.get("endYear")
        ? Number(url.searchParams.get("endYear"))
        : undefined;
      const chartType = (url.searchParams.get("chartType") ?? undefined) as
        | "column"
        | "line"
        | "combo"
        | undefined;

      data = await generateTrendChartData(conn.db, {
        buQuery: bu,
        metric,
        startYear,
        endYear,
        chartType,
      });
    } else if (mode === "compare") {
      const metric = (url.searchParams.get("metric") ?? "productivity") as
        | "headcount"
        | "revenue"
        | "productivity";
      const industry = url.searchParams.get("industry") || undefined;
      const yearsParam = url.searchParams.get("years");
      const years = yearsParam
        ? yearsParam
            .split(",")
            .map((y) => Number(y.trim()))
            .filter((n) => Number.isInteger(n))
        : [2026];

      data = await compareBusinessUnitsData(conn.db, {
        industry,
        years,
        metric,
      });
    } else if (mode === "small_multiples") {
      const metric = (url.searchParams.get("metric") ?? "productivity") as
        | "headcount"
        | "revenue"
        | "productivity";
      const startYear = Number(url.searchParams.get("startYear") ?? 2020);
      const endYear = Number(url.searchParams.get("endYear") ?? 2026);
      const industry = url.searchParams.get("industry") || undefined;

      data = await generatePortfolioVisualData(conn.db, {
        visualType: "small_multiples",
        metric,
        startYear,
        endYear,
        industry,
      });
    } else if (mode === "portfolio_scatter") {
      const fiscalYear = Number(url.searchParams.get("year") ?? 2026);
      const industry = url.searchParams.get("industry") || undefined;

      data = await generatePortfolioVisualData(conn.db, {
        visualType: "portfolio_scatter",
        fiscalYear,
        industry,
      });
    } else if (mode === "waterfall") {
      const bu = url.searchParams.get("bu") ?? "BUNGA BATU BARA";
      const startYear = Number(url.searchParams.get("startYear") ?? 2024);
      const endYear = Number(url.searchParams.get("endYear") ?? 2026);
      const breakdownByCategory = url.searchParams.get("breakdown") === "true";

      data = await getHcWaterfallData(conn.db, {
        buQuery: bu,
        startYear,
        endYear,
        breakdownByCategory,
      });
    } else {
      data = await getPortfolioOverview(conn.db);
    }

    swpCache.set(cacheKey, data, 60_000);
    return jsonResponse(data, { correlationId, headers: { "X-Cache": "MISS" } });
  } catch (err) {
    logStructured("error", "swp_overview_error", {
      correlationId,
      error: err instanceof Error ? err.message : String(err),
    });
    return jsonErrorResponse({
      code: "OVERVIEW_ERROR",
      message: err instanceof Error ? err.message : "Failed to load SWP data",
      status: 500,
      correlationId,
    });
  }
}
