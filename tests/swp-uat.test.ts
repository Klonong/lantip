import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { createPgliteConnection, runMigrations, type DbConnectionInfo } from "@/db";
import { businessUnits, hcMovements, swpAnnualMetrics } from "@/db/schema";
import {
  compareBusinessUnitsData,
  generateTrendChartData,
  getHcWaterfallData,
  getPortfolioOverview,
  querySwpMetrics,
} from "@/lib/swp-analytics";
import { computeProductivityMiliar, formatProductivityMiliar, formatRevenueIdr } from "@/lib/format";
import { loadLantipSystemPrompt } from "@/lib/prompt-loader";

describe("LANTIP SWP P0 + P1 — UAT Acceptance Suite (PostgreSQL)", () => {
  let conn: DbConnectionInfo;

  beforeAll(async () => {
    // Runs against real PostgreSQL engine (embedded PGlite in-memory) with pure SQL migrations 0001–0005
    conn = await createPgliteConnection("memory://");
    await runMigrations(conn);
  });

  afterAll(async () => {
    await conn.close();
  });

  describe("1. UAT DATA — Excel-to-PostgreSQL Import & Exact Numeric Accuracy", () => {
    it("imports all 10 Business Units × 7 years (70 records), trims trailing spaces, and maps 8 outlook industries", async () => {
      const overview = await getPortfolioOverview(conn.db);
      expect(overview.businessUnits).toHaveLength(10);
      expect(overview.availableYears).toEqual([2020, 2021, 2022, 2023, 2024, 2025, 2026]);

      // Verify trailing spaces from Excel were cleanly trimmed
      const bmk = overview.businessUnits.find((b) => b.buCode === "BMK");
      expect(bmk?.name).toBe("BANK MILIK KITA");
      expect(bmk?.industry).toBe("Financial Services");
      expect(bmk?.outlookIndustry).toBe("Banking");

      const asm = overview.businessUnits.find((b) => b.buCode === "ASM");
      expect(asm?.industry).toBe("Financial Services");
      expect(asm?.outlookIndustry).toBe("Insurance");

      const bbb = overview.businessUnits.find((b) => b.buCode === "BBB");
      expect(bbb?.industry).toBe("Mining");
      expect(bbb?.outlookIndustry).toBe("Coal Mining");

      // Verify 2026 group totals match Excel Total rows (6,523 HC; Rp83,152 triliun)
      expect(overview.latestSummary2026.totalHeadcount).toBe(6523);
      expect(overview.latestSummary2026.totalRevenueIdr).toBe(83_152_000_000_000);
    });

    it("matches Slide 2 & SWP Metric Guide exact sample for Bunga Batu Bara 2026", async () => {
      const result = await querySwpMetrics(conn.db, {
        buQuery: "Bunga Batu Bara",
        years: [2026],
      });

      expect(result.found).toBe(true);
      expect(result.records).toHaveLength(1);
      const rec = result.records![0];
      expect(rec.headcount).toBe(818);
      expect(rec.revenueIdr).toBe(27_600_000_000_000);
      expect(rec.revenueFormatted).toBe("Rp27,6 triliun");
      expect(rec.revenuePerHcMiliar).toBe(33.74);
      expect(rec.revenuePerHcFormatted).toBe("Rp33,74 miliar/HC");
      expect(rec.isTargetSimulation).toBe(true);
      expect(result.provenance?.datasetStatus).toContain("DATA DUMMY");
    });

    it("is immune to the Excel TEXT() locale bug (Institut Bina Bandung 2020 must be Rp0,48 miliar/HC, NOT Rp 000 miliar)", async () => {
      const result = await querySwpMetrics(conn.db, {
        buQuery: "IBB",
        years: [2020],
      });
      expect(result.found).toBe(true);
      const rec = result.records![0];
      expect(rec.headcount).toBe(333);
      expect(rec.revenueIdr).toBe(160_000_000_000);
      expect(rec.revenuePerHcMiliar).toBe(0.48);
      expect(rec.revenuePerHcFormatted).toBe("Rp0,48 miliar/HC");
    });

    it("enforces Rule 1: returns null (never invents) when HC = 0 or Revenue is missing", () => {
      expect(computeProductivityMiliar(10_000_000_000_000, 0)).toBeNull();
      expect(computeProductivityMiliar(10_000_000_000_000, null)).toBeNull();
      expect(computeProductivityMiliar(null, 500)).toBeNull();
      expect(formatProductivityMiliar(null)).toBe("Data tidak lengkap");
      expect(formatRevenueIdr(27_600_000_000_000)).toBe("Rp27,6 triliun");
    });
  });

  describe("2. UAT VISUAL — Slide 3 Standard SWP Charts & P1 Comparisons", () => {
    it("generates Slide 3A: Bunga Batu Bara 3-year Headcount standard blue column chart (821, 815, 818)", async () => {
      const res = await generateTrendChartData(conn.db, {
        buQuery: "Bunga Batu Bara",
        metric: "headcount",
        lastNYears: 3,
      });

      expect(res.found).toBe(true);
      expect(res.chart?.kind).toBe("column");
      expect(res.chart?.xAxisLabels).toEqual(["2024", "2025", "2026"]);
      expect(res.chart?.series[0].values).toEqual([821, 815, 818]);
      expect(res.chart?.unit).toBe("HC");
      expect(res.chart?.provenance.datasetStatus).toContain("DATA DUMMY");
    });

    it("generates Slide 3B: Bunga Batu Bara 2024–2026 Revenue per HC chart (39.10, 36.07, 33.74)", async () => {
      const res = await generateTrendChartData(conn.db, {
        buQuery: "BBB",
        metric: "productivity",
        startYear: 2024,
        endYear: 2026,
      });

      expect(res.found).toBe(true);
      expect(res.chart?.xAxisLabels).toEqual(["2024", "2025", "2026"]);
      expect(res.chart?.series[0].values).toEqual([39.1, 36.07, 33.74]);
      expect(res.chart?.unit).toBe("Rp miliar/HC");
    });

    it("generates P1 Revenue vs HC combo chart with indexed-mode support", async () => {
      const res = await generateTrendChartData(conn.db, {
        buQuery: "Nickel Permata Mandiri",
        metric: "revenue_vs_hc",
        startYear: 2020,
        endYear: 2026,
      });

      expect(res.found).toBe(true);
      expect(res.chart?.kind).toBe("combo");
      expect(res.chart?.supportsIndexedMode).toBe(true);
      expect(res.chart?.series).toHaveLength(2);
      expect(res.chart?.xAxisLabels).toHaveLength(7);
    });
  });

  describe("3. UAT GOVERNANCE — Rule 3 Cross-Industry Guard, Rule 4 Scope & Conditional Waterfall", () => {
    it("triggers Rule 3 crossIndustryMppWarning when comparing Revenue/HC across different industries", async () => {
      const cross = await compareBusinessUnitsData(conn.db, {
        buQueries: ["Bank Milik Kita", "Bunga Batu Bara"],
        years: [2026],
        metric: "productivity",
      });
      expect(cross.found).toBe(true);
      expect(cross.crossIndustryMppWarning).toBe(true);
      expect(cross.provenance?.caveats.some((c) => c.includes("Rule 3"))).toBe(true);

      // Same-industry comparison (Mining: BBB vs GMR) should NOT falsely trigger cross-industry warning
      const same = await compareBusinessUnitsData(conn.db, {
        buQueries: ["Bunga Batu Bara", "Gerakan Mineral Resources"],
        years: [2026],
        metric: "productivity",
      });
      expect(same.found).toBe(true);
      expect(same.crossIndustryMppWarning).toBe(false);
    });

    it("attaches Rule 4 caveat when Business Target is queried", async () => {
      const res = await querySwpMetrics(conn.db, {
        buQuery: "Bunga Batu Bara",
        years: [2026],
        includeBusinessTarget: true,
      });
      expect(res.found).toBe(true);
      expect(res.records![0].businessTargetValue).toBe(33);
      expect(res.records![0].businessTargetUnit).toBe("MMT");
      expect(res.provenance?.caveats.some((c) => c.includes("Rule 4"))).toBe(true);
    });

    it("REFUSES to invent HC Waterfall IN–OUT movements when hc_movements table is empty", async () => {
      const wf = await getHcWaterfallData(conn.db, {
        buQuery: "Bunga Batu Bara",
        startYear: 2024,
        endYear: 2026,
      });

      expect(wf.found).toBe(true);
      expect(wf.available).toBe(false);
      expect(wf.status).toBe("MOVEMENT_DATA_UNAVAILABLE");
      // Returns actual annual snapshots from PostgreSQL (2023=815, 2024=821, 2025=815, 2026=818)
      expect(wf.actualSnapshots?.map((s) => s.headcount)).toEqual([815, 821, 815, 818]);
      // Must NOT return a waterfall chart with fake IN/OUT bars
      expect(wf.chart?.kind).not.toBe("waterfall");
    });

    it("builds a reconciled HC Waterfall AND detects unexplained variance once movement rows exist in PostgreSQL", async () => {
      const [bbb] = await conn.db
        .select()
        .from(businessUnits)
        .where(eq(businessUnits.buCode, "BBB"));

      // Insert Slide 4's exact balanced movement test sequence (815 +31 -25 +22 -28 +24 -21 = 818)
      await conn.db.insert(hcMovements).values([
        { businessUnitId: bbb.id, fiscalYear: 2024, effectiveDate: "2024-04-01", movementCategory: "HIRE", direction: "IN", hcImpact: 31 },
        { businessUnitId: bbb.id, fiscalYear: 2024, effectiveDate: "2024-09-01", movementCategory: "RESIGNATION", direction: "OUT", hcImpact: 25 },
        { businessUnitId: bbb.id, fiscalYear: 2025, effectiveDate: "2025-03-01", movementCategory: "HIRE", direction: "IN", hcImpact: 22 },
        { businessUnitId: bbb.id, fiscalYear: 2025, effectiveDate: "2025-10-01", movementCategory: "EXIT", direction: "OUT", hcImpact: 28 },
        { businessUnitId: bbb.id, fiscalYear: 2026, effectiveDate: "2026-02-01", movementCategory: "HIRE", direction: "IN", hcImpact: 24 },
        { businessUnitId: bbb.id, fiscalYear: 2026, effectiveDate: "2026-08-01", movementCategory: "EXIT", direction: "OUT", hcImpact: 21 },
      ]);

      const reconciled = await getHcWaterfallData(conn.db, {
        buQuery: "Bunga Batu Bara",
        startYear: 2024,
        endYear: 2026,
      });

      expect(reconciled.available).toBe(true);
      expect(reconciled.status).toBe("RECONCILED");
      expect(reconciled.unexplainedDifference).toBe(0);
      expect(reconciled.chart?.kind).toBe("waterfall");
      expect(reconciled.chart?.waterfallSteps?.at(0)?.value).toBe(815);
      expect(reconciled.chart?.waterfallSteps?.at(-1)?.value).toBe(818);

      // Now add an extra unrecorded movement mismatch -> must highlight Unexplained Variance!
      await conn.db.insert(hcMovements).values({
        businessUnitId: bbb.id,
        fiscalYear: 2026,
        effectiveDate: "2026-11-01",
        movementCategory: "TRANSFER_IN",
        direction: "IN",
        hcImpact: 5,
      });

      const withVariance = await getHcWaterfallData(conn.db, {
        buQuery: "Bunga Batu Bara",
        startYear: 2024,
        endYear: 2026,
      });

      expect(withVariance.status).toBe("VARIANCE_DETECTED");
      expect(withVariance.unexplainedDifference).toBe(-5);
      expect(
        withVariance.chart?.waterfallSteps?.some((s) => s.kind === "variance")
      ).toBe(true);

      // Clean up test movements
      await conn.db.delete(hcMovements).where(eq(hcMovements.businessUnitId, bbb.id));
    });

    it("loads the versioned LANTIP system prompt containing all mandatory governance rules", () => {
      const prompt = loadLantipSystemPrompt();
      expect(prompt).toContain("Rule 1");
      expect(prompt).toContain("Rule 2");
      expect(prompt).toContain("Rule 3");
      expect(prompt).toContain("Rule 4");
      expect(prompt).toContain("MOVEMENT_DATA_UNAVAILABLE");
      expect(prompt).toContain("SWP Sr Expert");
      expect(prompt).toContain("OE Division Head");
    });

    it("stores clean 70 rows in swp_annual_metrics without duplicates on idempotent re-migration", async () => {
      await runMigrations(conn, { forceRecheck: true });
      const allMetrics = await conn.db.select().from(swpAnnualMetrics);
      expect(allMetrics).toHaveLength(70);
    });
  });

  describe("4. Live API Route Handler Verification (Persisted PostgreSQL)", () => {
    it("serves /api/health and /api/swp/overview endpoints cleanly with exact SWP metrics", async () => {
      process.env.DB_MODE = "pglite";
      process.env.PGLITE_DATA_DIR = "memory://";
      const { GET: getHealth } = await import("@/app/api/health/route");
      const { GET: getOverview } = await import("@/app/api/swp/overview/route");

      const healthRes = await getHealth(new Request("http://localhost/api/health"));
      expect(healthRes.status).toBe(200);
      const healthBody = await healthRes.json();
      expect(healthBody.ok).toBe(true);
      expect(healthBody.database.businessUnitsCount).toBe(10);
      expect(healthBody.database.hcMovementsCount).toBe(0);

      const trendRes = await getOverview(
        new Request(
          "http://localhost/api/swp/overview?mode=trend&bu=Bunga%20Batu%20Bara&metric=productivity&startYear=2024&endYear=2026"
        )
      );
      expect(trendRes.status).toBe(200);
      const trendBody = await trendRes.json();
      expect(trendBody.chart.xAxisLabels).toEqual(["2024", "2025", "2026"]);
      expect(trendBody.chart.series[0].values).toEqual([39.1, 36.07, 33.74]);

      const wfRes = await getOverview(
        new Request(
          "http://localhost/api/swp/overview?mode=waterfall&bu=Bunga%20Batu%20Bara&startYear=2024&endYear=2026"
        )
      );
      expect(wfRes.status).toBe(200);
      const wfBody = await wfRes.json();
      expect(wfBody.status).toBe("MOVEMENT_DATA_UNAVAILABLE");
      expect(wfBody.available).toBe(false);
    });
  });
});
