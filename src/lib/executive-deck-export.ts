import type PptxGenJS from "pptxgenjs";
import type { jsPDF } from "jspdf";
import type { BusinessOverviewPanelSpec, SwpChartSpec } from "./types";

const HEX_STRIP = (hex: string) => hex.replace(/^#/, "").toUpperCase();

function hexToRgb(hex: string): [number, number, number] {
  const clean = HEX_STRIP(hex);
  const num = parseInt(clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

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

function getForecastAccentHex(panel: BusinessOverviewPanelSpec): string {
  const dir = panel.forecastCalculation?.direction;
  if (dir === "down") return "DC2626";
  if (dir === "up") return "059669";
  return "4F46E5";
}

function buildPanelYoYSummary(panel: BusinessOverviewPanelSpec): string {
  const parts: string[] = [];
  for (let i = 1; i < panel.points.length; i++) {
    const prev = panel.points[i - 1];
    const curr = panel.points[i];
    if (curr.isForecast || curr.yoyPctFormatted === null) continue;
    parts.push(`${prev.year}→${curr.year}: ${curr.yoyPctFormatted} (${curr.yoyDeltaFormatted ?? "-"})`);
  }
  return parts.length > 0 ? `Perubahan Historis: ${parts.join("  |  ")}` : "Baseline historis";
}

function isValidPngDataUrl(val: unknown): val is string {
  return typeof val === "string" && /^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(val);
}

function addPptxChrome(
  pres: PptxGenJS,
  slide: PptxGenJS.Slide,
  opts: {
    kicker: string;
    title: string;
    subtitle: string;
    pageNum: number;
    totalPages: number;
    footerLeft: string;
    statusBadge: string;
  }
) {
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

  slide.addText(opts.kicker, {
    x: 0.4,
    y: 0.16,
    w: 9.2,
    h: 0.2,
    fontSize: 8.5,
    bold: true,
    color: "64748B",
    fontFace: "Segoe UI",
    margin: 0,
  });

  slide.addText(opts.title, {
    x: 0.4,
    y: 0.36,
    w: 9.4,
    h: 0.38,
    fontSize: 20,
    bold: true,
    color: "0F172A",
    fontFace: "Segoe UI",
    margin: 0,
  });

  slide.addText(opts.subtitle, {
    x: 0.4,
    y: 0.74,
    w: 9.6,
    h: 0.24,
    fontSize: 9.5,
    color: "475569",
    fontFace: "Segoe UI",
    margin: 0,
  });

  // Top-right status pill
  slide.addShape(pres.ShapeType.roundRect, {
    x: 10.15,
    y: 0.24,
    w: 2.78,
    h: 0.28,
    fill: { color: "FEF3C7" },
    line: { color: "F59E0B", width: 0.75 },
  });
  slide.addText(opts.statusBadge.slice(0, 34), {
    x: 10.15,
    y: 0.24,
    w: 2.78,
    h: 0.28,
    fontSize: 8,
    bold: true,
    color: "92400E",
    align: "center",
    valign: "middle",
    fontFace: "Segoe UI",
    margin: 0,
  });

  // Footer band
  slide.addShape(pres.ShapeType.rect, {
    x: 0,
    y: 6.92,
    w: 13.333,
    h: 0.58,
    fill: { color: "F8FAFC" },
    line: { color: "CBD5E1", width: 0.75 },
  });

  slide.addText(opts.footerLeft, {
    x: 0.4,
    y: 7.0,
    w: 11.4,
    h: 0.42,
    fontSize: 8,
    color: "475569",
    valign: "middle",
    fontFace: "Segoe UI",
    margin: 0,
  });

  slide.addText(`${opts.pageNum} / ${opts.totalPages}`, {
    x: 11.9,
    y: 7.0,
    w: 1.03,
    h: 0.42,
    fontSize: 8.5,
    bold: true,
    color: "1E3A8A",
    align: "right",
    valign: "middle",
    fontFace: "Segoe UI",
    margin: 0,
  });
}

function addNativePanelChartPptx(
  pres: PptxGenJS,
  slide: PptxGenJS.Slide,
  panel: BusinessOverviewPanelSpec,
  box: { x: number; y: number; w: number; h: number },
  perChartPointColors: Array<Array<{ idx: number; hex: string }>>
) {
  const validPoints = panel.points.filter(
    (p): p is typeof p & { value: number } => p.value !== null && Number.isFinite(p.value)
  );
  if (validPoints.length === 0) {
    slide.addText("Data numerik tidak tersedia untuk periode ini (Rule 1).", {
      x: box.x + 0.2,
      y: box.y + box.h / 2 - 0.3,
      w: box.w - 0.4,
      h: 0.6,
      fontSize: 10,
      italic: true,
      color: "64748B",
      align: "center",
      valign: "middle",
      fontFace: "Segoe UI",
    });
    return;
  }

  const accentHex = HEX_STRIP(panel.color);
  const overrides: Array<{ idx: number; hex: string }> = [];
  validPoints.forEach((p, idx) => {
    if (p.isForecast) overrides.push({ idx, hex: getForecastAccentHex(panel) });
    else if (p.isTargetSimulation) overrides.push({ idx, hex: "64748B" });
  });
  perChartPointColors.push(overrides);

  const numFmt = panel.key === "headcount" ? "#,##0" : "#,##0.00";
  slide.addChart(
    pres.ChartType.bar,
    [
      {
        name: panel.shortTitle,
        labels: validPoints.map((p) => p.year),
        values: validPoints.map((p) => p.value),
      },
    ] as never,
    {
      x: box.x,
      y: box.y,
      w: box.w,
      h: box.h,
      barDir: "col",
      barGrouping: "clustered",
      barGapWidthPct: 45,
      chartColors: [accentHex],
      valAxisMinVal: 0,
      showValue: true,
      dataLabelPosition: "outEnd",
      dataLabelColor: "0F172A",
      dataLabelFontSize: 9.5,
      dataLabelFontBold: true,
      dataLabelFormatCode: numFmt,
      showLegend: false,
      catAxisLabelColor: "334155",
      catAxisLabelFontSize: 9.5,
      valAxisLabelColor: "64748B",
      valAxisLabelFontSize: 8.5,
      valGridLine: { color: "E2E8F0", style: "dash", size: 0.5 },
      catGridLine: { style: "none" },
      plotArea: { fill: { color: "FFFFFF" } },
    }
  );
}

/**
 * Builds a complete 5-Slide (for Business Overview) or 4-Slide (for single charts) Executive PPTX Deck.
 */
export function buildPptxExecutiveDeck(
  pres: PptxGenJS,
  spec: SwpChartSpec,
  perChartPointColors: Array<Array<{ idx: number; hex: string }>>,
  chartImages?: Record<string, string>
) {
  const isOverview = spec.kind === "business_overview_slide" && Boolean(spec.businessOverview);
  const totalPages = isOverview ? 5 : 4;
  const ov = spec.businessOverview;
  const deckTitle = ov?.slideTitle ?? spec.title;
  const footerLeft = `${spec.provenance.period}  •  Sumber: ${spec.provenance.source}  •  ${spec.provenance.datasetStatus}  •  Owner: SWP Sr Expert | Approver: OE Division Head`;

  // =========================================================================
  // SLIDE 1: EXECUTIVE COVER & HEADLINE KPI SUMMARY
  // =========================================================================
  const s1 = pres.addSlide();
  s1.background = { color: "0F172A" };

  // Corporate Royal Blue vertical accent bar & subtle right card
  s1.addShape(pres.ShapeType.rect, {
    x: 0,
    y: 0,
    w: 0.28,
    h: 7.5,
    fill: { color: "1D4ED8" },
    line: { color: "1D4ED8", width: 0 },
  });

  s1.addText("LANTIP  •  STRATEGIC WORKFORCE PLANNING AI", {
    x: 0.75,
    y: 0.75,
    w: 9.5,
    h: 0.3,
    fontSize: 10.5,
    bold: true,
    color: "93C5FD",
    fontFace: "Segoe UI",
    margin: 0,
  });

  s1.addText(deckTitle, {
    x: 0.75,
    y: 1.18,
    w: 11.6,
    h: 0.85,
    fontSize: 34,
    bold: true,
    color: "FFFFFF",
    fontFace: "Segoe UI",
    margin: 0,
  });

  s1.addText(spec.subtitle, {
    x: 0.75,
    y: 2.08,
    w: 11.5,
    h: 0.45,
    fontSize: 13,
    color: "CBD5E1",
    fontFace: "Segoe UI",
    margin: 0,
  });

  if (spec.takeaway) {
    s1.addShape(pres.ShapeType.roundRect, {
      x: 0.75,
      y: 2.7,
      w: 11.83,
      h: 0.85,
      fill: { color: "1E293B" },
      line: { color: "334155", width: 0.75 },
    });
    s1.addText(spec.takeaway, {
      x: 0.98,
      y: 2.78,
      w: 11.38,
      h: 0.7,
      fontSize: 11.5,
      color: "E2E8F0",
      valign: "middle",
      fontFace: "Segoe UI",
      margin: 0,
    });
  }

  // Executive KPI Summary Cards on Cover
  if (isOverview && ov) {
    const kpiW = 2.8;
    const kpiGap = 0.21;
    ov.panels.slice(0, 4).forEach((panel, idx) => {
      const kx = 0.75 + idx * (kpiW + kpiGap);
      const ky = 3.85;
      const latestPt = panel.points[panel.points.length - 1];
      const fc = panel.forecastCalculation;

      s1.addShape(pres.ShapeType.roundRect, {
        x: kx,
        y: ky,
        w: kpiW,
        h: 1.95,
        fill: { color: "1E293B" },
        line: { color: HEX_STRIP(panel.color), width: 1.2 },
      });
      s1.addShape(pres.ShapeType.rect, {
        x: kx,
        y: ky,
        w: kpiW,
        h: 0.08,
        fill: { color: HEX_STRIP(panel.color) },
        line: { color: HEX_STRIP(panel.color), width: 0 },
      });

      s1.addText(panel.shortTitle.toUpperCase(), {
        x: kx + 0.16,
        y: ky + 0.2,
        w: kpiW - 0.32,
        h: 0.24,
        fontSize: 9,
        bold: true,
        color: "94A3B8",
        fontFace: "Segoe UI",
        margin: 0,
      });

      s1.addText(latestPt?.formattedValue ?? "-", {
        x: kx + 0.16,
        y: ky + 0.52,
        w: kpiW - 0.32,
        h: 0.45,
        fontSize: 18,
        bold: true,
        color: "FFFFFF",
        fontFace: "Segoe UI",
        margin: 0,
      });

      const badgeText = fc
        ? `${fc.forecastYear}F: ${fc.changePctFormatted} (${fc.deltaFormatted})`
        : latestPt?.yoyPctFormatted
          ? `YoY: ${latestPt.yoyPctFormatted}`
          : `Satuan: ${panel.unit}`;
      const badgeColor =
        fc?.direction === "down" ? "FCA5A5" : fc?.direction === "up" ? "6EE7B7" : "93C5FD";

      s1.addText(badgeText, {
        x: kx + 0.16,
        y: ky + 1.05,
        w: kpiW - 0.32,
        h: 0.38,
        fontSize: 9.5,
        bold: true,
        color: badgeColor,
        fontFace: "Segoe UI",
        margin: 0,
      });

      s1.addText(`Periode: FY${latestPt?.year ?? "-"}`, {
        x: kx + 0.16,
        y: ky + 1.54,
        w: kpiW - 0.32,
        h: 0.24,
        fontSize: 8.5,
        color: "94A3B8",
        fontFace: "Segoe UI",
        margin: 0,
      });
    });
  } else {
    // Cover metadata strip for single-chart 4-slide deck
    const metaCards = [
      { label: "PERIODE ANALISIS", value: spec.provenance.period },
      { label: "SATUAN UTAMA", value: spec.unit },
      { label: "STATUS DATASET", value: spec.provenance.datasetStatus },
    ];
    metaCards.forEach((m, idx) => {
      const mx = 0.75 + idx * 4.02;
      s1.addShape(pres.ShapeType.roundRect, {
        x: mx,
        y: 3.95,
        w: 3.78,
        h: 1.5,
        fill: { color: "1E293B" },
        line: { color: "334155", width: 1 },
      });
      s1.addText(m.label, {
        x: mx + 0.2,
        y: 4.15,
        w: 3.38,
        h: 0.25,
        fontSize: 9,
        bold: true,
        color: "93C5FD",
        fontFace: "Segoe UI",
        margin: 0,
      });
      s1.addText(m.value, {
        x: mx + 0.2,
        y: 4.5,
        w: 3.38,
        h: 0.7,
        fontSize: 13,
        bold: true,
        color: "FFFFFF",
        fontFace: "Segoe UI",
        margin: 0,
      });
    });
  }

  // Cover bottom strip
  s1.addText(
    `Corporate HR / Organization Effectiveness  •  Executive Presentation (${totalPages} Slides)  •  ${spec.provenance.datasetStatus}`,
    {
      x: 0.75,
      y: 6.72,
      w: 10.8,
      h: 0.35,
      fontSize: 9,
      color: "94A3B8",
      fontFace: "Segoe UI",
      margin: 0,
    }
  );
  s1.addText(`1 / ${totalPages}`, {
    x: 11.8,
    y: 6.72,
    w: 0.78,
    h: 0.35,
    fontSize: 9,
    bold: true,
    color: "93C5FD",
    align: "right",
    fontFace: "Segoe UI",
    margin: 0,
  });

  if (isOverview && ov) {
    // =========================================================================
    // SLIDE 2: 2x2 EXECUTIVE DASHBOARD (4 SEPARATE CHARTS)
    // =========================================================================
    const s2 = pres.addSlide();
    addPptxChrome(pres, s2, {
      kicker: "SLIDE 2  •  EXECUTIVE DASHBOARD (4 SEPARATE METRICS)",
      title: `${ov.slideTitle} — Ringkasan 4 Metrik Utama`,
      subtitle: spec.subtitle,
      pageNum: 2,
      totalPages,
      footerLeft,
      statusBadge: "DATA DUMMY • FY2026* Sim Target",
    });

    const cardW = 6.18;
    const cardH = 2.78;
    const positions = [
      { x: 0.4, y: 1.08 },
      { x: 6.76, y: 1.08 },
      { x: 0.4, y: 4.0 },
      { x: 6.76, y: 4.0 },
    ];

    ov.panels.slice(0, 4).forEach((panel, idx) => {
      const pos = positions[idx];
      const accentHex = HEX_STRIP(panel.color);
      s2.addShape(pres.ShapeType.roundRect, {
        x: pos.x,
        y: pos.y,
        w: cardW,
        h: cardH,
        fill: { color: "FFFFFF" },
        line: { color: "CBD5E1", width: 1 },
      });
      s2.addShape(pres.ShapeType.rect, {
        x: pos.x,
        y: pos.y,
        w: cardW,
        h: 0.05,
        fill: { color: accentHex },
        line: { color: accentHex, width: 0 },
      });
      s2.addText(`${panel.title} (${panel.unit})`, {
        x: pos.x + 0.14,
        y: pos.y + 0.1,
        w: 4.3,
        h: 0.26,
        fontSize: 10.5,
        bold: true,
        color: "0F172A",
        fontFace: "Segoe UI",
        margin: 0,
      });

      if (panel.forecastCalculation) {
        const fc = panel.forecastCalculation;
        const isDown = fc.direction === "down";
        s2.addShape(pres.ShapeType.roundRect, {
          x: pos.x + cardW - 1.56,
          y: pos.y + 0.1,
          w: 1.42,
          h: 0.24,
          fill: { color: isDown ? "FEF2F2" : "ECFDF5" },
          line: { color: isDown ? "B91C1C" : "047857", width: 0.5 },
        });
        s2.addText(`${fc.forecastYear}F: ${fc.changePctFormatted}`, {
          x: pos.x + cardW - 1.56,
          y: pos.y + 0.1,
          w: 1.42,
          h: 0.24,
          fontSize: 8.5,
          bold: true,
          color: isDown ? "B91C1C" : "047857",
          align: "center",
          valign: "middle",
          fontFace: "Segoe UI",
          margin: 0,
        });
      }

      addNativePanelChartPptx(
        pres,
        s2,
        panel,
        { x: pos.x + 0.1, y: pos.y + 0.38, w: cardW - 0.2, h: 1.72 },
        perChartPointColors
      );

      const calcLine = panel.forecastCalculation
        ? `Kalkulasi ${panel.forecastCalculation.forecastYear}F: ${panel.forecastCalculation.formulaText}`
        : buildPanelYoYSummary(panel);
      s2.addShape(pres.ShapeType.rect, {
        x: pos.x + 0.12,
        y: pos.y + 2.16,
        w: cardW - 0.24,
        h: 0.52,
        fill: { color: "F8FAFC" },
        line: { color: "E2E8F0", width: 0.5 },
      });
      s2.addText(calcLine, {
        x: pos.x + 0.18,
        y: pos.y + 2.19,
        w: cardW - 0.36,
        h: 0.46,
        fontSize: 8,
        bold: true,
        color: "1E293B",
        valign: "middle",
        fontFace: "Segoe UI",
        margin: 0,
      });
    });

    // =========================================================================
    // SLIDE 3: DEEP DIVE — PRODUCTION & REVENUE
    // =========================================================================
    const buildDeepDiveSlide = (
      pageNum: number,
      kicker: string,
      slideHeading: string,
      pair: [BusinessOverviewPanelSpec, BusinessOverviewPanelSpec],
      extraBanner?: string
    ) => {
      const s = pres.addSlide();
      addPptxChrome(pres, s, {
        kicker,
        title: slideHeading,
        subtitle: `${ov.scopeLabel} • Analisis Historis & Simulasi Kalkulasi ${ov.forecastYear ? `${ov.forecastYear}F` : ""}`,
        pageNum,
        totalPages,
        footerLeft,
        statusBadge: "DATA DUMMY • FY2026* Sim Target",
      });

      const colW = 6.18;
      const cardH = extraBanner ? 4.92 : 5.56;
      pair.forEach((panel, i) => {
        const cx = i === 0 ? 0.4 : 6.76;
        const cy = 1.12;
        const accentHex = HEX_STRIP(panel.color);

        s.addShape(pres.ShapeType.roundRect, {
          x: cx,
          y: cy,
          w: colW,
          h: cardH,
          fill: { color: "FFFFFF" },
          line: { color: "CBD5E1", width: 1 },
        });
        s.addShape(pres.ShapeType.rect, {
          x: cx,
          y: cy,
          w: colW,
          h: 0.07,
          fill: { color: accentHex },
          line: { color: accentHex, width: 0 },
        });

        s.addText(`${panel.title} (${panel.unit})`, {
          x: cx + 0.18,
          y: cy + 0.14,
          w: 4.1,
          h: 0.32,
          fontSize: 13,
          bold: true,
          color: "0F172A",
          fontFace: "Segoe UI",
          margin: 0,
        });

        if (panel.forecastCalculation) {
          const fc = panel.forecastCalculation;
          const isDown = fc.direction === "down";
          s.addShape(pres.ShapeType.roundRect, {
            x: cx + colW - 1.75,
            y: cy + 0.14,
            w: 1.56,
            h: 0.3,
            fill: { color: isDown ? "FEF2F2" : "ECFDF5" },
            line: { color: isDown ? "B91C1C" : "047857", width: 0.75 },
          });
          s.addText(`${fc.forecastYear}F: ${fc.changePctFormatted}`, {
            x: cx + colW - 1.75,
            y: cy + 0.14,
            w: 1.56,
            h: 0.3,
            fontSize: 9.5,
            bold: true,
            color: isDown ? "B91C1C" : "047857",
            align: "center",
            valign: "middle",
            fontFace: "Segoe UI",
            margin: 0,
          });
        }

        addNativePanelChartPptx(
          pres,
          s,
          panel,
          { x: cx + 0.16, y: cy + 0.54, w: colW - 0.32, h: cardH - 1.85 },
          perChartPointColors
        );

        // Detailed YoY & Formula box
        const boxY = cy + cardH - 1.22;
        s.addShape(pres.ShapeType.roundRect, {
          x: cx + 0.16,
          y: boxY,
          w: colW - 0.32,
          h: 1.08,
          fill: { color: "F8FAFC" },
          line: { color: "E2E8F0", width: 0.75 },
        });

        const fc = panel.forecastCalculation;
        const fcColor = fc?.direction === "down" ? "B91C1C" : fc?.direction === "up" ? "047857" : "0F172A";
        s.addText(
          [
            {
              text: `${buildPanelYoYSummary(panel)}\n`,
              options: { fontSize: 8.5, color: "475569" },
            },
            {
              text: fc
                ? `Kalkulasi ${fc.forecastYear}F: ${fc.formulaText}`
                : `Nilai Terbaru: ${panel.points[panel.points.length - 1]?.formattedValue ?? "-"}`,
              options: { fontSize: 9.5, bold: true, color: fcColor },
            },
            ...(panel.crossCheckNote
              ? [{ text: `\n${panel.crossCheckNote}`, options: { fontSize: 8, italic: true, color: "6D28D9" } }]
              : []),
          ],
          {
            x: cx + 0.26,
            y: boxY + 0.08,
            w: colW - 0.52,
            h: 0.92,
            valign: "middle",
            fontFace: "Segoe UI",
            margin: 0,
          }
        );
      });

      if (extraBanner) {
        s.addShape(pres.ShapeType.roundRect, {
          x: 0.4,
          y: 6.14,
          w: 12.54,
          h: 0.65,
          fill: { color: "F5F3FF" },
          line: { color: "C4B5FD", width: 0.75 },
        });
        s.addText(extraBanner, {
          x: 0.56,
          y: 6.18,
          w: 12.22,
          h: 0.56,
          fontSize: 8.5,
          color: "4C1D95",
          valign: "middle",
          fontFace: "Segoe UI",
          margin: 0,
        });
      }
    };

    if (ov.panels.length >= 4) {
      buildDeepDiveSlide(
        3,
        "SLIDE 3  •  OPERATIONAL & FINANCIAL DEEP DIVE",
        "Production Output & Revenue Performance",
        [ov.panels[0], ov.panels[1]]
      );

      buildDeepDiveSlide(
        4,
        "SLIDE 4  •  WORKFORCE CAPACITY & PRODUCTIVITY DEEP DIVE",
        "Headcount Scale & Revenue per Headcount (SWP KPI)",
        [ov.panels[2], ov.panels[3]],
        ov.consistencyCheckNote
      );
    }

    // =========================================================================
    // SLIDE 5: CALCULATION AUDIT TABLE & GOVERNANCE SIGN-OFF
    // =========================================================================
    const s5 = pres.addSlide();
    addPptxChrome(pres, s5, {
      kicker: "SLIDE 5  •  DATA AUDIT TABLE & SWP GOVERNANCE",
      title: "Tabel Kalkulasi Lengkap & Tata Kelola SWP",
      subtitle: `${ov.scopeLabel} • Seluruh angka dihitung secara deterministik dari PostgreSQL SWP Master`,
      pageNum: 5,
      totalPages,
      footerLeft,
      statusBadge: "HUMAN-OWNED DECISION SUPPORT",
    });

    if (spec.tableColumns.length > 0 && spec.tableRows.length > 0) {
      const headerRow = spec.tableColumns.map((c) => ({
        text: c.label,
        options: {
          bold: true,
          fill: { color: "0F172A" },
          color: "FFFFFF",
          fontSize: 8,
          align: "left" as const,
        },
      }));
      const bodyRows = spec.tableRows.map((r, rIdx) =>
        spec.tableColumns.map((c) => ({
          text: r[c.key] !== null && r[c.key] !== undefined ? String(r[c.key]) : "-",
          options: {
            fill: { color: rIdx % 2 === 0 ? "FFFFFF" : "F8FAFC" },
            color: "0F172A",
            fontSize: 7.5,
            bold: c.key === "metric" || c.key === "forecastPct",
          },
        }))
      );

      s5.addTable([headerRow, ...bodyRows] as never, {
        x: 0.4,
        y: 1.15,
        w: 12.53,
        border: { type: "solid", color: "CBD5E1", pt: 0.5 },
        fontFace: "Segoe UI",
        rowH: 0.44,
      });
    }

    // 3 Governance Cards beneath table
    const govCards = [
      {
        title: "1. Provenance & Status Data (Rule 2)",
        accent: "1D4ED8",
        body: `Periode: ${spec.provenance.period}${ov.forecastYear ? ` + ${ov.forecastYear}F` : ""}\nSumber: ${spec.provenance.source}\nStatus: ${spec.provenance.datasetStatus}`,
      },
      {
        title: "2. Batas Metrik SWP (Rule 3 & Rule 4)",
        accent: "0D9488",
        body: "Production menampilkan output operasional mentah (business_target_value). KPI produktivitas resmi SWP adalah Revenue/HC (Rp miliar/HC). Perbandingan lintas industri bersifat deskriptif saja.",
      },
      {
        title: "3. Human-in-the-Loop Governance",
        accent: "EA580C",
        body: "Simulasi forecast merupakan bahan diskusi skenario — bukan persetujuan MPP/PHK otomatis.\nOwner: SWP Sr Expert\nApprover: OE Division Head",
      },
    ];

    govCards.forEach((g, idx) => {
      const gx = 0.4 + idx * 4.24;
      const gy = 4.35;
      s5.addShape(pres.ShapeType.roundRect, {
        x: gx,
        y: gy,
        w: 4.04,
        h: 2.32,
        fill: { color: "F8FAFC" },
        line: { color: "CBD5E1", width: 0.75 },
      });
      s5.addShape(pres.ShapeType.rect, {
        x: gx,
        y: gy,
        w: 4.04,
        h: 0.06,
        fill: { color: g.accent },
        line: { color: g.accent, width: 0 },
      });
      s5.addText(g.title, {
        x: gx + 0.16,
        y: gy + 0.16,
        w: 3.72,
        h: 0.3,
        fontSize: 10,
        bold: true,
        color: "0F172A",
        fontFace: "Segoe UI",
        margin: 0,
      });
      s5.addText(g.body, {
        x: gx + 0.16,
        y: gy + 0.52,
        w: 3.72,
        h: 1.65,
        fontSize: 8.5,
        color: "334155",
        valign: "top",
        fontFace: "Segoe UI",
        margin: 0,
      });
    });
    return;
  }

  // =========================================================================
  // 4-SLIDE EXECUTIVE DECK FOR SINGLE CHARTS (3-Year Demography, Benchmark, etc.)
  // =========================================================================
  // Slide 2: Full-Bleed Visual
  const s2 = pres.addSlide();
  addPptxChrome(pres, s2, {
    kicker: "SLIDE 2  •  EXECUTIVE VISUAL ANALYSIS",
    title: spec.title,
    subtitle: spec.takeaway ?? spec.subtitle,
    pageNum: 2,
    totalPages,
    footerLeft,
    statusBadge: spec.provenance.datasetStatus,
  });

  const mainImg = chartImages?.main;
  const isNative =
    (spec.kind === "column" || spec.kind === "bar" || spec.kind === "line") &&
    spec.series.length > 0 &&
    spec.xAxisLabels.length > 0 &&
    spec.series.some((s) => s.values.some((v) => v !== null && Number.isFinite(v)));

  if (isNative) {
    const labels = spec.xAxisLabels.map((lbl, idx) =>
      spec.targetSimulationFlags?.[idx] && !lbl.endsWith("*") ? `${lbl}*` : lbl
    );
    const overrides: Array<{ idx: number; hex: string }> = [];
    if (spec.series.length === 1 && spec.targetSimulationFlags) {
      spec.targetSimulationFlags.forEach((isSim, idx) => {
        if (isSim) overrides.push({ idx, hex: "64748B" });
      });
    }
    perChartPointColors.push(overrides);

    s2.addChart(
      spec.kind === "line" ? pres.ChartType.line : pres.ChartType.bar,
      spec.series.map((s) => ({
        name: s.name,
        labels,
        values: s.values.map((v) => v ?? 0),
      })) as never,
      {
        x: 0.45,
        y: 1.18,
        w: 12.43,
        h: 5.5,
        barDir: spec.kind === "bar" ? "bar" : "col",
        barGrouping: "clustered",
        chartColors: spec.series.map((s) => HEX_STRIP(s.color)),
        valAxisMinVal: 0,
        showValue: true,
        dataLabelPosition: spec.kind === "line" ? "t" : "outEnd",
        dataLabelColor: "0F172A",
        dataLabelFontSize: 10,
        dataLabelFontBold: true,
        dataLabelFormatCode: spec.unit === "HC" ? "#,##0" : "#,##0.00",
        showLegend: spec.series.length > 1,
        legendPos: "t",
        catAxisLabelColor: "334155",
        valAxisLabelColor: "475569",
        valGridLine: { color: "E2E8F0", style: "dash", size: 0.75 },
        catGridLine: { style: "none" },
      }
    );
  } else if (isValidPngDataUrl(mainImg)) {
    try {
      s2.addImage({
        data: mainImg,
        x: 0.55,
        y: 1.18,
        w: 12.23,
        h: 5.5,
        sizing: { type: "contain", w: 12.23, h: 5.5 },
      });
    } catch {
      // Fallback handled on Slide 3 table
    }
  }

  // Slide 3: Detailed Data & Audit Table
  const s3 = pres.addSlide();
  addPptxChrome(pres, s3, {
    kicker: "SLIDE 3  •  DETAILED DATA & AUDIT TABLE",
    title: `Rincian Data — ${spec.title}`,
    subtitle: `${spec.provenance.period} • Satuan: ${spec.unit}`,
    pageNum: 3,
    totalPages,
    footerLeft,
    statusBadge: spec.provenance.datasetStatus,
  });

  if (spec.tableColumns.length > 0 && spec.tableRows.length > 0) {
    const headerRow = spec.tableColumns.map((c) => ({
      text: c.label,
      options: { bold: true, fill: { color: "0F172A" }, color: "FFFFFF", fontSize: 9 },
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
    s3.addTable([headerRow, ...bodyRows] as never, {
      x: 0.45,
      y: 1.25,
      w: 12.43,
      border: { type: "solid", color: "CBD5E1", pt: 0.5 },
      fontFace: "Segoe UI",
      rowH: 0.38,
    });
  }

  // Slide 4: Provenance, Governance & Sign-Off
  const s4 = pres.addSlide();
  addPptxChrome(pres, s4, {
    kicker: "SLIDE 4  •  PROVENANCE & SWP GOVERNANCE",
    title: "Catatan Metodologi, Provenance & Persetujuan",
    subtitle: "Human-owned Strategic Workforce Planning decision support",
    pageNum: 4,
    totalPages,
    footerLeft,
    statusBadge: "GOVERNANCE SIGN-OFF",
  });

  const bulletNotes = [
    `Periode & Scope: ${spec.provenance.period} | Unit: ${spec.unit} | Sumber: ${spec.provenance.source}`,
    `Status Dataset: ${spec.provenance.datasetStatus} | Denominator: ${spec.provenance.denominator}`,
    ...spec.notes.slice(0, 5),
    "Owner: SWP Sr Expert  •  Final Approver: OE Division Head",
  ];

  s4.addShape(pres.ShapeType.roundRect, {
    x: 0.45,
    y: 1.28,
    w: 12.43,
    h: 5.25,
    fill: { color: "F8FAFC" },
    line: { color: "CBD5E1", width: 1 },
  });
  s4.addText(
    bulletNotes.map((line) => ({
      text: `${line}\n`,
      options: { bullet: true, fontSize: 11, color: "1E293B", paraSpaceAfter: 8 },
    })),
    {
      x: 0.75,
      y: 1.55,
      w: 11.83,
      h: 4.75,
      valign: "top",
      fontFace: "Segoe UI",
      margin: 0,
    }
  );
}

/**
 * Builds a matching 5-Page (Business Overview) or 4-Page (Single Chart) 16:9 Widescreen PDF Executive Deck.
 */
export function buildPdfExecutiveDeck(
  doc: jsPDF,
  spec: SwpChartSpec,
  drawVectorColumn: (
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
  ) => void,
  chartImages?: Record<string, string>
) {
  const pageW = 297;
  const pageH = 167.06;
  const isOverview = spec.kind === "business_overview_slide" && Boolean(spec.businessOverview);
  const totalPages = isOverview ? 5 : 4;
  const ov = spec.businessOverview;
  const deckTitle = ov?.slideTitle ?? spec.title;

  const drawPdfHeaderFooter = (
    pageNum: number,
    kicker: string,
    title: string,
    subtitle: string,
    statusLabel: string
  ) => {
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, pageW, pageH, "F");
    doc.setFillColor(29, 78, 216);
    doc.rect(0, 0, pageW, 2.2, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(pdfSafeText(kicker), 9, 7.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(title).slice(0, 82), 9, 14.2);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(71, 85, 105);
    doc.text(pdfSafeText(subtitle).slice(0, 125), 9, 19);

    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(245, 158, 11);
    doc.roundedRect(230, 5.2, 58, 5.8, 1.2, 1.2, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.8);
    doc.setTextColor(146, 64, 14);
    doc.text(pdfSafeText(statusLabel).slice(0, 32), 259, 9.1, { align: "center" });

    // Footer
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(0, 154, pageW, 13.06, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(
      pdfSafeText(
        `${spec.provenance.period} | Sumber: ${spec.provenance.source} | ${spec.provenance.datasetStatus} | Owner: SWP Sr Expert`
      ).slice(0, 135),
      9,
      161.5
    );
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(30, 58, 138);
    doc.text(`${pageNum} / ${totalPages}`, 288, 161.5, { align: "right" });
  };

  // =========================================================================
  // PAGE 1: EXECUTIVE COVER
  // =========================================================================
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, pageH, "F");
  doc.setFillColor(29, 78, 216);
  doc.rect(0, 0, 6.2, pageH, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(147, 197, 253);
  doc.text("LANTIP  |  STRATEGIC WORKFORCE PLANNING AI", 17, 20);

  doc.setFont("helvetica", "bold");
  doc.setFontSize(28);
  doc.setTextColor(255, 255, 255);
  doc.text(pdfSafeText(deckTitle).slice(0, 54), 17, 36);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.setTextColor(203, 213, 225);
  doc.text(pdfSafeText(spec.subtitle).slice(0, 110), 17, 46);

  if (spec.takeaway) {
    doc.setFillColor(30, 41, 59);
    doc.setDrawColor(51, 65, 85);
    doc.roundedRect(17, 56, 263, 19, 2, 2, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9.5);
    doc.setTextColor(226, 232, 240);
    const wrapped = doc.splitTextToSize(pdfSafeText(spec.takeaway), 252) as string[];
    doc.text(wrapped.slice(0, 2), 22, 64);
  }

  if (isOverview && ov) {
    ov.panels.slice(0, 4).forEach((panel, idx) => {
      const kx = 17 + idx * 67;
      const ky = 84;
      const [ar, ag, ab] = hexToRgb(panel.color);
      const latestPt = panel.points[panel.points.length - 1];
      const fc = panel.forecastCalculation;

      doc.setFillColor(30, 41, 59);
      doc.setDrawColor(ar, ag, ab);
      doc.setLineWidth(0.5);
      doc.roundedRect(kx, ky, 62, 44, 2, 2, "FD");
      doc.setFillColor(ar, ag, ab);
      doc.rect(kx, ky, 62, 1.8, "F");

      doc.setFont("helvetica", "bold");
      doc.setFontSize(7.5);
      doc.setTextColor(148, 163, 184);
      doc.text(pdfSafeText(panel.shortTitle.toUpperCase()), kx + 4, ky + 8);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(14);
      doc.setTextColor(255, 255, 255);
      doc.text(pdfSafeText(latestPt?.formattedValue ?? "-"), kx + 4, ky + 19);

      doc.setFont("helvetica", "bold");
      doc.setFontSize(8);
      if (fc?.direction === "down") doc.setTextColor(252, 165, 165);
      else if (fc?.direction === "up") doc.setTextColor(110, 231, 183);
      else doc.setTextColor(147, 197, 253);

      const line = fc
        ? `${fc.forecastYear}F: ${fc.changePctFormatted} (${fc.deltaFormatted})`
        : latestPt?.yoyPctFormatted
          ? `YoY: ${latestPt.yoyPctFormatted}`
          : panel.unit;
      doc.text(pdfSafeText(line).slice(0, 32), kx + 4, ky + 29);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.2);
      doc.setTextColor(148, 163, 184);
      doc.text(pdfSafeText(`Periode: FY${latestPt?.year ?? "-"}`), kx + 4, ky + 38);
    });
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text(
    pdfSafeText(
      `Corporate HR / Organization Effectiveness | Executive Deck (${totalPages} Slides) | ${spec.provenance.datasetStatus}`
    ),
    17,
    155
  );
  doc.setFont("helvetica", "bold");
  doc.setTextColor(147, 197, 253);
  doc.text(`1 / ${totalPages}`, 280, 155, { align: "right" });

  const renderPanelBoxPdf = (
    panel: BusinessOverviewPanelSpec,
    x: number,
    y: number,
    w: number,
    h: number,
    allowPng: boolean
  ) => {
    const [ar, ag, ab] = hexToRgb(panel.color);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, w, h, 1.8, 1.8, "FD");
    doc.setFillColor(ar, ag, ab);
    doc.rect(x, y, w, 1.3, "F");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(pdfSafeText(`${panel.title} (${panel.unit})`), x + 3.5, y + 6.5);

    const fc = panel.forecastCalculation;
    if (fc) {
      const isDown = fc.direction === "down";
      doc.setFillColor(isDown ? 254 : 236, isDown ? 242 : 253, isDown ? 242 : 245);
      doc.setDrawColor(isDown ? 185 : 4, isDown ? 28 : 120, isDown ? 28 : 87);
      doc.roundedRect(x + w - 35, y + 2.4, 32, 5.2, 1, 1, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(7);
      doc.setTextColor(isDown ? 185 : 4, isDown ? 28 : 120, isDown ? 28 : 87);
      doc.text(pdfSafeText(`${fc.forecastYear}F: ${fc.changePctFormatted}`), x + w - 19, y + 5.8, {
        align: "center",
      });
    }

    const chartH = h - 25;
    let pngOk = false;
    const panelImg = allowPng ? chartImages?.[panel.key] : undefined;
    if (isValidPngDataUrl(panelImg)) {
      try {
        doc.addImage(panelImg, "PNG", x + 3, y + 9, w - 6, chartH, undefined, "FAST");
        pngOk = true;
      } catch {
        pngOk = false;
      }
    }
    if (!pngOk) {
      drawVectorColumn(doc, {
        x: x + 3,
        y: y + 9,
        w: w - 6,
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

    // Calculation box
    const calcY = y + h - 14.5;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x + 3, calcY, w - 6, 12.2, 1, 1, "FD");
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6.5);
    doc.setTextColor(71, 85, 105);
    doc.text(pdfSafeText(buildPanelYoYSummary(panel)).slice(0, 102), x + 5, calcY + 4.5);

    doc.setFont("helvetica", "bold");
    doc.setFontSize(6.9);
    if (fc?.direction === "down") doc.setTextColor(185, 28, 28);
    else if (fc?.direction === "up") doc.setTextColor(4, 120, 87);
    else doc.setTextColor(15, 23, 42);
    const fcText = fc
      ? `Kalkulasi ${fc.forecastYear}F: ${fc.formulaText}`
      : `Satuan: ${panel.unit} | Baseline nol`;
    doc.text(pdfSafeText(fcText).slice(0, 108), x + 5, calcY + 9.6);
  };

  if (isOverview && ov) {
    // PAGE 2: 2x2 EXECUTIVE DASHBOARD
    doc.addPage([pageW, pageH], "landscape");
    drawPdfHeaderFooter(
      2,
      "SLIDE 2  |  EXECUTIVE DASHBOARD (4 SEPARATE METRICS)",
      `${ov.slideTitle} - Ringkasan 4 Metrik Utama`,
      spec.subtitle,
      "DATA DUMMY | FY2026* Sim Target"
    );
    const quadPos = [
      { x: 9, y: 23 },
      { x: 151, y: 23 },
      { x: 9, y: 88 },
      { x: 151, y: 88 },
    ];
    ov.panels.slice(0, 4).forEach((p, idx) => {
      renderPanelBoxPdf(p, quadPos[idx].x, quadPos[idx].y, 137, 62, true);
    });

    // PAGE 3: DEEP DIVE — PRODUCTION & REVENUE
    if (ov.panels.length >= 2) {
      doc.addPage([pageW, pageH], "landscape");
      drawPdfHeaderFooter(
        3,
        "SLIDE 3  |  OPERATIONAL & FINANCIAL DEEP DIVE",
        "Production Output & Revenue Performance",
        `${ov.scopeLabel} | Analisis Historis & Kalkulasi Forecast`,
        "DATA DUMMY | FY2026* Sim Target"
      );
      renderPanelBoxPdf(ov.panels[0], 9, 25, 137, 123, false);
      renderPanelBoxPdf(ov.panels[1], 151, 25, 137, 123, false);
    }

    // PAGE 4: DEEP DIVE — HEADCOUNT & PRODUCTIVITY
    if (ov.panels.length >= 4) {
      doc.addPage([pageW, pageH], "landscape");
      drawPdfHeaderFooter(
        4,
        "SLIDE 4  |  WORKFORCE CAPACITY & PRODUCTIVITY DEEP DIVE",
        "Headcount Scale & Revenue per Headcount (SWP KPI)",
        `${ov.scopeLabel} | Analisis Kapasitas & Produktivitas`,
        "DATA DUMMY | FY2026* Sim Target"
      );
      const boxH = ov.consistencyCheckNote ? 109 : 123;
      renderPanelBoxPdf(ov.panels[2], 9, 25, 137, boxH, false);
      renderPanelBoxPdf(ov.panels[3], 151, 25, 137, boxH, false);

      if (ov.consistencyCheckNote) {
        doc.setFillColor(245, 243, 255);
        doc.setDrawColor(196, 181, 253);
        doc.roundedRect(9, 137, 279, 13.5, 1.5, 1.5, "FD");
        doc.setFont("helvetica", "bold");
        doc.setFontSize(7.2);
        doc.setTextColor(76, 29, 149);
        const lines = doc.splitTextToSize(pdfSafeText(ov.consistencyCheckNote), 270) as string[];
        doc.text(lines.slice(0, 2), 13, 142.5);
      }
    }

    // PAGE 5: AUDIT TABLE & GOVERNANCE
    doc.addPage([pageW, pageH], "landscape");
    drawPdfHeaderFooter(
      5,
      "SLIDE 5  |  DATA AUDIT TABLE & SWP GOVERNANCE",
      "Tabel Kalkulasi Lengkap & Tata Kelola SWP",
      `${ov.scopeLabel} | Perhitungan Deterministik PostgreSQL SWP Master`,
      "HUMAN-OWNED DECISION SUPPORT"
    );

    if (spec.tableColumns.length > 0 && spec.tableRows.length > 0) {
      let ty = 31;
      const colW = 279 / spec.tableColumns.length;
      doc.setFillColor(15, 23, 42);
      doc.rect(9, ty - 5, 279, 7.5, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(6.6);
      doc.setTextColor(255, 255, 255);
      spec.tableColumns.forEach((c, ci) => {
        doc.text(pdfSafeText(c.label).slice(0, 22), 11 + ci * colW, ty);
      });
      ty += 7.5;

      doc.setFont("helvetica", "normal");
      doc.setFontSize(6.4);
      doc.setTextColor(15, 23, 42);
      spec.tableRows.forEach((row, rIdx) => {
        if (rIdx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(9, ty - 5, 279, 8.5, "F");
        }
        spec.tableColumns.forEach((c, ci) => {
          const val = row[c.key] !== null && row[c.key] !== undefined ? String(row[c.key]) : "-";
          doc.text(pdfSafeText(val).slice(0, 28), 11 + ci * colW, ty);
        });
        ty += 8.5;
      });
    }

    // 3 Governance Cards
    const govItems = [
      {
        title: "1. Provenance & Status (Rule 2)",
        body: `Periode: ${spec.provenance.period}${ov.forecastYear ? ` + ${ov.forecastYear}F` : ""} | Sumber: ${spec.provenance.source} | Status: ${spec.provenance.datasetStatus}`,
      },
      {
        title: "2. Batas Metrik SWP (Rule 3 & 4)",
        body: "Production adalah output operasional mentah; KPI produktivitas resmi SWP adalah Revenue/HC (Rp miliar/HC). Perbandingan lintas industri bersifat deskriptif.",
      },
      {
        title: "3. Human-in-the-Loop Sign-Off",
        body: "Simulasi forecast adalah bahan diskusi skenario (bukan persetujuan MPP/PHK otomatis). Owner: SWP Sr Expert | Approver: OE Division Head.",
      },
    ];
    govItems.forEach((g, idx) => {
      const gx = 9 + idx * 94.5;
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(gx, 96, 90, 50, 1.8, 1.8, "FD");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.2);
      doc.setTextColor(15, 23, 42);
      doc.text(pdfSafeText(g.title), gx + 4, 104);
      doc.setFont("helvetica", "normal");
      doc.setFontSize(7.4);
      doc.setTextColor(51, 65, 85);
      const wrapped = doc.splitTextToSize(pdfSafeText(g.body), 82) as string[];
      doc.text(wrapped.slice(0, 6), gx + 4, 112);
    });
    return;
  }

  // 4-PAGE PDF DECK FOR SINGLE CHARTS
  // Page 2: Visual
  doc.addPage([pageW, pageH], "landscape");
  drawPdfHeaderFooter(
    2,
    "SLIDE 2  |  EXECUTIVE VISUAL ANALYSIS",
    spec.title,
    spec.takeaway ?? spec.subtitle,
    spec.provenance.datasetStatus
  );
  const mainImg = chartImages?.main;
  let pngRendered = false;
  if (isValidPngDataUrl(mainImg)) {
    try {
      doc.addImage(mainImg, "PNG", 12, 26, 273, 122, undefined, "FAST");
      pngRendered = true;
    } catch {
      pngRendered = false;
    }
  }
  if (!pngRendered && spec.series.length > 0 && spec.xAxisLabels.length > 0) {
    const s0 = spec.series[0];
    drawVectorColumn(doc, {
      x: 16,
      y: 28,
      w: 265,
      h: 118,
      labels: spec.xAxisLabels.map((lbl, idx) =>
        spec.targetSimulationFlags?.[idx] ? `${lbl}*` : lbl
      ),
      values: s0.values,
      barColors: s0.values.map((_, idx) => (spec.targetSimulationFlags?.[idx] ? "#64748B" : s0.color)),
      valueLabels: s0.values.map((v) => (v === null ? "-" : String(v))),
    });
  }

  // Page 3: Audit Table
  doc.addPage([pageW, pageH], "landscape");
  drawPdfHeaderFooter(
    3,
    "SLIDE 3  |  DETAILED DATA & AUDIT TABLE",
    `Rincian Data - ${spec.title}`,
    `${spec.provenance.period} | Satuan: ${spec.unit}`,
    spec.provenance.datasetStatus
  );
  if (spec.tableColumns.length > 0 && spec.tableRows.length > 0) {
    let ty = 32;
    const colW = 279 / spec.tableColumns.length;
    doc.setFillColor(15, 23, 42);
    doc.rect(9, ty - 5, 279, 7.5, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(255, 255, 255);
    spec.tableColumns.forEach((c, ci) => {
      doc.text(pdfSafeText(c.label).slice(0, 24), 11 + ci * colW, ty);
    });
    ty += 7.5;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.2);
    doc.setTextColor(15, 23, 42);
    spec.tableRows.slice(0, 14).forEach((row, rIdx) => {
      if (rIdx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(9, ty - 4.8, 279, 7.2, "F");
      }
      spec.tableColumns.forEach((c, ci) => {
        const val = row[c.key] !== null && row[c.key] !== undefined ? String(row[c.key]) : "-";
        doc.text(pdfSafeText(val).slice(0, 28), 11 + ci * colW, ty);
      });
      ty += 7.2;
    });
  }

  // Page 4: Governance
  doc.addPage([pageW, pageH], "landscape");
  drawPdfHeaderFooter(
    4,
    "SLIDE 4  |  PROVENANCE & SWP GOVERNANCE",
    "Catatan Metodologi, Provenance & Persetujuan",
    "Human-owned Strategic Workforce Planning decision support",
    "GOVERNANCE SIGN-OFF"
  );
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(9, 28, 279, 118, 2, 2, "FD");
  const lines = [
    `- Periode & Scope: ${spec.provenance.period} | Satuan: ${spec.unit} | Sumber: ${spec.provenance.source}`,
    `- Status Dataset: ${spec.provenance.datasetStatus} | Denominator: ${spec.provenance.denominator}`,
    ...spec.notes.slice(0, 5).map((n) => `- ${n}`),
    "- Human-Owned Governance: Owner = SWP Sr Expert | Final Approver = OE Division Head",
  ];
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  let gy = 38;
  for (const l of lines) {
    const wrapped = doc.splitTextToSize(pdfSafeText(l), 264) as string[];
    doc.text(wrapped, 15, gy);
    gy += wrapped.length * 5.4 + 3.5;
  }
}
