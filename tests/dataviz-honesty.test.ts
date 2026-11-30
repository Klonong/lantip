import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteConnection, runMigrations, type DbConnectionInfo } from "@/db";
import { generatePortfolioVisualData, generateTrendChartData } from "@/lib/swp-analytics";
import { INDUSTRY_VISUAL_ENCODING } from "@/lib/chart-specs";
import { APPROVED_OUTLOOK_INDUSTRIES } from "@/lib/outlook-seed";

describe("LANTIP Phase 4 — Data Visualization Honesty, CVD Safety & Export Contracts", () => {
  let conn: DbConnectionInfo;

  beforeAll(async () => {
    conn = await createPgliteConnection("memory://");
    await runMigrations(conn);
  });

  afterAll(async () => {
    await conn.close();
  });

  it("encodes executive takeaway, ARIA summary, and FY2026 targetSimulationFlags on trend charts", async () => {
    const res = await generateTrendChartData(conn.db, {
      buQuery: "Bunga Batu Bara",
      metric: "productivity",
      startYear: 2024,
      endYear: 2026,
    });

    expect(res.found).toBe(true);
    expect(res.chart?.takeaway).toContain("Bunga Batu Bara");
    expect(res.chart?.takeaway).toContain("33,74");
    expect(res.chart?.ariaSummary).toBeTruthy();
    expect(res.chart?.targetSimulationFlags).toEqual([false, false, true]);
  });

  it("enables honest 2-panel Small Multiples and Index=100 modes for Revenue vs HC combo charts", async () => {
    const res = await generateTrendChartData(conn.db, {
      buQuery: "Nickel Permata Mandiri",
      metric: "revenue_vs_hc",
      startYear: 2020,
      endYear: 2026,
    });

    expect(res.found).toBe(true);
    expect(res.chart?.kind).toBe("combo");
    expect(res.chart?.supportsSmallMultiplesMode).toBe(true);
    expect(res.chart?.supportsIndexedMode).toBe(true);
    expect(res.chart?.targetSimulationFlags).toEqual([false, false, false, false, false, false, true]);
  });

  it("builds 10-BU Small Multiples grid sorted descending with Shared Axis support and Rule 3 guard", async () => {
    const res = await generatePortfolioVisualData(conn.db, {
      visualType: "small_multiples",
      metric: "productivity",
      startYear: 2020,
      endYear: 2026,
    });

    expect(res.found).toBe(true);
    expect(res.crossIndustryMppWarning).toBe(true);
    expect(res.chart?.kind).toBe("small_multiples");
    expect(res.chart?.supportsSharedAxisToggle).toBe(true);
    expect(res.chart?.smallMultiples).toHaveLength(10);

    // Highest FY2026 productivity BU (Nickel Permata Mandiri: 45.58) must rank first
    expect(res.chart?.smallMultiples?.[0].buCode).toBe("NPM");
    expect(res.chart?.smallMultiples?.[0].latestValue).toBe(45.58);
    expect(res.chart?.smallMultiples?.[0].targetSimulationFlags.at(-1)).toBe(true);
  });

  it("builds 10-BU Portfolio Scatter matrix with median crosshairs and multi-channel CVD encoding", async () => {
    // Every approved outlook industry must have an explicit color + marker shape encoding
    for (const ind of APPROVED_OUTLOOK_INDUSTRIES) {
      const enc = INDUSTRY_VISUAL_ENCODING[ind];
      expect(enc).toBeDefined();
      expect(enc.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
      expect(enc.symbol).toBeTruthy();
    }

    const res = await generatePortfolioVisualData(conn.db, {
      visualType: "portfolio_scatter",
      fiscalYear: 2026,
    });

    expect(res.found).toBe(true);
    expect(res.crossIndustryMppWarning).toBe(true);
    expect(res.chart?.kind).toBe("portfolio_scatter");
    expect(res.chart?.scatterPoints).toHaveLength(10);
    expect(res.chart?.scatterMedians?.headcount).toBeGreaterThan(0);
    expect(res.chart?.scatterMedians?.productivityMiliar).toBeGreaterThan(0);
  });

  it("serves /api/swp/overview Phase 4 modes (Small Multiples & Portfolio Scatter) directly from PostgreSQL", async () => {
    process.env.DB_MODE = "pglite";
    process.env.PGLITE_DATA_DIR = "memory://";
    const { GET: getOverview } = await import("@/app/api/swp/overview/route");

    const smRes = await getOverview(
      new Request("http://localhost/api/swp/overview?mode=small_multiples&metric=headcount")
    );
    expect(smRes.status).toBe(200);
    const smBody = await smRes.json();
    expect(smBody.chart.kind).toBe("small_multiples");
    expect(smBody.chart.smallMultiples).toHaveLength(10);

    const scRes = await getOverview(
      new Request("http://localhost/api/swp/overview?mode=portfolio_scatter&year=2026")
    );
    expect(scRes.status).toBe(200);
    const scBody = await scRes.json();
    expect(scBody.chart.kind).toBe("portfolio_scatter");
    expect(scBody.chart.scatterPoints).toHaveLength(10);
  });
});
