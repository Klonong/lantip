import { afterAll, beforeAll, describe, expect, it } from "vitest";
import JSZip from "jszip";
import { createPgliteConnection, runMigrations, type DbConnectionInfo } from "@/db";
import {
  generateBusinessOverviewSlideData,
  generateTrendChartData,
} from "@/lib/swp-analytics";
import {
  buildExportFilename,
  generatePdfBuffer,
  generatePptxBuffer,
} from "@/lib/slide-export";
import { loadLantipSystemPrompt } from "@/lib/prompt-loader";
import { getRequestedPptSlideCount } from "@/lib/presentation";
import { createLantipTools } from "@/lib/swp-tools";

describe("LANTIP — Flexible 3-Year PDF/PPT Export & 1-Slide 4-Chart Business Overview", () => {
  let conn: DbConnectionInfo;

  beforeAll(async () => {
    conn = await createPgliteConnection("memory://");
    await runMigrations(conn);
  });

  afterAll(async () => {
    await conn.close();
  });

  it("embeds the four requested 2024–2026 trends on slide 2 of the custom planning deck", async () => {
    const prompt = "hai lantip! buatkan 2 slide power point, slide pertama title Man Power Planning 2027, lalu di slide ke 2 tarik trend chart 3 tahun (start 2024, 2025,2026) production, revenue, headcount & productivity. judul header slide ke 2 business overview";
    const tools = createLantipTools(conn.db, getRequestedPptSlideCount(prompt), prompt);
    const options = { toolCallId: "planning", messages: [] };
    const cover = { title: "Man Power Planning 2027", body: [] };
    const overview = { title: "Business Overview", body: [] };
    expect(await tools.preparePowerPoint.execute!({ slides: [cover, overview] }, options))
      .toHaveProperty("error");
    const data = await tools.generateBusinessOverviewSlide.execute!({
      years: [2024, 2025, 2026],
    }, options);
    const plan = await tools.preparePowerPoint.execute!({
      slides: [cover, { ...overview, chartId: data.chart!.id }],
    }, options);
    expect(plan.presentation).toBeDefined();
    const { POST } = await import("@/app/api/swp/export/route");
    const response = await POST(new Request("http://localhost/api/swp/export", {
      method: "POST",
      body: JSON.stringify({ format: "pptx", presentation: plan.presentation }),
    }));
    expect(response.status).toBe(200);
    const zip = await JSZip.loadAsync(await response.arrayBuffer());
    expect(zip.file(/^ppt\/slides\/slide\d+\.xml$/)).toHaveLength(2);
    const first = await zip.file("ppt/slides/slide1.xml")!.async("string");
    expect(first).toContain(cover.title);
    expect(first).not.toContain("<c:chart ");
    const second = await zip.file("ppt/slides/slide2.xml")!.async("string");
    expect(second).toContain(overview.title);
    const relationships = await zip.file("ppt/slides/_rels/slide2.xml.rels")!.async("string");
    const chartIds = [...second.matchAll(/<c:chart\b[^>]*\br:id="([^"]+)"/g)].map(m => m[1]);
    expect(chartIds).toHaveLength(4);
    for (const [index, panel] of data.chart!.businessOverview!.panels.entries()) {
      const target = relationships.match(new RegExp(`<Relationship Id="${chartIds[index]}"[^>]*?Target="/ppt/charts/(chart\\d+\\.xml)"`));
      expect(target).toBeTruthy();
      const xml = await zip.file(`ppt/charts/${target![1]}`)!.async("string");
      expect(xml).toContain(panel.shortTitle);
      expect(xml.match(/<c:cat>[\s\S]*?<\/c:cat>/)?.[0].match(/<c:v>([^<]+)<\/c:v>/g))
        .toEqual(["<c:v>2024</c:v>", "<c:v>2025</c:v>", "<c:v>2026*</c:v>"]);
      expect(xml.match(/<c:val>[\s\S]*?<\/c:val>/)?.[0].match(/<c:v>([^<]+)<\/c:v>/g))
        .toEqual(panel.points.map(pt => `<c:v>${pt.value}</c:v>`));
    }
    expect(zip.file(/^ppt\/embeddings\/.*\.xlsx$/)).toHaveLength(4);
    for (const format of ["pptx", "pdf"]) {
      const response = await POST(new Request("http://localhost/api/swp/export", {
        method: "POST",
        body: JSON.stringify({ format, response: {
          presentation: plan.presentation, requestedSlideCount: 2,
          markdown: "Berikut tren portofolio.\n\n## Next Insight\nFY2026 adalah simulasi.\n\n## Recommendation / Takeaways\nValidasi asumsi FY2026.",
        } }),
      }));
      expect(response.status).toBe(200);
      const bytes = await response.arrayBuffer();
      if (format === "pdf") {
        expect(Buffer.from(bytes).toString("latin1")).toContain("/Count 2");
      } else {
        const deck = await JSZip.loadAsync(bytes);
        expect(deck.file(/^ppt\/slides\/slide\d+\.xml$/)).toHaveLength(2);
        const overviewXml = await deck.file("ppt/slides/slide2.xml")!.async("string");
        expect(overviewXml.match(/<c:chart\b/g)).toHaveLength(4);
        expect(overviewXml).toContain("Next Insight: FY2026 adalah simulasi.");
        expect(overviewXml).toContain("Recommendation / Takeaways: Validasi asumsi FY2026.");
      }
    }
  });

  it("computes exact deterministic 2024–2026 baseline + 2027F forecast calculations for Mining 4-chart Business Overview", async () => {
    const res = await generateBusinessOverviewSlideData(conn.db, {
      slideTitle: "Business Overview",
      industry: "Mining",
      years: [2024, 2025, 2026],
      forecastYear: 2027,
      forecastAdjustments: {
        productionPct: 20,
        revenuePct: 15,
        headcountPct: -3,
        productivityPct: 5,
      },
      preferredExportFormat: "pptx",
    });

    expect(res.found).toBe(true);
    expect(res.slideTitle).toBe("Business Overview");
    expect(res.includedBusinessUnits?.map((b) => b.buCode)).toEqual(["BBB", "GMR"]);
    expect(res.chart?.kind).toBe("business_overview_slide");
    expect(res.chart?.preferredExportFormat).toBe("pptx");

    const ov = res.chart?.businessOverview;
    expect(ov).toBeDefined();
    expect(ov!.panels).toHaveLength(4);
    expect(ov!.panels.map((p) => p.key)).toEqual([
      "production",
      "revenue",
      "headcount",
      "productivity",
    ]);

    // 1. Production (MMT): 2024=64.3, 2025=67.5, 2026*=64.0 -> 2027F (+20%) = 76.8 (+12.8)
    const prod = ov!.panels[0];
    expect(prod.unit).toBe("MMT");
    expect(prod.points.map((p) => p.value)).toEqual([64.3, 67.5, 64, 76.8]);
    expect(prod.points[1].yoyPctFormatted).toBe("+4,98%");
    expect(prod.points[2].yoyPctFormatted).toBe("-5,19%");
    expect(prod.forecastCalculation?.changePct).toBe(20);
    expect(prod.forecastCalculation?.deltaValue).toBe(12.8);
    expect(prod.forecastCalculation?.forecastValue).toBe(76.8);
    expect(prod.forecastCalculation?.direction).toBe("up");
    expect(prod.forecastCalculation?.formulaText).toContain("64,00");
    expect(prod.forecastCalculation?.formulaText).toContain("76,80 MMT");

    // 2. Revenue (Rp triliun): 2024=52.9, 2025=49.0, 2026*=48.8 -> 2027F (+15%) = 56.12 (+7.32)
    const rev = ov!.panels[1];
    expect(rev.points.map((p) => p.value)).toEqual([52.9, 49, 48.8, 56.12]);
    expect(rev.forecastCalculation?.deltaValue).toBe(7.32);
    expect(rev.forecastCalculation?.forecastValue).toBe(56.12);
    expect(rev.forecastCalculation?.formulaText).toContain("56,12 T");

    // 3. Headcount (HC): 2024=1326, 2025=1327, 2026*=1336 -> 2027F (-3%) = 1296 (-40 HC)
    const hc = ov!.panels[2];
    expect(hc.points.map((p) => p.value)).toEqual([1326, 1327, 1336, 1296]);
    expect(hc.forecastCalculation?.changePct).toBe(-3);
    expect(hc.forecastCalculation?.deltaValue).toBe(-40);
    expect(hc.forecastCalculation?.direction).toBe("down");
    expect(hc.forecastCalculation?.formulaText).toContain("1.336");
    expect(hc.forecastCalculation?.formulaText).toContain("1.296 HC");
    expect(hc.forecastCalculation?.formulaText).toContain("-40 HC");

    // 4. Productivity (Rp miliar/HC): 2024=39.89, 2025=36.93, 2026*=36.53 -> 2027F (+5%) = 38.35
    const prodRevHc = ov!.panels[3];
    expect(prodRevHc.points.map((p) => p.value)).toEqual([39.89, 36.93, 36.53, 38.35]);
    expect(prodRevHc.forecastCalculation?.deltaValue).toBe(1.83);
    expect(prodRevHc.forecastCalculation?.forecastValue).toBe(38.35);

    // Consistency cross-check note must flag implied Revenue/HC (+18.6% -> Rp43,30 M/HC)
    expect(ov!.consistencyCheckNote).toContain("43,30");
    expect(prodRevHc.crossCheckNote).toContain("43,30");
  });

  it("handles mixed-unit full portfolio honestly by normalizing Production to Index (2024=100)", async () => {
    const res = await generateBusinessOverviewSlideData(conn.db, {
      slideTitle: "Group Portfolio Overview",
      lastNYears: 3,
      preferredExportFormat: "pdf",
    });

    expect(res.found).toBe(true);
    expect(res.includedBusinessUnits).toHaveLength(10);
    const prodPanel = res.chart?.businessOverview?.panels[0];
    expect(prodPanel?.unit).toBe("Index (2024=100)");
    expect(prodPanel?.unitUnavailableNote).toContain("Satuan produksi antar-BU berbeda");
  });

  it("generates a real 1-slide PPTX containing 4 separate native PowerPoint charts & calculation formulas", async () => {
    const res = await generateBusinessOverviewSlideData(conn.db, {
      slideTitle: "Business Overview",
      industry: "Mining",
      years: [2024, 2025, 2026],
      forecastYear: 2027,
      forecastAdjustments: {
        productionPct: 20,
        revenuePct: 15,
        headcountPct: -3,
        productivityPct: 5,
      },
      preferredExportFormat: "pptx",
    });

    const pptxBuf = await generatePptxBuffer(res.chart!);
    expect(pptxBuf.subarray(0, 2).toString("ascii")).toBe("PK");
    expect(pptxBuf.length).toBeGreaterThan(20_000);

    const zip = await JSZip.loadAsync(pptxBuf);
    // Strictly 1 slide!
    expect(zip.file("ppt/slides/slide1.xml")).not.toBeNull();
    expect(zip.file("ppt/slides/slide2.xml")).toBeNull();

    // All 4 separate native charts embedded inside the single slide with strict ECMA-376 OOXML compliance
    const chartFiles = zip.file(/^ppt\/charts\/chart\d+\.xml$/);
    expect(chartFiles).toHaveLength(4);
    for (const chartFile of chartFiles) {
      const chartNumber = chartFile.name.match(/chart(\d+)\.xml$/)![1];
      const chartXml = await chartFile.async("string");
      // Never emit illegal empty <c:v></c:v> numeric cache nodes or stacked+outEnd combo
      expect(chartXml).not.toContain("<c:v></c:v>");
      expect(chartXml).toContain('<c:grouping val="clustered"/>');
      // Every <c:axId> inside <c:barChart> must match a real axis defined in <c:plotArea>
      const barBlock = chartXml.match(/<c:barChart>[\s\S]*?<\/c:barChart>/)?.[0] ?? "";
      const barAxIds = Array.from(barBlock.matchAll(/<c:axId\s+val="(\d+)"\s*\/>/g), (m) => m[1]);
      expect(barAxIds).toHaveLength(2);
      // Per-bar <c:dPt> color overrides for 2026* Sim Target & 2027F Forecast
      expect(chartXml).toContain("<c:dPt>");

      // Embedded Excel workbook must also contain zero empty numeric <v></v> cells
      const embFile = zip.file(`ppt/embeddings/Microsoft_Excel_Worksheet${chartNumber}.xlsx`);
      expect(embFile).not.toBeNull();
      const embZip = await JSZip.loadAsync(await embFile!.async("nodebuffer"));
      const sheetXml = await embZip.file("xl/worksheets/sheet1.xml")!.async("string");
      expect(sheetXml).not.toContain("<v></v>");
    }

    const slideXml = await zip.file("ppt/slides/slide1.xml")!.async("string");
    expect(slideXml).toContain("Business Overview");
    expect(slideXml).toContain("Production");
    expect(slideXml).toContain("Revenue");
    expect(slideXml).toContain("Headcount");
    expect(slideXml).toContain("Productivity");
    expect(slideXml).toContain("76,80 MMT");
    expect(slideXml).toContain("1.296 HC");
    expect(slideXml).toContain("DATA DUMMY");
  });

  it("generates valid landscape 1-page PDF & PPTX for BOTH 4-chart overview and 3-year single demography chart", async () => {
    const overviewRes = await generateBusinessOverviewSlideData(conn.db, {
      slideTitle: "Business Overview",
      industry: "Mining",
      years: [2024, 2025, 2026],
      forecastYear: 2027,
      forecastAdjustments: {
        productionPct: 20,
        revenuePct: 15,
        headcountPct: -3,
        productivityPct: 5,
      },
    });

    const overviewPdf = await generatePdfBuffer(overviewRes.chart!);
    expect(overviewPdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(overviewPdf.length).toBeGreaterThan(2_000);
    expect(buildExportFilename(overviewRes.chart!, "pptx")).toBe("lantip-business-overview.pptx");
    expect(buildExportFilename(overviewRes.chart!, "pdf")).toBe("lantip-business-overview.pdf");

    // Flexible 3-year demography chart (e.g., Headcount 2024–2026) -> both PDF and PPTX!
    const trendRes = await generateTrendChartData(conn.db, {
      buQuery: "Bunga Batu Bara",
      metric: "headcount",
      lastNYears: 3,
      preferredExportFormat: "both",
    });
    expect(trendRes.found).toBe(true);
    expect(trendRes.chart?.preferredExportFormat).toBe("both");

    const trendPptx = await generatePptxBuffer(trendRes.chart!);
    const trendPdf = await generatePdfBuffer(trendRes.chart!);
    expect(trendPptx.subarray(0, 2).toString("ascii")).toBe("PK");
    expect(trendPdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  it("serves POST /api/swp/export cleanly for PPTX and PDF formats and rejects invalid format", async () => {
    const { POST } = await import("@/app/api/swp/export/route");
    const res = await generateBusinessOverviewSlideData(conn.db, {
      slideTitle: "Business Overview",
      industry: "Mining",
      years: [2024, 2025, 2026],
      forecastYear: 2027,
      forecastAdjustments: { productionPct: 20, revenuePct: 15, headcountPct: -3, productivityPct: 5 },
    });

    const pptRes = await POST(
      new Request("http://localhost/api/swp/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format: "pptx", spec: res.chart }),
      })
    );
    expect(pptRes.status).toBe(200);
    expect(pptRes.headers.get("Content-Type")).toContain("presentationml.presentation");
    expect(pptRes.headers.get("Content-Disposition")).toContain("lantip-business-overview.pptx");
    const pptBytes = Buffer.from(await pptRes.arrayBuffer());
    expect(pptBytes.subarray(0, 2).toString("ascii")).toBe("PK");

    const pdfRes = await POST(
      new Request("http://localhost/api/swp/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format: "pdf", spec: res.chart }),
      })
    );
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers.get("Content-Type")).toBe("application/pdf");
    expect(pdfRes.headers.get("Content-Disposition")).toContain("lantip-business-overview.pdf");
    const pdfBytes = Buffer.from(await pdfRes.arrayBuffer());
    expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    const badRes = await POST(
      new Request("http://localhost/api/swp/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format: "docx", spec: res.chart }),
      })
    );
    expect(badRes.status).toBe(400);
  });

  it("generates a proper 5-slide Executive Deck PPTX & 5-page PDF for Business Overview with strict OOXML compliance", async () => {
    const res = await generateBusinessOverviewSlideData(conn.db, {
      slideTitle: "Business Overview",
      industry: "Mining",
      years: [2024, 2025, 2026],
      forecastYear: 2027,
      forecastAdjustments: {
        productionPct: 20,
        revenuePct: 15,
        headcountPct: -3,
        productivityPct: 5,
      },
      preferredExportFormat: "both",
      deckMode: "executive_deck",
    });

    expect(res.found).toBe(true);
    expect(res.preferredDeckMode).toBe("executive_deck");
    expect(buildExportFilename(res.chart!, "pptx", "executive_deck")).toBe(
      "lantip-business-overview-deck.pptx"
    );
    expect(buildExportFilename(res.chart!, "pdf", "executive_deck")).toBe(
      "lantip-business-overview-deck.pdf"
    );

    const pptxBuf = await generatePptxBuffer(res.chart!, undefined, {
      deckMode: "executive_deck",
    });
    expect(pptxBuf.subarray(0, 2).toString("ascii")).toBe("PK");
    expect(pptxBuf.length).toBeGreaterThan(35_000);

    const zip = await JSZip.loadAsync(pptxBuf);
    // Strictly 5 slides: Cover+KPI, 2x2 Overview, Deep Dive Prod & Rev, Deep Dive HC & Productivity, Audit & Governance
    for (let s = 1; s <= 5; s++) {
      expect(zip.file(`ppt/slides/slide${s}.xml`)).not.toBeNull();
    }
    expect(zip.file("ppt/slides/slide6.xml")).toBeNull();

    // 8 native PowerPoint charts total (4 on Slide 2 + 2 on Slide 3 + 2 on Slide 4) — all strictly ECMA-376 valid
    const chartPaths = Object.keys(zip.files)
      .filter((k) => /^ppt\/charts\/chart\d+\.xml$/.test(k))
      .sort((a, b) => Number(a.match(/\d+/)?.[0] ?? 0) - Number(b.match(/\d+/)?.[0] ?? 0));
    expect(chartPaths).toHaveLength(8);

    const embPaths = Object.keys(zip.files)
      .filter((k) => /^ppt\/embeddings\/Microsoft_Excel_Worksheet\d+\.xlsx$/.test(k))
      .sort((a, b) => Number(a.match(/\d+/)?.[0] ?? 0) - Number(b.match(/\d+/)?.[0] ?? 0));
    expect(embPaths).toHaveLength(8);

    for (let i = 0; i < chartPaths.length; i++) {
      const chartXml = await zip.file(chartPaths[i])!.async("string");
      expect(chartXml).not.toContain("<c:v></c:v>");
      expect(chartXml).toContain('<c:grouping val="clustered"/>');
      const barBlock = chartXml.match(/<c:barChart>[\s\S]*?<\/c:barChart>/)?.[0] ?? "";
      const barAxIds = Array.from(barBlock.matchAll(/<c:axId\s+val="(\d+)"\s*\/>/g), (m) => m[1]);
      expect(barAxIds).toHaveLength(2);
      expect(chartXml).toContain("<c:dPt>");

      const embZip = await JSZip.loadAsync(await zip.file(embPaths[i])!.async("nodebuffer"));
      const sheetXml = await embZip.file("xl/worksheets/sheet1.xml")!.async("string");
      expect(sheetXml).not.toContain("<v></v>");
    }

    const slide1Xml = await zip.file("ppt/slides/slide1.xml")!.async("string");
    expect(slide1Xml).toContain("Business Overview");
    expect(slide1Xml).toContain("Executive Presentation (5 Slides)");

    const slide5Xml = await zip.file("ppt/slides/slide5.xml")!.async("string");
    expect(slide5Xml).toContain("SWP Sr Expert");
    expect(slide5Xml).toContain("OE Division Head");

    // 5-page widescreen executive PDF
    const pdfBuf = await generatePdfBuffer(res.chart!, undefined, {
      deckMode: "executive_deck",
    });
    expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    const pdfText = pdfBuf.toString("latin1");
    expect(pdfText).toContain("/Count 5");
  });

  it("generates a proper 4-slide Executive Deck PPTX & 4-page PDF for single demography charts and serves via API", async () => {
    const trendRes = await generateTrendChartData(conn.db, {
      buQuery: "Bunga Batu Bara",
      metric: "headcount",
      lastNYears: 3,
      preferredExportFormat: "both",
      deckMode: "executive_deck",
    });
    expect(trendRes.found).toBe(true);
    expect(trendRes.chart?.preferredDeckMode).toBe("executive_deck");

    const pptxBuf = await generatePptxBuffer(trendRes.chart!, undefined, {
      deckMode: "executive_deck",
    });
    const zip = await JSZip.loadAsync(pptxBuf);
    for (let s = 1; s <= 4; s++) {
      expect(zip.file(`ppt/slides/slide${s}.xml`)).not.toBeNull();
    }
    expect(zip.file("ppt/slides/slide5.xml")).toBeNull();

    const pdfBuf = await generatePdfBuffer(trendRes.chart!, undefined, {
      deckMode: "executive_deck",
    });
    expect(pdfBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdfBuf.toString("latin1")).toContain("/Count 4");

    const { POST } = await import("@/app/api/swp/export/route");
    const apiPpt = await POST(
      new Request("http://localhost/api/swp/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: "pptx",
          deckMode: "executive_deck",
          spec: trendRes.chart,
        }),
      })
    );
    expect(apiPpt.status).toBe(200);
    expect(apiPpt.headers.get("Content-Disposition")).toContain("-deck.pptx");

    const apiPdf = await POST(
      new Request("http://localhost/api/swp/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: "pdf",
          deckMode: "executive_deck",
          spec: trendRes.chart,
        }),
      })
    );
    expect(apiPdf.status).toBe(200);
    expect(apiPdf.headers.get("Content-Disposition")).toContain("-deck.pdf");
  });

  it("includes generateBusinessOverviewSlide routing and Business Overview example in v2.0 prompt", () => {
    const prompt = loadLantipSystemPrompt("v2");
    expect(prompt).toContain("generateBusinessOverviewSlide");
    expect(prompt).toContain("Business Overview");
    expect(prompt).toContain("PPT");
    expect(prompt).toContain("PDF");
  });
});
