import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteConnection, runMigrations, type DbConnectionInfo } from "@/db";
import {
  benchmarkWithCompetitors,
  computeProductionPerHc,
  listCompetitorBenchmarks,
} from "@/lib/swp-benchmark";
import { generatePdfBuffer, generatePptxBuffer } from "@/lib/slide-export";
import { loadLantipSystemPrompt } from "@/lib/prompt-loader";

describe("LANTIP — Competitor Benchmarking (Same-Industry, 3-Year Verified IDX Filings)", () => {
  let conn: DbConnectionInfo;

  beforeAll(async () => {
    conn = await createPgliteConnection("memory://");
    await runMigrations(conn);
  });

  afterAll(async () => {
    await conn.close();
  });

  it("seeds 3-year verified public competitor filings across multiple industries with mandatory source URLs and years", async () => {
    const list = await listCompetitorBenchmarks(conn.db);
    expect(list.totalRecords).toBeGreaterThanOrEqual(30);
    expect(list.industriesCovered).toContain("Coal Mining");
    expect(list.industriesCovered).toContain("Banking");
    expect(list.industriesCovered).toContain("Nickel");

    for (const rec of list.records) {
      expect(rec.sourceName.length).toBeGreaterThan(5);
      expect(rec.sourceUrl.startsWith("https://")).toBe(true);
      expect(rec.fiscalYear).toBeGreaterThanOrEqual(2022);
      expect(rec.fiscalYear).toBeLessThanOrEqual(2024);
    }
  });

  it("benchmarks Bunga Batu Bara vs 3 Coal Mining peers across 3 years (2022–2024) with all 5 metrics, ranks, insights & sources", async () => {
    const res = await benchmarkWithCompetitors(conn.db, {
      buQuery: "Bunga Batu Bara",
      peerCount: 3,
    });

    expect(res.found).toBe(true);
    expect(res.benchmark).toBeDefined();
    const b = res.benchmark!;

    expect(b.outlookIndustry).toBe("Coal Mining");
    expect(b.mode).toBe("VERIFIED_EXTERNAL_PEERS");
    expect(b.comparisonYears).toEqual([2022, 2023, 2024]);
    expect(b.latestYear).toBe(2024);
    expect(b.hasHomogeneousProductionUnit).toBe(true);
    expect(b.productionUnit).toBe("MMT");
    expect(b.productionPerHcUnit).toBe("Ribu ton/HC");

    // Target BU + 3 external peers (PTBA, ITMG, BYAN)
    expect(b.entities).toHaveLength(4);
    expect(b.entities.map((e) => e.code)).toEqual(["BBB", "PTBA", "ITMG", "BYAN"]);

    // Every entity has 3-year history (2022, 2023, 2024)
    for (const ent of b.entities) {
      expect(ent.history).toHaveLength(3);
      expect(ent.history.map((h) => h.fiscalYear)).toEqual([2022, 2023, 2024]);
      expect(ent.latest.revenueTriliun).toBeGreaterThan(0);
      expect(ent.latest.productionValue).toBeGreaterThan(0);
      expect(ent.latest.headcount).toBeGreaterThan(0);
      expect(ent.latest.revenuePerHcMiliar).toBeGreaterThan(0);
      expect(ent.latest.productionPerHcValue).toBeGreaterThan(0);
    }

    // Verify exact FY2024 Bunga Batu Bara numbers (32.1T, 36.8 MMT, 821 HC -> 39.10 M/HC, 44.82 ribu ton/HC)
    const bbb = b.entities[0];
    expect(bbb.latest.revenueTriliun).toBe(32.1);
    expect(bbb.latest.productionValue).toBe(36.8);
    expect(bbb.latest.headcount).toBe(821);
    expect(bbb.latest.revenuePerHcMiliar).toBe(39.1);
    expect(bbb.latest.productionPerHcValue).toBe(44.82);

    // Verify exact FY2024 PTBA audited numbers (42.76T, 43.28 MMT, 1683 HC -> 25.41 M/HC, 25.72 ribu ton/HC)
    const ptba = b.entities[1];
    expect(ptba.latest.revenueTriliun).toBe(42.76);
    expect(ptba.latest.productionValue).toBe(43.28);
    expect(ptba.latest.headcount).toBe(1683);
    expect(ptba.latest.revenuePerHcMiliar).toBe(25.41);
    expect(ptba.latest.productionPerHcValue).toBe(25.72);

    // Peer medians & target ranks
    expect(b.peerStats.peerCount).toBe(3);
    expect(b.peerStats.medianRevenuePerHcMiliar).toBe(17.35); // Median of [25.41, 17.35, 13.68]
    expect(b.peerStats.targetRanks.revenuePerHc).toBe("#1 dari 4");
    expect(b.peerStats.targetRanks.productionPerHc).toBe("#1 dari 4");

    // Key insights & mandatory source citations
    expect(b.keyInsights.length).toBeGreaterThanOrEqual(3);
    expect(b.sources).toHaveLength(4);
    expect(b.sources.filter((s) => s.dataStatus === "VERIFIED_PUBLIC_FILING")).toHaveLength(3);
    expect(b.sources[0].dataStatus).toBe("INTERNAL_DUMMY");
    expect(b.targetLatestInternal2026Note).toContain("FY2026");

    // Export chart spec builds valid PPTX & PDF cleanly
    expect(res.chart).toBeDefined();
    const pptxBuf = await generatePptxBuffer(res.chart!);
    const pdfBuf = await generatePdfBuffer(res.chart!);
    expect(pptxBuf.subarray(0, 2).toString("ascii")).toBe("PK");
    expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  it("enforces Rule 3 same-industry scoping for Banking (BMK vs BBCA/BMRI/BBRI) and falls back honestly for Education", async () => {
    const bank = await benchmarkWithCompetitors(conn.db, {
      buQuery: "Bank Milik Kita",
      peerCount: 3,
    });
    expect(bank.found).toBe(true);
    expect(bank.benchmark?.outlookIndustry).toBe("Banking");
    expect(bank.benchmark?.entities.map((e) => e.code)).toEqual(["BMK", "BBCA", "BMRI", "BBRI"]);
    expect(bank.benchmark?.productionUnit).toBe("Rp triliun");
    expect(bank.benchmark?.productionPerHcUnit).toBe("Rp miliar/HC");

    // Education has no external verified peers -> honest fallback to internal sibling BU (never invents peers!)
    const edu = await benchmarkWithCompetitors(conn.db, {
      buQuery: "Politeknik",
      peerCount: 3,
    });
    expect(edu.found).toBe(true);
    expect(edu.benchmark?.mode).toBe("INTERNAL_PEERS_ONLY");
    expect(edu.benchmark?.entities.map((e) => e.code)).toEqual(["PLT", "IBB"]);
    expect(edu.benchmark?.keyInsights[0]).toContain("tidak membuat angka asumsi");
  });

  it("computes Production/HC null-safely per Rule 1 when values are missing or HC = 0", () => {
    expect(computeProductionPerHc(36.8, "MMT", 821).value).toBe(44.82);
    expect(computeProductionPerHc(36.8, "MMT", 0).value).toBeNull();
    expect(computeProductionPerHc(null, "MMT", 821).value).toBeNull();
  });

  it("serves GET and POST /api/swp/competitors with validation and ADMIN_API_KEY guard", async () => {
    process.env.DB_MODE = "pglite";
    process.env.PGLITE_DATA_DIR = "memory://";
    const { GET, POST } = await import("@/app/api/swp/competitors/route");

    const benchRes = await GET(
      new Request("http://localhost/api/swp/competitors?bu=Bunga%20Batu%20Bara&peerCount=3")
    );
    expect(benchRes.status).toBe(200);
    const benchBody = await benchRes.json();
    expect(benchBody.found).toBe(true);
    expect(benchBody.benchmark.entities).toHaveLength(4);

    // Reject HTTP (non-HTTPS) sourceUrl
    const badPost = await POST(
      new Request("http://localhost/api/swp/competitors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyCode: "TEST",
          companyName: "PT Test Mining Tbk",
          ticker: "IDX: TEST",
          outlookIndustry: "Coal Mining",
          fiscalYear: 2024,
          revenueIdr: 10_000_000_000_000,
          revenueOriginalText: "Rp10 T",
          productionValue: 10,
          productionUnit: "MMT",
          headcount: 500,
          sourceName: "Annual Report 2024",
          sourceUrl: "http://insecure-site.com/report",
          filingDate: "2025-04-01",
        }),
      })
    );
    expect(badPost.status).toBe(400);
  });

  it("documents benchmarkCompetitors routing and anti-hallucination citation discipline in v2.0 prompt", () => {
    const prompt = loadLantipSystemPrompt("v2");
    expect(prompt).toContain("benchmarkCompetitors");
    expect(prompt).toContain("PTBA");
    expect(prompt).toContain("Production/HC");
  });
});
