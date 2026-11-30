import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteConnection, resetDbConnectionCache, runMigrations, type DbConnectionInfo } from "@/db";
import {
  ensureGlobalEconomySeeded,
  getGlobalEconomyDashboard,
  resetGlobalEconomySeedGuard,
  syncLiveGlobalEconomy,
} from "@/lib/global-economy";
import { generateSwpMacroForecast } from "@/lib/swp-forecast";
import { swpCache } from "@/lib/cache";

describe("LANTIP Global Economic Data Integration & AI Macro SWP Forecast (IMF WEO + World Bank)", () => {
  let conn: DbConnectionInfo;

  beforeAll(async () => {
    resetGlobalEconomySeedGuard();
    conn = await createPgliteConnection("memory://");
    await runMigrations(conn);
    await ensureGlobalEconomySeeded(conn.db);
  });

  afterAll(async () => {
    await conn.close();
  });

  it("seeds verified IMF WEO (2022–2030) and World Bank WDI (2020–2025) indicators into PostgreSQL", async () => {
    const dash = await getGlobalEconomyDashboard(conn.db);
    expect(dash.totalRecords).toBeGreaterThanOrEqual(140);
    expect(dash.highlights.indonesiaGdp2027_2029Avg).toBeGreaterThan(4.5);
    expect(dash.highlights.worldGdp2027_2029Avg).toBeGreaterThan(2.5);
    expect(dash.highlights.latestUsdIdr?.value).toBeGreaterThan(14000);
    expect(dash.highlights.latestLendingRate?.value).toBeGreaterThan(5);
    expect(dash.imfForecastMatrix.map((r) => r.year)).toEqual([2025, 2026, 2027, 2028, 2029, 2030]);
    expect(dash.sources.length).toBeGreaterThanOrEqual(3);
    expect(dash.sources.every((s) => s.portalUrl.startsWith("https://"))).toBe(true);
  });

  it("parses and upserts live IMF DataMapper v1 and World Bank v2 payloads cleanly", async () => {
    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("imf.org/external/datamapper/api/v1/NGDP_RPCH")) {
        return new Response(
          JSON.stringify({
            values: {
              NGDP_RPCH: {
                IDN: { "2026": 5.1, "2027": 5.2, "2028": 5.3, "2029": 5.3 },
                WEOWORLD: { "2026": 3.1, "2027": 3.4, "2028": 3.3, "2029": 3.2 },
                CHN: { "2026": 4.5, "2027": 4.0, "2028": 4.0, "2029": 3.7 },
                IND: { "2026": 7.0, "2027": 7.0, "2028": 6.9, "2029": 6.9 },
                USA: { "2026": 2.3, "2027": 2.3, "2028": 2.1, "2029": 1.9 },
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      if (url.includes("imf.org/external/datamapper/api/v1/")) {
        const code = url.split("/").pop()!;
        return new Response(
          JSON.stringify({
            values: {
              [code]: {
                IDN: { "2026": 3.2, "2027": 2.8, "2028": 2.5, "2029": 2.5 },
              },
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify([
          { lastupdated: "2026-11-27" },
          [
            { date: "2025", value: 16500.5 },
            { date: "2024", value: 15855.45 },
          ],
        ]),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    const syncRes = await syncLiveGlobalEconomy(conn.db, mockFetch);
    expect(syncRes.liveFetchSucceeded).toBe(true);
    expect(syncRes.imfRowsSynced).toBeGreaterThan(20);
    expect(syncRes.worldBankRowsSynced).toBeGreaterThan(10);
    expect(syncRes.warnings).toEqual([]);
  });

  it("generates deterministic 2027–2029 Base/Upside/Downside forecasts with fan chart, MAPE backtest, and governance boundaries", async () => {
    const testBus = [
      "Bunga Batu Bara",
      "Bank Milik Kita",
      "Nickel Permata Mandiri",
      "Politeknik",
    ];

    for (const buName of testBus) {
      const res = await generateSwpMacroForecast(conn.db, {
        buQuery: buName,
        metric: "productivity",
        horizonYears: 3,
      });

      expect(res.found).toBe(true);
      expect(res.projections).toHaveLength(3);
      expect(res.projections?.map((p) => p.fiscalYear)).toEqual([2027, 2028, 2029]);

      for (const p of res.projections ?? []) {
        expect(p.revenueTriliun.upside).toBeGreaterThan(p.revenueTriliun.base);
        expect(p.revenueTriliun.base).toBeGreaterThan(p.revenueTriliun.downside);
        expect(p.indicativeHeadcount.upside).toBeGreaterThanOrEqual(p.indicativeHeadcount.base);
        expect(p.indicativeHeadcount.base).toBeGreaterThanOrEqual(p.indicativeHeadcount.downside);
        expect(p.productivityMiliar.upside).toBeGreaterThanOrEqual(p.productivityMiliar.base);
        expect(p.productivityMiliar.base).toBeGreaterThanOrEqual(p.productivityMiliar.downside);
      }

      // Transparency & governance guarantees
      expect(res.modelMetadata?.backtestMapeRevenuePct).not.toBeNull();
      expect(res.modelMetadata?.formulaSummary).toContain("RevGrowth");
      expect(res.governanceNotice).toContain("SWP Sr Expert");
      expect(res.governanceNotice).toContain("OE Division Head");
      expect(res.governanceNotice).toContain("DATA DUMMY");

      // Interactive forecast_fan chart payload
      expect(res.chart?.kind).toBe("forecast_fan");
      expect(res.chart?.forecastFan?.years).toContain("2027F");
      expect(res.chart?.forecastFan?.years).toContain("2029F");
      expect(res.chart?.provenance.source).toContain("IMF WEO");
      expect(res.chart?.provenance.source).toContain("World Bank");
    }
  });

  it("serves GET /api/swp/economy (dashboard & BU forecast) and protects POST /api/swp/economy with ADMIN_API_KEY", async () => {
    process.env.DB_MODE = "pglite";
    process.env.PGLITE_DATA_DIR = "memory://";
    resetDbConnectionCache();
    resetGlobalEconomySeedGuard();
    swpCache.clearAll();

    const { GET, POST } = await import("@/app/api/swp/economy/route");

    const dashRes = await GET(new Request("http://localhost/api/swp/economy"));
    expect(dashRes.status).toBe(200);
    const dashJson = await dashRes.json();
    expect(dashJson.totalRecords).toBeGreaterThanOrEqual(140);
    expect(dashJson.sources.length).toBeGreaterThanOrEqual(3);

    const fcRes = await GET(
      new Request("http://localhost/api/swp/economy?bu=BBB&metric=revenue&horizon=3")
    );
    expect(fcRes.status).toBe(200);
    const fcJson = await fcRes.json();
    expect(fcJson.found).toBe(true);
    expect(fcJson.businessUnit.buCode).toBe("BBB");
    expect(fcJson.chart.kind).toBe("forecast_fan");

    // Verify POST enforces ADMIN_API_KEY when set
    process.env.ADMIN_API_KEY = "econ-sync-test-secret";
    const unauthPost = await POST(new Request("http://localhost/api/swp/economy", { method: "POST" }));
    expect(unauthPost.status).toBe(401);
    delete process.env.ADMIN_API_KEY;
  });
});
