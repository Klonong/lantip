import PptxGenJS from "pptxgenjs";
import JSZip from "jszip";
import { jsPDF } from "jspdf";
import type { BusinessOverviewPanelSpec, SwpChartSpec, SwpDeckMode } from "./types";
import type { Presentation } from "./presentation";
import type { ResponsePage } from "./response-presentation";
import { drawPdfResponseTemplate, drawPptxResponseTemplate, loadResponseTemplate } from "./response-template";
import {
  buildPdfExecutiveDeck,
  buildPptxExecutiveDeck,
} from "./executive-deck-export";

const HEX_STRIP = (hex: string) => hex.replace(/^#/, "").toUpperCase();

function hexToRgb(hex: string): [number, number, number] {
  const clean = HEX_STRIP(hex);
  const num = parseInt(clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/**
 * Strips non-Latin1 Unicode arrows/math symbols cleanly for jsPDF Helvetica font
 * while preserving readable ASCII/Latin equivalents so PDF text never renders garbled glyphs.
 */
function pdfSafeText(text: string): string {
  return text
    .replace(/→/g, "->")
    .replace(/–|—/g, "-")
    .replace(/×/g, "x")
    .replace(/÷/g, "/")
    .replace(/≈/g, "~")
    .replace(/•/g, "|")
    .replace(/Δ/g, "Delta")
    .replace(/▲/g, "+")
    .replace(/▼/g, "-")
    .replace(/−/g, "-")
    .replace(/“|”/g, '"')
    .replace(/‘|’/g, "'")
    .replace(/[^\x20-\xFF]/g, " ");
}

export function buildExportFilename(
  spec: Pick<SwpChartSpec, "title" | "businessOverview">,
  format: "pptx" | "pdf",
  deckMode: SwpDeckMode = "single_slide"
): string {
  const baseTitle = spec.businessOverview?.slideTitle ?? spec.title;
  const slug = baseTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  const suffix = deckMode === "executive_deck" ? "-deck" : "";
  return `lantip-${slug || "swp-chart"}${suffix}.${format}`;
}

export async function generatePresentationPptx({ slides }: Presentation): Promise<Buffer> {
  const presentation = new PptxGenJS();
  presentation.layout = "LAYOUT_WIDE";
  presentation.title = slides[0].title;

  const pointColors: Array<Array<{ idx: number; hex: string }>> = [];
  for (const { title, body, chart } of slides) {
    if (chart) {
      addPptxChartSlide(presentation, chart, pointColors, undefined, title, body);
      continue;
    }
    const slide = presentation.addSlide();
    slide.background = { color: "F8FAFC" };
    slide.addText(title, {
      x: 0.8, y: body.length ? 0.55 : 2.4, w: 11.7, h: 1.25,
      fontSize: body.length ? 30 : 42, bold: true, color: "17365D",
      margin: 0, fit: "shrink",
    });
    if (body.length) {
      slide.addText(body.join("\n"), {
        x: 0.8, y: 2, w: 11.7, h: 4.8,
        fontSize: 20, color: "1E293B", margin: 0, valign: "top",
        paraSpaceAfter: 12, fit: "shrink",
      });
    }
  }

  const buffer = Buffer.from(await presentation.write({ outputType: "nodebuffer" }) as Buffer);
  return pointColors.length ? sanitizePptxCharts(buffer, pointColors) : buffer;
}

/** PPTX and PDF consume the same paginated response, including its cover. */
export async function exportResponsePages(pages: ResponsePage[], format: "pptx" | "pdf"): Promise<Buffer> {
  const template = await loadResponseTemplate();
  const title = pages[0].title;
  if (format === "pptx") {
    const pres = new PptxGenJS();
    pres.layout = "LAYOUT_WIDE";
    pres.title = title;
    pres.author = "LANTIP";
    const colors: Array<Array<{ idx: number; hex: string }>> = [];
    for (const [index, page] of pages.entries()) {
      const slide = page.chart
        ? addPptxChartSlide(pres, page.chart, colors, undefined, page.title, page.body, true)
        : pres.addSlide();
      const chart = Boolean(page.chart || page.image);
      drawPptxResponseTemplate(slide, template, { ...page, chart, page: index + 1, total: pages.length });
      if (page.notes) slide.addNotes(page.notes);
      if (page.image) {
        const png = Buffer.from(page.image.slice("data:image/png;base64,".length, 56), "base64");
        const width = png.readUInt32BE(16);
        const height = png.readUInt32BE(20);
        const availableHeight = page.body.length ? 4.2 : 5.85;
        const scale = Math.min(12.33 / width, availableHeight / height);
        slide.addImage({ data: page.image, x: (13.333 - width * scale) / 2,
          y: 1.05 + (availableHeight - height * scale) / 2, w: width * scale, h: height * scale });
      }
    }
    const bytes = Buffer.from(await pres.write({ outputType: "nodebuffer" }) as Buffer);
    return colors.length ? sanitizePptxCharts(bytes, colors) : bytes;
  }

  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: [297, 167.06] });
  doc.setProperties({ title, author: "LANTIP" });
  for (const [index, page] of pages.entries()) {
    if (index > 0) doc.addPage();
    if (page.chart) drawPdfChartPage(doc, page.chart, undefined, true, page.body.length > 0);
    await drawPdfResponseTemplate(doc, template, {
      ...page, chart: Boolean(page.chart || page.image), page: index + 1, total: pages.length,
    });
    if (page.image) {
      const { width, height } = doc.getImageProperties(page.image);
      const availableHeight = page.body.length ? 94 : 130;
      const scale = Math.min(274 / width, availableHeight / height);
      doc.addImage(page.image, "PNG", (297 - width * scale) / 2, 23 + (availableHeight - height * scale) / 2,
        width * scale, height * scale);
    }
    if (page.notes) doc.createAnnotation({
      type: "text", title: "Jawaban lengkap", contents: page.notes, open: false,
      bounds: { x: 282, y: 3, w: 3, h: 3 },
    });
  }
  return Buffer.from(doc.output("arraybuffer"));
}

function buildPanelYoYSummary(panel: BusinessOverviewPanelSpec): string {
  const parts: string[] = [];
  for (let i = 1; i < panel.points.length; i++) {
    const prev = panel.points[i - 1];
    const curr = panel.points[i];
    if (curr.isForecast || curr.yoyPctFormatted === null) continue;
    parts.push(
      `${prev.year}→${curr.year}: ${curr.yoyPctFormatted} (${curr.yoyDeltaFormatted ?? "-"})`
    );
  }
  return parts.length > 0 ? `YoY: ${parts.join("  |  ")}` : "Baseline historis";
}

function getForecastAccentHex(panel: BusinessOverviewPanelSpec): string {
  const dir = panel.forecastCalculation?.direction;
  if (dir === "down") return "DC2626";
  if (dir === "up") return "059669";
  return "4F46E5";
}

function getBadgeStyle(panel: BusinessOverviewPanelSpec): {
  label: string;
  bgHex: string;
  textHex: string;
} {
  if (panel.forecastCalculation) {
    const fc = panel.forecastCalculation;
    if (fc.direction === "down") {
      return {
        label: `${fc.forecastYear}F: ${fc.changePctFormatted}`,
        bgHex: "FEF2F2",
        textHex: "B91C1C",
      };
    }
    return {
      label: `${fc.forecastYear}F: ${fc.changePctFormatted}`,
      bgHex: "ECFDF5",
      textHex: "047857",
    };
  }
  const last = panel.points[panel.points.length - 1];
  const pct = last?.yoyPctFormatted ?? "3 Thn";
  const isNeg = pct.startsWith("-");
  return {
    label: `YoY: ${pct}`,
    bgHex: isNeg ? "FFF7ED" : "EFF6FF",
    textHex: isNeg ? "C2410C" : "1D4ED8",
  };
}

function isValidPngDataUrl(val: unknown): val is string {
  return typeof val === "string" && /^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(val);
}

/**
 * Post-processes generated PPTX chart OOXML so Microsoft PowerPoint opens it with ZERO repair warnings:
 * 1. Strips empty <c:pt><c:v></c:v></c:pt> nodes (ECMA-376 forbids empty numeric cache values).
 * 2. Strips orphan 3rd <c:axId> on 2D bar/line charts that has no matching axis in <c:plotArea>.
 * 3. Injects standard ECMA-376 <c:dPt> per-bar color overrides so single-series clustered charts
 *    highlight FY2026* Sim Target and FY2027F Forecast cleanly without invalid stacked/null series.
 */
async function sanitizePptxCharts(
  rawBuffer: Buffer,
  perChartPointColors: Array<Array<{ idx: number; hex: string }>>
): Promise<Buffer> {
  const zip = await JSZip.loadAsync(rawBuffer);

  const chartFiles = Object.keys(zip.files)
    .filter((name) => /^ppt\/charts\/chart\d+\.xml$/.test(name))
    .sort((a, b) => {
      const na = Number(a.match(/\d+/)?.[0] ?? 0);
      const nb = Number(b.match(/\d+/)?.[0] ?? 0);
      return na - nb;
    });

  for (let i = 0; i < chartFiles.length; i++) {
    const chartPath = chartFiles[i];
    const file = zip.file(chartPath);
    if (!file) continue;
    let xml = await file.async("string");

    // 1. Remove any empty <c:pt idx="..."><c:v></c:v></c:pt> nodes
    xml = xml.replace(/<c:pt\s+idx="\d+"\s*><c:v><\/c:v><\/c:pt>/g, "");

    // 2. Remove orphan <c:axId> elements inside <c:barChart> or <c:lineChart> that do not exist in catAx/valAx
    const definedAxes = new Set<string>();
    const axisBlocks = xml.match(/<c:(?:catAx|valAx|dateAx|serAx)>[\s\S]*?<\/c:(?:catAx|valAx|dateAx|serAx)>/g) ?? [];
    for (const blk of axisBlocks) {
      const m = blk.match(/<c:axId\s+val="(\d+)"\s*\/>/);
      if (m) definedAxes.add(m[1]);
    }
    if (definedAxes.size > 0) {
      xml = xml.replace(
        /(<c:(?:barChart|lineChart)>[\s\S]*?)(<\/c:(?:barChart|lineChart)>)/g,
        (_full, body: string, close: string) => {
          const cleanedBody = body.replace(/<c:axId\s+val="(\d+)"\s*\/>/g, (tag, id: string) =>
            definedAxes.has(id) ? tag : ""
          );
          return cleanedBody + close;
        }
      );
    }

    // 3. Inject valid ECMA-376 <c:dPt> per-point fills on series 0 if specified
    const overrides = perChartPointColors[i];
    if (overrides && overrides.length > 0) {
      const dPtXml = overrides
        .map(
          (o) =>
            `<c:dPt><c:idx val="${o.idx}"/><c:bubble3D val="0"/><c:spPr><a:solidFill><a:srgbClr val="${HEX_STRIP(o.hex)}"/></a:solidFill><a:ln><a:noFill/></a:ln></c:spPr></c:dPt>`
        )
        .join("");
      xml = xml.replace(/(<c:invertIfNegative\s+val="0"\s*\/>)/, `$1${dPtXml}`);
    }

    zip.file(chartPath, xml);
  }

  // Also ensure embedded Excel worksheets never contain invalid empty numeric <v></v> cells
  const embFiles = Object.keys(zip.files).filter((name) =>
    /^ppt\/embeddings\/.*\.xlsx$/i.test(name)
  );
  for (const embPath of embFiles) {
    const embFile = zip.file(embPath);
    if (!embFile) continue;
    const embBuf = await embFile.async("nodebuffer");
    const embZip = await JSZip.loadAsync(embBuf);
    const sheetFile = embZip.file("xl/worksheets/sheet1.xml");
    if (sheetFile) {
      const sheetXml = await sheetFile.async("string");
      if (sheetXml.includes("<v></v>")) {
        const fixedSheet = sheetXml.replace(/<c\s+r="[A-Z]+\d+"><v><\/v><\/c>/g, "");
        embZip.file("xl/worksheets/sheet1.xml", fixedSheet);
        const updatedEmb = await embZip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
        zip.file(embPath, updatedEmb);
      }
    }
  }

  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}

/**
 * Generates a real, editable 16:9 PowerPoint (.pptx) deck as a Node Buffer.
 * - For `business_overview_slide`: 1 executive slide with 4 separate native PowerPoint charts
 *   (Production, Revenue, Headcount, Productivity) + explicit % up/down calculation strips.
 * - For standard single charts (3-year demography, etc.): 1 executive slide with native chart
 *   (or high-DPI image for complex ECharts visuals) + mandatory Rule 2 provenance footer.
 */
export async function generatePptxBuffer(
  spec: SwpChartSpec,
  chartImages?: Record<string, string>,
  options?: { deckMode?: SwpDeckMode }
): Promise<Buffer> {
  const pres = new PptxGenJS();
  pres.layout = "LAYOUT_WIDE"; // 13.333 x 7.5 in
  pres.author = "LANTIP — Strategic Workforce Planning AI";
  pres.company = "Corporate HR / Organization Effectiveness";
  pres.subject = spec.provenance.period;
  pres.title = spec.businessOverview?.slideTitle ?? spec.title;

  const perChartPointColors: Array<Array<{ idx: number; hex: string }>> = [];
  const deckMode = options?.deckMode ?? spec.preferredDeckMode ?? "single_slide";

  if (deckMode === "executive_deck") {
    buildPptxExecutiveDeck(pres, spec, perChartPointColors, chartImages);
  } else {
    addPptxChartSlide(pres, spec, perChartPointColors, chartImages);
  }

  const out = await pres.write({ outputType: "nodebuffer" });
  return sanitizePptxCharts(Buffer.from(out as Uint8Array), perChartPointColors);
}

function addPptxChartSlide(
  pres: PptxGenJS,
  spec: SwpChartSpec,
  perChartPointColors: Array<Array<{ idx: number; hex: string }>>,
  chartImages?: Record<string, string>,
  title = spec.businessOverview?.slideTitle ?? spec.title,
  body: string[] = [],
  inResponse = false
) {
  const summaryHeight = body.length ? 1.25 : 0;
  const slide = pres.addSlide();
  slide.background = { color: "FFFFFF" };

  // Top corporate SWP blue bar
  slide.addShape(pres.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 13.333,
    h: 0.08,
    fill: { color: "1D4ED8" },
    line: { color: "1D4ED8", width: 0 },
  });

  if (spec.kind === "business_overview_slide" && spec.businessOverview) {
    const ov = spec.businessOverview;

    // Header Kicker & Title
    slide.addText("LANTIP  •  STRATEGIC WORKFORCE PLANNING  •  EXECUTIVE SLIDE", {
      x: 0.35,
      y: 0.14,
      w: 8.6,
      h: 0.2,
      fontSize: 8.5,
      bold: true,
      color: "64748B",
      fontFace: "Segoe UI",
      margin: 0,
    });

    slide.addText(title, {
      x: 0.35,
      y: 0.33,
      w: 8.6,
      h: 0.36,
      fontSize: 21,
      bold: true,
      color: "0F172A",
      fontFace: "Segoe UI",
      margin: 0,
    });

    slide.addText(spec.subtitle, {
      x: 0.35,
      y: inResponse ? 0.8 : 0.7,
      w: 9.2,
      h: 0.22,
      fontSize: 9.5,
      color: "475569",
      fontFace: "Segoe UI",
      margin: 0,
    });

    // Status pills (top-right)
    slide.addShape(pres.ShapeType.roundRect, {
      x: 10.15,
      y: 0.22,
      w: 2.83,
      h: 0.28,
      fill: { color: "FEF3C7" },
      line: { color: "F59E0B", width: 0.75 },
    });
    slide.addText("DATA DUMMY • FY2026* Sim Target", {
      x: 10.15,
      y: 0.22,
      w: 2.83,
      h: 0.28,
      fontSize: 8.5,
      bold: true,
      color: "92400E",
      align: "center",
      valign: "middle",
      fontFace: "Segoe UI",
      margin: 0,
    });

    if (ov.forecastYear) {
      slide.addShape(pres.ShapeType.roundRect, {
        x: 10.15,
        y: 0.56,
        w: 2.83,
        h: 0.26,
        fill: { color: "EEF2FF" },
        line: { color: "6366F1", width: 0.75 },
      });
      slide.addText(`Skenario Forecast ${ov.forecastYear}F`, {
        x: 10.15,
        y: 0.56,
        w: 2.83,
        h: 0.26,
        fontSize: 8.5,
        bold: true,
        color: "3730A3",
        align: "center",
        valign: "middle",
        fontFace: "Segoe UI",
        margin: 0,
      });
    }

    // 2x2 Grid of 4 Separate Charts (Production, Revenue, Headcount, Productivity)
    const cardW = 6.2;
    const cardH = 2.75 - summaryHeight / 2;
    const positions = [
      { x: 0.35, y: 1.0 },
      { x: 6.78, y: 1.0 },
      { x: 0.35, y: 3.87 - summaryHeight / 2 },
      { x: 6.78, y: 3.87 - summaryHeight / 2 },
    ];

    ov.panels.slice(0, 4).forEach((panel, idx) => {
      const pos = positions[idx];
      const accentHex = HEX_STRIP(panel.color);
      const badge = getBadgeStyle(panel);

      // Card container
      slide.addShape(pres.ShapeType.roundRect, {
        x: pos.x,
        y: pos.y,
        w: cardW,
        h: cardH,
        fill: { color: "FFFFFF" },
        line: { color: "CBD5E1", width: 1 },
      });

      // Top colored accent strip inside card
      slide.addShape(pres.ShapeType.rect, {
        x: pos.x,
        y: pos.y,
        w: cardW,
        h: 0.05,
        fill: { color: accentHex },
        line: { color: accentHex, width: 0 },
      });

      // Panel title & unit
      slide.addText(`${panel.title}  (${panel.unit})`, {
        x: pos.x + 0.14,
        y: pos.y + 0.1,
        w: 4.25,
        h: 0.26,
        fontSize: 11,
        bold: true,
        color: "0F172A",
        fontFace: "Segoe UI",
        margin: 0,
      });

      // Forecast / YoY % badge
      slide.addShape(pres.ShapeType.roundRect, {
        x: pos.x + cardW - 1.62,
        y: pos.y + 0.1,
        w: 1.48,
        h: 0.25,
        fill: { color: badge.bgHex },
        line: { color: badge.textHex, width: 0.5 },
      });
      slide.addText(badge.label, {
        x: pos.x + cardW - 1.62,
        y: pos.y + 0.1,
        w: 1.48,
        h: 0.25,
        fontSize: 8.5,
        bold: true,
        color: badge.textHex,
        align: "center",
        valign: "middle",
        fontFace: "Segoe UI",
        margin: 0,
      });

      // Native Editable PowerPoint Column Chart (100% ECMA-376 valid single-series clustered chart
      // with per-bar <c:dPt> colors — zero null cells, zero illegal stacked+outEnd combinations!)
      const validPoints = panel.points.filter(
        (p): p is typeof p & { value: number } => p.value !== null && Number.isFinite(p.value)
      );
      if (validPoints.length > 0) {
        const labels = validPoints.map((p) => p.year);
        const values = validPoints.map((p) => p.value);
        const pointColorOverrides: Array<{ idx: number; hex: string }> = [];

        validPoints.forEach((p, pIdx) => {
          if (p.isForecast) {
            pointColorOverrides.push({ idx: pIdx, hex: getForecastAccentHex(panel) });
          } else if (p.isTargetSimulation) {
            pointColorOverrides.push({ idx: pIdx, hex: "64748B" });
          }
        });
        perChartPointColors.push(pointColorOverrides);

        const numFmt = panel.key === "headcount" ? "#,##0" : "#,##0.00";
        slide.addChart(
          pres.ChartType.bar,
          [{ name: panel.shortTitle, labels, values }] as never,
          {
            x: pos.x + 0.1,
            y: pos.y + 0.37,
            w: cardW - 0.2,
            h: cardH - 1.09,
            barDir: "col",
            barGrouping: "clustered",
            barGapWidthPct: 48,
            chartColors: [accentHex],
            valAxisMinVal: 0,
            showValue: true,
            dataLabelPosition: "outEnd",
            dataLabelColor: "0F172A",
            dataLabelFontSize: 8.5,
            dataLabelFontBold: true,
            dataLabelFormatCode: numFmt,
            showLegend: false,
            catAxisLabelColor: "334155",
            catAxisLabelFontSize: 8.5,
            valAxisLabelColor: "64748B",
            valAxisLabelFontSize: 7.5,
            valGridLine: { color: "E2E8F0", style: "dash", size: 0.5 },
            catGridLine: { style: "none" },
            plotArea: { fill: { color: "FFFFFF" } },
          }
        );
      } else {
        slide.addText("Data numerik tidak tersedia untuk periode ini (Rule 1).", {
          x: pos.x + 0.2,
          y: pos.y + 0.9,
          w: cardW - 0.4,
          h: 0.6,
          fontSize: 9.5,
          italic: true,
          color: "64748B",
          align: "center",
          valign: "middle",
          fontFace: "Segoe UI",
        });
      }

      // Calculation & % Up/Down Strip beneath the chart
      slide.addShape(pres.ShapeType.rect, {
        x: pos.x + 0.12,
        y: pos.y + cardH - 0.67,
        w: cardW - 0.24,
        h: 0.58,
        fill: { color: "F8FAFC" },
        line: { color: "E2E8F0", width: 0.6 },
      });

      const yoyLine = buildPanelYoYSummary(panel);
      const calcLine = panel.forecastCalculation
        ? `Kalkulasi ${panel.forecastCalculation.forecastYear}F: ${panel.forecastCalculation.formulaText}`
        : panel.unitUnavailableNote ?? `Satuan: ${panel.unit} • Baseline nol`;

      const calcColor =
        panel.forecastCalculation?.direction === "down"
          ? "B91C1C"
          : panel.forecastCalculation?.direction === "up"
            ? "047857"
            : "0F172A";

      slide.addText(
        [
          {
            text: `${yoyLine}\n`,
            options: { fontSize: 7.5, color: "475569", bold: false },
          },
          {
            text: calcLine,
            options: { fontSize: 8, color: calcColor, bold: true },
          },
          ...(panel.crossCheckNote
            ? [
                {
                  text: `  (${panel.crossCheckNote})`,
                  options: { fontSize: 7, color: "6D28D9", italic: true },
                },
              ]
            : []),
        ],
        {
          x: pos.x + 0.18,
          y: pos.y + cardH - 0.64,
          w: cardW - 0.36,
          h: 0.52,
          fontFace: "Segoe UI",
          valign: "middle",
          margin: 0,
        }
      );
    });

    // Bottom Mandatory Rule 2 Provenance & Governance Footer
    slide.addShape(pres.ShapeType.rect, {
      x: 0,
      y: 6.76,
      w: 13.333,
      h: 0.74,
      fill: { color: "F8FAFC" },
      line: { color: "CBD5E1", width: 0.75 },
    });

    const footerLine1 = `${spec.provenance.period}${ov.forecastYear ? ` + ${ov.forecastYear}F Skenario` : ""}  •  Scope: ${ov.scopeLabel}  •  Sumber: ${spec.provenance.source}  •  Status: ${spec.provenance.datasetStatus}`;
    const footerLine2 =
      "Rule 4: Production = output operasional mentah; KPI SWP = Revenue/HC. Simulasi memerlukan review SWP Sr Expert & persetujuan OE Division Head.";

    slide.addText(
      [
        { text: `${footerLine1}\n`, options: { fontSize: 8, bold: true, color: "334155" } },
        { text: footerLine2, options: { fontSize: 7.5, color: "64748B" } },
      ],
      {
        x: 0.35,
        y: inResponse ? 6.75 : 6.83,
        w: 12.63,
        h: inResponse ? 0.38 : 0.6,
        fontFace: "Segoe UI",
        valign: "middle",
        margin: 0,
      }
    );
  } else {
    // Standard Single-Chart 1-Slide Executive PPT (3-Year Demography, Comparisons, Waterfall, Forecast Fan, etc.)
    slide.addText("LANTIP  •  STRATEGIC WORKFORCE PLANNING VISUAL", {
      x: 0.45,
      y: 0.18,
      w: 9.0,
      h: 0.22,
      fontSize: 9,
      bold: true,
      color: "64748B",
      fontFace: "Segoe UI",
      margin: 0,
    });

    slide.addText(title, {
      x: 0.45,
      y: 0.4,
      w: 9.6,
      h: 0.38,
      fontSize: 20,
      bold: true,
      color: "0F172A",
      fontFace: "Segoe UI",
      margin: 0,
    });

    if (spec.takeaway) {
      slide.addText(spec.takeaway, {
        x: 0.45,
        y: 0.8,
        w: 12.4,
        h: 0.38,
        fontSize: 10.5,
        color: "334155",
        fontFace: "Segoe UI",
        margin: 0,
      });
    }

    // Status pill
    slide.addShape(pres.ShapeType.roundRect, {
      x: 10.2,
      y: 0.26,
      w: 2.68,
      h: 0.3,
      fill: { color: "FEF3C7" },
      line: { color: "F59E0B", width: 0.75 },
    });
    slide.addText(spec.provenance.datasetStatus.slice(0, 34), {
      x: 10.2,
      y: 0.26,
      w: 2.68,
      h: 0.3,
      fontSize: 8.5,
      bold: true,
      color: "92400E",
      align: "center",
      valign: "middle",
      fontFace: "Segoe UI",
      margin: 0,
    });

    const mainImg = chartImages?.main;
    const isStandardNative =
      (spec.kind === "column" || spec.kind === "bar" || spec.kind === "line") &&
      spec.series.length > 0 &&
      spec.xAxisLabels.length > 0 &&
      spec.series.some((s) => s.values.some((v) => v !== null && Number.isFinite(v)));

    let renderedVisual = false;
    if (isStandardNative) {
      const labels = spec.xAxisLabels.map((lbl, idx) =>
        spec.targetSimulationFlags?.[idx] && !lbl.endsWith("*") ? `${lbl}*` : lbl
      );
      const chartType =
        spec.kind === "line" ? pres.ChartType.line : pres.ChartType.bar;
      const chartData = spec.series.map((s) => ({
        name: s.name,
        labels,
        values: s.values.map((v) => v ?? null),
      }));
      const colors = spec.series.map((s) => HEX_STRIP(s.color));
      const numFmt = spec.unit === "HC" ? "#,##0" : "#,##0.00";

      const singlePointOverrides: Array<{ idx: number; hex: string }> = [];
      if (spec.series.length === 1 && spec.targetSimulationFlags) {
        spec.targetSimulationFlags.forEach((isSim, idx) => {
          if (isSim) singlePointOverrides.push({ idx, hex: "64748B" });
        });
      }
      perChartPointColors.push(singlePointOverrides);

      slide.addChart(chartType, chartData as never, {
        x: 0.45,
        y: 1.28,
        w: 12.43,
        h: 5.2 - summaryHeight,
        barDir: spec.kind === "bar" ? "bar" : "col",
        barGrouping: "clustered",
        chartColors: colors,
        valAxisMinVal: 0,
        showValue: true,
        dataLabelPosition: spec.kind === "line" ? "t" : "outEnd",
        dataLabelColor: "0F172A",
        dataLabelFontSize: 10,
        dataLabelFontBold: true,
        dataLabelFormatCode: numFmt,
        showLegend: spec.series.length > 1,
        legendPos: "t",
        legendFontSize: 9.5,
        catAxisLabelColor: "334155",
        catAxisLabelFontSize: 10,
        valAxisLabelColor: "475569",
        valAxisLabelFontSize: 9,
        valGridLine: { color: "E2E8F0", style: "dash", size: 0.75 },
        catGridLine: { style: "none" },
      });
      renderedVisual = true;
    } else if (isValidPngDataUrl(mainImg)) {
      try {
        slide.addImage({
          data: mainImg,
          x: 0.55,
          y: 1.28,
          w: 12.23,
          h: 5.2,
          sizing: { type: "contain", w: 12.23, h: 5.2 },
        });
        renderedVisual = true;
      } catch {
        renderedVisual = false;
      }
    }

    if (!renderedVisual && spec.tableColumns.length > 0 && spec.tableRows.length > 0) {
      // Headless fallback: clean executive data table
      const headerRow = spec.tableColumns.map((c) => ({
        text: c.label,
        options: { bold: true, fill: { color: "1D4ED8" }, color: "FFFFFF", fontSize: 9 },
      }));
      const bodyRows = spec.tableRows.slice(0, 12).map((r, rIdx) =>
        spec.tableColumns.map((c) => ({
          text: r[c.key] !== null && r[c.key] !== undefined ? String(r[c.key]) : "-",
          options: {
            fill: { color: rIdx % 2 === 0 ? "FFFFFF" : "F8FAFC" },
            color: "0F172A",
            fontSize: 8.5,
          },
        }))
      );
      slide.addTable([headerRow, ...bodyRows] as never, {
        x: 0.45,
        y: 1.35,
        w: 12.43,
        border: { type: "solid", color: "CBD5E1", pt: 0.5 },
        fontFace: "Segoe UI",
      });
    }

    // Bottom Mandatory Provenance Footer
    slide.addShape(pres.ShapeType.rect, {
      x: 0,
      y: 6.72,
      w: 13.333,
      h: 0.78,
      fill: { color: "F8FAFC" },
      line: { color: "CBD5E1", width: 0.75 },
    });

    slide.addText(
      [
        {
          text: `${spec.provenance.period}  •  Satuan: ${spec.unit}  •  Sumber: ${spec.provenance.source}  •  Status: ${spec.provenance.datasetStatus}\n`,
          options: { fontSize: 8.5, bold: true, color: "334155" },
        },
        {
          text: "Human-owned SWP decision support (Owner: SWP Sr Expert • Approver: OE Division Head). *FY2026 = simulasi target.",
          options: { fontSize: 8, color: "64748B" },
        },
      ],
      {
        x: 0.45,
        y: inResponse ? 6.75 : 6.8,
        w: 12.43,
        h: inResponse ? 0.38 : 0.62,
        fontFace: "Segoe UI",
        valign: "middle",
        margin: 0,
      }
    );
  }

  if (body.length && !inResponse) {
    slide.addText(body.join("\n"), {
      x: 0.45, y: 6.66 - summaryHeight, w: 12.43, h: summaryHeight,
      fontFace: "Segoe UI", fontSize: 13, color: "334155", fit: "shrink", margin: 0,
    });
  }
  return slide;
}

/**
 * Draws a crisp pure-vector column chart directly into jsPDF (used as fallback when no browser PNG is supplied,
 * guaranteeing 100% sharp vector charts even in headless API/server exports).
 */
function drawVectorColumnChartPdf(
  doc: jsPDF,
  opts: {
    x: number;
    y: number;
    w: number;
    h: number;
    labels: string[];
    values: Array<number | null>;
    barColors: string[];
    valueLabels: string[];
  }
) {
  const { x, y, w, h, labels, values, barColors, valueLabels } = opts;
  const padL = 8;
  const padR = 4;
  const padT = 6;
  const padB = 7;
  const plotX = x + padL;
  const plotY = y + padT;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;

  const numericVals = values.filter((v): v is number => v !== null && Number.isFinite(v));
  const maxVal = Math.max(0.01, ...numericVals) * 1.18;

  // Horizontal dashed gridlines & zero baseline
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.2);
  for (let i = 1; i <= 3; i++) {
    const gy = plotY + plotH - (plotH * i) / 3;
    doc.line(plotX, gy, plotX + plotW, gy);
  }
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.3);
  doc.line(plotX, plotY + plotH, plotX + plotW, plotY + plotH);

  const count = Math.max(1, labels.length);
  const slotW = plotW / count;
  const barW = Math.min(18, slotW * 0.56);

  labels.forEach((lbl, idx) => {
    const val = values[idx];
    const cx = plotX + slotW * idx + slotW / 2;
    if (val !== null && Number.isFinite(val)) {
      const barH = Math.max(0.8, (Math.max(0, val) / maxVal) * plotH);
      const bx = cx - barW / 2;
      const by = plotY + plotH - barH;
      const [r, g, b] = hexToRgb(barColors[idx] ?? "#1D4ED8");
      doc.setFillColor(r, g, b);
      doc.roundedRect(bx, by, barW, barH, 0.8, 0.8, "F");

      // Direct value label above bar
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.5);
      doc.setTextColor(15, 23, 42);
      doc.text(pdfSafeText(valueLabels[idx] ?? String(val)), cx, by - 1.5, { align: "center" });
    }

    // X-axis year label
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(51, 65, 85);
    doc.text(pdfSafeText(lbl), cx, plotY + plotH + 4.2, { align: "center" });
  });
}

/**
 * Generates a 16:9 Widescreen Landscape Executive Slide PDF (.pdf) as a Node Buffer.
 * Supports both 4-chart Business Overview 1-slide layouts and single 3-year demography charts.
 */
export async function generatePdfBuffer(
  spec: SwpChartSpec,
  chartImages?: Record<string, string>,
  options?: { deckMode?: SwpDeckMode }
): Promise<Buffer> {
  // 16:9 widescreen slide dimensions in mm (297mm x 167.06mm)
  const pageW = 297;
  const pageH = 167.06;
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: [pageW, pageH],
  });

  doc.setProperties({
    title: pdfSafeText(spec.businessOverview?.slideTitle ?? spec.title),
    subject: pdfSafeText(spec.provenance.period),
    author: "LANTIP SWP AI",
  });

  const deckMode = options?.deckMode ?? spec.preferredDeckMode ?? "single_slide";
  if (deckMode === "executive_deck") {
    buildPdfExecutiveDeck(doc, spec, drawVectorColumnChartPdf, chartImages);
  } else {
    drawPdfChartPage(doc, spec, chartImages);
  }
  return Buffer.from(doc.output("arraybuffer"));
}

function drawPdfSeries(doc: jsPDF, spec: SwpChartSpec, bottom: number) {
  const values = spec.series.flatMap(series => series.values).filter((v): v is number => v !== null);
  const min = Math.min(0, ...values);
  const max = Math.max(0, ...values);
  const horizontal = spec.kind === "bar";
  const categoryCount = spec.xAxisLabels.length;
  const left = horizontal ? 68 : 20;
  const right = 278;
  const top = 41;
  const slot = (horizontal ? bottom - top : right - left) / categoryCount;
  const position = (v: number) => {
    const fraction = (v - min) / (max - min || 1);
    return horizontal ? left + fraction * (right - left) : bottom - fraction * (bottom - top);
  };
  const zero = position(0);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(51, 65, 85);
  spec.xAxisLabels.forEach((label, index) => {
    const name = spec.targetSimulationFlags?.[index] && !label.endsWith("*") ? label + "*" : label;
    if (horizontal) doc.text(pdfSafeText(name), left - 2, top + slot * (index + 0.5), { align: "right", maxWidth: 61 });
    else doc.text(pdfSafeText(name), left + slot * (index + 0.5), bottom + 4, { align: "center", maxWidth: slot });
  });
  doc.setDrawColor(148, 163, 184);
  if (horizontal) doc.line(zero, top, zero, bottom);
  else doc.line(left, zero, right, zero);
  spec.series.forEach((series, s) => {
    const rgb = hexToRgb(series.color);
    doc.setDrawColor(...rgb);
    doc.setFillColor(...rgb);
    const legendX = 12 + (s % 4) * 70;
    const legendY = 29 + Math.floor(s / 4) * 4;
    doc.rect(legendX, legendY, 3, 2, "F");
    doc.text(pdfSafeText(series.name), legendX + 5, legendY + 2, { maxWidth: 61 });
    let previous: { x: number; y: number } | undefined;
    series.values.forEach((v, i) => {
      if (v === null) { previous = undefined; return; }
      const category = slot * (i + 0.5);
      const point = position(v);
      const width = (slot * 0.72) / spec.series.length;
      const offset = slot * i + slot * 0.14 + s * width;
      if (spec.kind === "line") {
        const x = left + category;
        if (previous) doc.line(previous.x, previous.y, x, point);
        doc.circle(x, point, 0.8, "F");
        previous = { x, y: point };
        doc.text(String(v), x, point - 1.8, { align: "center" });
      } else if (horizontal) {
        doc.rect(Math.min(zero, point), top + offset, Math.abs(point - zero), width, "F");
        doc.text(String(v), point + 1, top + offset + width / 2 + 1);
      } else {
        doc.rect(left + offset, Math.min(zero, point), width, Math.abs(zero - point), "F");
        doc.text(String(v), left + offset + width / 2, point - 1.2, { align: "center" });
      }
    });
  });
}

function drawPdfChartPage(doc: jsPDF, spec: SwpChartSpec, chartImages?: Record<string, string>, inResponse = false, hasBody = false) {
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  // White background + Top corporate blue accent bar
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, pageW, pageH, "F");
  doc.setFillColor(29, 78, 216);
  doc.rect(0, 0, pageW, 2.2, "F");

  if (spec.kind === "business_overview_slide" && spec.businessOverview) {
    const ov = spec.businessOverview;

    // Header
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text("LANTIP  |  STRATEGIC WORKFORCE PLANNING  |  EXECUTIVE SLIDE", 8, 7.2);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(ov.slideTitle), 8, 13.8);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    doc.text(pdfSafeText(spec.subtitle), 8, inResponse ? 21 : 18.5);

    // Status pills top-right
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(245, 158, 11);
    doc.roundedRect(231, 5.2, 58, 5.8, 1.2, 1.2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7);
    doc.setTextColor(146, 64, 14);
    doc.text("DATA DUMMY | FY2026* Sim Target", 260, 9.1, { align: "center" });

    if (ov.forecastYear) {
      doc.setFillColor(238, 242, 255);
      doc.setDrawColor(99, 102, 241);
      doc.roundedRect(231, 12.2, 58, 5.4, 1.2, 1.2, "FD");
      doc.setTextColor(55, 48, 163);
      doc.text(`Skenario Forecast ${ov.forecastYear}F`, 260, 15.8, { align: "center" });
    }

    // 2x2 Quadrant Grid
    const cardW = 138;
    const reduction = hasBody ? 14 : 0;
    const cardH = 61.5 - reduction;
    const positions = [
      { x: 8, y: 22 },
      { x: 151, y: 22 },
      { x: 8, y: 86.2 - reduction },
      { x: 151, y: 86.2 - reduction },
    ];

    ov.panels.slice(0, 4).forEach((panel, idx) => {
      const pos = positions[idx];
      const [ar, ag, ab] = hexToRgb(panel.color);
      const badge = getBadgeStyle(panel);
      const [br, bg, bb] = hexToRgb(badge.bgHex);
      const [tr, tg, tb] = hexToRgb(badge.textHex);

      // Card outline
      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.roundedRect(pos.x, pos.y, cardW, cardH, 1.8, 1.8, "FD");

      // Top colored accent strip
      doc.setFillColor(ar, ag, ab);
      doc.rect(pos.x, pos.y, cardW, 1.2, "F");

      // Title
      doc.setFont("helvetica", "bold");
      doc.setFontSize(9.5);
      doc.setTextColor(15, 23, 42);
      doc.text(pdfSafeText(`${panel.title} (${panel.unit})`), pos.x + 3.2, pos.y + 6.2);

      // Badge
      doc.setFillColor(br, bg, bb);
      doc.setDrawColor(tr, tg, tb);
      doc.setLineWidth(0.2);
      doc.roundedRect(pos.x + cardW - 35, pos.y + 2.4, 32, 5.2, 1, 1, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.setTextColor(tr, tg, tb);
      doc.text(pdfSafeText(badge.label), pos.x + cardW - 19, pos.y + 5.8, { align: "center" });

      // Chart Area (high-DPI ECharts PNG if valid, else automatic pure-vector fallback!)
      const panelImg = chartImages?.[panel.key];
      const chartX = pos.x + 2.5;
      const chartY = pos.y + 8.6;
      const chartW = cardW - 5;
      const chartH = 38.2 - reduction;

      let imgRendered = false;
      if (isValidPngDataUrl(panelImg)) {
        try {
          doc.addImage(panelImg, "PNG", chartX, chartY, chartW, chartH, undefined, "FAST");
          imgRendered = true;
        } catch {
          imgRendered = false;
        }
      }
      if (!imgRendered) {
        drawVectorColumnChartPdf(doc, {
          x: chartX,
          y: chartY,
          w: chartW,
          h: chartH,
          labels: panel.points.map((p) => p.year),
          values: panel.points.map((p) => p.value),
          barColors: panel.points.map((p) =>
            p.isForecast
              ? `#${getForecastAccentHex(panel)}`
              : p.isTargetSimulation
                ? "#64748B"
                : panel.color
          ),
          valueLabels: panel.points.map((p) =>
            p.value === null
              ? "-"
              : panel.key === "headcount"
                ? String(Math.round(p.value))
                : String(p.value)
          ),
        });
      }

      // Calculation & YoY % Strip
      const calcY = pos.y + 47.6 - reduction;
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(pos.x + 2.5, calcY, cardW - 5, 12.2, 1, 1, "FD");

      const yoyText = pdfSafeText(buildPanelYoYSummary(panel));
      const calcText = pdfSafeText(
        panel.forecastCalculation
          ? `Kalkulasi ${panel.forecastCalculation.forecastYear}F: ${panel.forecastCalculation.formulaText}`
          : panel.unitUnavailableNote ?? `Satuan: ${panel.unit} | Baseline nol`
      );

      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.5);
      doc.setTextColor(71, 85, 105);
      const stripWidth = cardW - 9;
      const yoyLines = doc.splitTextToSize(yoyText, stripWidth) as string[];
      doc.text(yoyLines, pos.x + 4.2, calcY + 2.8, { lineHeightFactor: 1 });

      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.8);
      if (panel.forecastCalculation?.direction === "down") {
        doc.setTextColor(185, 28, 28);
      } else if (panel.forecastCalculation?.direction === "up") {
        doc.setTextColor(4, 120, 87);
      } else {
        doc.setTextColor(15, 23, 42);
      }
      const fullCalc = panel.crossCheckNote
        ? `${calcText} (${pdfSafeText(panel.crossCheckNote)})`
        : calcText;
      const calcTop = calcY + 3.8 + yoyLines.length * 2.3;
      let calcSize = 6.8;
      let calcLines = doc.splitTextToSize(fullCalc, stripWidth) as string[];
      while (calcSize > 3 && calcLines.length * calcSize / doc.internal.scaleFactor > calcY + 12 - calcTop) {
        calcSize -= 0.4;
        doc.setFontSize(calcSize);
        calcLines = doc.splitTextToSize(fullCalc, stripWidth);
      }
      doc.text(calcLines, pos.x + 4.2, calcTop, { baseline: "top", lineHeightFactor: 1 });
    });

    // Bottom Provenance Footer
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(0, 151.2, pageW, 15.9, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(51, 65, 85);
    doc.text(
      pdfSafeText(
        `${spec.provenance.period}${ov.forecastYear ? ` + ${ov.forecastYear}F Skenario` : ""} | Scope: ${ov.scopeLabel} | Sumber: ${spec.provenance.source} | Status: ${spec.provenance.datasetStatus}`
      ),
      8,
      inResponse ? 154 : 157.2
    );

    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      "Rule 4: Production = output operasional mentah; KPI SWP = Revenue/HC. Simulasi memerlukan review SWP Sr Expert & persetujuan OE Division Head.",
      8,
      inResponse ? 157.8 : 162.4
    );
  } else {
    // Standard Single Chart 1-Page Executive Slide PDF
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text("LANTIP  |  STRATEGIC WORKFORCE PLANNING VISUAL", 10, 8.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(spec.title).slice(0, 85), 10, 15.5);

    if (spec.takeaway) {
      doc.setFont("helvetica", "normal");
      doc.setFontSize(8.8);
      doc.setTextColor(51, 65, 85);
      const wrapped = doc.splitTextToSize(pdfSafeText(spec.takeaway), 277) as string[];
      doc.text(wrapped.slice(0, 2), 10, 21.5);
    }

    // Status pill
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(245, 158, 11);
    doc.roundedRect(228, 5.5, 59, 6.2, 1.2, 1.2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.2);
    doc.setTextColor(146, 64, 14);
    doc.text(pdfSafeText(spec.provenance.datasetStatus).slice(0, 34), 257.5, 9.7, {
      align: "center",
    });

    const mainImg = chartImages?.main;
    let mainImgRendered = false;
    if (isValidPngDataUrl(mainImg)) {
      try {
        doc.addImage(mainImg, "PNG", 12, 30, 273, 116, undefined, "FAST");
        mainImgRendered = true;
      } catch {
        mainImgRendered = false;
      }
    }

    if (inResponse && !mainImgRendered && (spec.kind === "line" || spec.kind === "bar" || spec.series.length > 1)) {
      drawPdfSeries(doc, spec, hasBody ? 106 : 132);
    } else if (!mainImgRendered && spec.series.length > 0 && spec.xAxisLabels.length > 0) {
      const s0 = spec.series[0];
      drawVectorColumnChartPdf(doc, {
        x: 16,
        y: 32,
        w: 265,
        h: hasBody ? 86 : 112,
        labels: spec.xAxisLabels.map((lbl, idx) =>
          spec.targetSimulationFlags?.[idx] ? `${lbl}*` : lbl
        ),
        values: s0.values,
        barColors: s0.values.map((_, idx) =>
          spec.targetSimulationFlags?.[idx] ? "#3B82F6" : s0.color
        ),
        valueLabels: s0.values.map((v) => (v === null ? "-" : String(v))),
      });
    } else if (!mainImgRendered && spec.tableColumns.length > 0 && spec.tableRows.length > 0) {
      // Compact table fallback
      let ty = 36;
      const colW = 277 / spec.tableColumns.length;
      doc.setFillColor(29, 78, 216);
      doc.rect(10, ty - 5, 277, 7.5, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      doc.setTextColor(255, 255, 255);
      spec.tableColumns.forEach((c, ci) => {
        doc.text(pdfSafeText(c.label).slice(0, 24), 12 + ci * colW, ty);
      });
      ty += 7.5;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.8);
      doc.setTextColor(15, 23, 42);
      spec.tableRows.slice(0, 14).forEach((row, rIdx) => {
        if (rIdx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(10, ty - 4.8, 277, 6.8, "F");
        }
        spec.tableColumns.forEach((c, ci) => {
          const val = row[c.key] !== null && row[c.key] !== undefined ? String(row[c.key]) : "-";
          doc.text(pdfSafeText(val).slice(0, 26), 12 + ci * colW, ty);
        });
        ty += 6.8;
      });
    }

    // Bottom Provenance Footer
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(0, 150.5, pageW, 16.6, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.text(
      pdfSafeText(
        `${spec.provenance.period} | Satuan: ${spec.unit} | Sumber: ${spec.provenance.source} | Status: ${spec.provenance.datasetStatus}`
      ),
      10,
      inResponse ? 154 : 156.8
    );

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(
      "Human-owned SWP decision support (Owner: SWP Sr Expert | Approver: OE Division Head). *FY2026 = simulasi target.",
      10,
      inResponse ? 157.8 : 162.4
    );
  }

}
