import type {
  AnnualMetricRow,
  ChartDataRow,
  PortfolioScatterPoint,
  ProvenanceMetadata,
  SmallMultiplePanel,
  SwpChartSpec,
  WaterfallStep,
} from "./types";
import {
  formatHeadcount,
  formatPercentChange,
  formatProductivityMiliar,
  formatRevenueIdr,
  roundTo,
} from "./format";

/**
 * Colorblind-Safe (CVD-Safe) SWP Visual Palette (Okabe-Ito / Tableau-inspired, tested for Deuteranopia & Grayscale):
 * - Primary SWP Blue: #1D4ED8 (columns/bars)
 * - Secondary High-Contrast Orange: #EA580C (CVD-safe contrast vs blue)
 * - Slate Navy: #1E3A5F (Opening/Closing waterfall totals)
 * - Waterfall IN: #0284C7 (Sky Blue)
 * - Waterfall OUT: #EA580C (Vermilion Orange — CVD-safe alternative to red/green)
 * - Unexplained Variance: #9333EA (Purple — distinct from IN/OUT)
 */
export const SWP_COLORS = {
  primaryBlue: "#1D4ED8",
  secondaryBlue: "#3B82F6",
  contrastOrange: "#EA580C",
  navyTotal: "#1E3A5F",
  waterfallIn: "#0284C7",
  waterfallOut: "#EA580C",
  waterfallVariance: "#9333EA",
  categoricalCvdSafe: [
    "#1D4ED8", // Royal Blue
    "#EA580C", // Vermilion Orange
    "#0D9488", // Teal
    "#7C3AED", // Violet
    "#CA8A04", // Ochre Gold
    "#0284C7", // Sky Blue
    "#BE185D", // Magenta Rose
    "#475569", // Slate
  ],
};

/**
 * Consistent Industry -> Color + Point Symbol mapping (never relies on hue alone!).
 */
export const INDUSTRY_VISUAL_ENCODING: Record<
  string,
  { color: string; symbol: "circle" | "rect" | "triangle" | "diamond" | "pin" | "roundRect" }
> = {
  Mining: { color: "#1D4ED8", symbol: "rect" },
  "Coal Mining": { color: "#1D4ED8", symbol: "rect" },
  Nickel: { color: "#7C3AED", symbol: "diamond" },
  "Financial Services": { color: "#0D9488", symbol: "circle" },
  Banking: { color: "#0D9488", symbol: "circle" },
  Insurance: { color: "#0284C7", symbol: "roundRect" },
  Petrochemical: { color: "#EA580C", symbol: "triangle" },
  "Renewable Energy": { color: "#16A34A", symbol: "pin" },
  Trading: { color: "#CA8A04", symbol: "diamond" },
  Education: { color: "#BE185D", symbol: "circle" },
};

function makeChartId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function median(nums: number[]): number {
  if (nums.length === 0) return 0;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function buildSingleBuTrendChart(params: {
  buDisplayName: string;
  metric: "headcount" | "revenue" | "productivity" | "revenue_vs_hc";
  rows: AnnualMetricRow[];
  chartType?: "column" | "line" | "combo";
  provenance: ProvenanceMetadata;
}): SwpChartSpec {
  const { buDisplayName, metric, rows, provenance } = params;
  const sorted = [...rows].sort((a, b) => a.fiscalYear - b.fiscalYear);
  const years = sorted.map((r) => String(r.fiscalYear));
  const targetFlags = sorted.map((r) => Boolean(r.isTargetSimulation));
  const yearRange =
    sorted.length > 1
      ? `${sorted[0].fiscalYear}–${sorted[sorted.length - 1].fiscalYear}`
      : sorted[0]
        ? `FY${sorted[0].fiscalYear}`
        : "";

  const first = sorted[0];
  const last = sorted[sorted.length - 1];

  if (metric === "revenue_vs_hc") {
    const revValues = sorted.map((r) => roundTo(r.revenueTriliun, 2));
    const hcValues = sorted.map((r) => r.headcount);
    const revPct = formatPercentChange(first?.revenueIdr ?? null, last?.revenueIdr ?? null);
    const hcPct = formatPercentChange(first?.headcount ?? null, last?.headcount ?? null);

    const takeaway =
      first && last
        ? `Periode ${yearRange}: Revenue ${buDisplayName} berubah ${revPct ?? "0%"} sementara Headcount berubah ${hcPct ?? "0%"} (FY${last.fiscalYear}: ${formatRevenueIdr(last.revenueIdr)} / ${formatHeadcount(last.headcount)}).`
        : undefined;

    const tableRows: ChartDataRow[] = sorted.map((r) => ({
      label: String(r.fiscalYear),
      revenueTriliun: roundTo(r.revenueTriliun, 2),
      headcount: r.headcount,
      productivityMiliar: roundTo(r.revenuePerHcMiliar, 2),
      status: r.isTargetSimulation ? "Dummy (Target Sim)" : r.dataStatus,
    }));

    return {
      id: makeChartId("combo"),
      kind: "combo",
      title: `Tren Revenue vs Headcount — ${buDisplayName} (${yearRange})`,
      takeaway,
      subtitle: `${buDisplayName} • Default tampilan Small Multiples / Index = 100 untuk menghindari ilusi dual-axis`,
      xAxisLabels: years,
      targetSimulationFlags: targetFlags,
      yAxisLabel: "Revenue (Rp triliun)",
      secondaryYAxisLabel: "Headcount (HC)",
      unit: "Rp triliun & HC",
      series: [
        {
          key: "revenueTriliun",
          name: "Revenue (Rp triliun)",
          type: "bar",
          unit: "Rp triliun",
          color: SWP_COLORS.primaryBlue,
          yAxisIndex: 0,
          values: revValues,
        },
        {
          key: "headcount",
          name: "Headcount (HC)",
          type: "line",
          unit: "HC",
          color: SWP_COLORS.contrastOrange,
          yAxisIndex: 1,
          values: hcValues,
        },
      ],
      supportsChartTypeToggle: false,
      supportsIndexedMode: true,
      supportsSmallMultiplesMode: true,
      ariaSummary:
        takeaway ?? `Perbandingan tren Revenue dan Headcount ${buDisplayName} periode ${yearRange}.`,
      provenance,
      notes: [
        "Untuk kejujuran persepsi visual, pilih '2 Panel' (small multiples dengan baseline nol) atau 'Index = 100' (laju pertumbuhan relatif). Bar/titik FY2026 berpola arsir menandakan simulasi target.",
        ...provenance.caveats,
      ],
      tableRows,
      tableColumns: [
        { key: "label", label: "Tahun" },
        { key: "revenueTriliun", label: "Revenue (Rp triliun)" },
        { key: "headcount", label: "Headcount (HC)" },
        { key: "productivityMiliar", label: "Revenue/HC (Rp miliar)" },
        { key: "status", label: "Status" },
      ],
    };
  }

  const resolvedKind = params.chartType === "line" ? "line" : "column";

  if (metric === "headcount") {
    const values = sorted.map((r) => r.headcount);
    const diff =
      first?.headcount !== null &&
      first?.headcount !== undefined &&
      last?.headcount !== null &&
      last?.headcount !== undefined
        ? last.headcount - first.headcount
        : null;
    const pct = formatPercentChange(first?.headcount ?? null, last?.headcount ?? null);
    const takeaway =
      first && last && diff !== null
        ? `Headcount ${buDisplayName} berubah ${diff >= 0 ? `+${diff}` : diff} HC (${pct ?? "0%"}) dari FY${first.fiscalYear} (${formatHeadcount(first.headcount)}) ke FY${last.fiscalYear} (${formatHeadcount(last.headcount)}).`
        : undefined;

    const tableRows: ChartDataRow[] = sorted.map((r) => ({
      label: String(r.fiscalYear),
      value: r.headcount,
      formatted: formatHeadcount(r.headcount),
      status: r.isTargetSimulation ? "Dummy (Target Sim)" : r.dataStatus,
    }));

    return {
      id: makeChartId("hc-trend"),
      kind: resolvedKind,
      title: `Tren Headcount — ${buDisplayName} (${yearRange})`,
      takeaway,
      subtitle: `${buDisplayName} • Headcount (HC annual snapshot, baseline nol)`,
      xAxisLabels: years,
      targetSimulationFlags: targetFlags,
      yAxisLabel: "Headcount (HC)",
      unit: "HC",
      series: [
        {
          key: "value",
          name: "Headcount",
          type: resolvedKind === "line" ? "line" : "bar",
          unit: "HC",
          color: SWP_COLORS.primaryBlue,
          values,
        },
      ],
      supportsChartTypeToggle: true,
      ariaSummary: takeaway ?? `Tren Headcount ${buDisplayName} periode ${yearRange}.`,
      provenance,
      notes: provenance.caveats,
      tableRows,
      tableColumns: [
        { key: "label", label: "Tahun" },
        { key: "value", label: "Headcount (HC)" },
        { key: "status", label: "Status" },
      ],
    };
  }

  if (metric === "revenue") {
    const values = sorted.map((r) => roundTo(r.revenueTriliun, 2));
    const pct = formatPercentChange(first?.revenueIdr ?? null, last?.revenueIdr ?? null);
    const takeaway =
      first && last
        ? `Revenue ${buDisplayName} berubah ${pct ?? "0%"} dari FY${first.fiscalYear} (${formatRevenueIdr(first.revenueIdr)}) menjadi ${formatRevenueIdr(last.revenueIdr)} pada FY${last.fiscalYear}.`
        : undefined;

    const tableRows: ChartDataRow[] = sorted.map((r) => ({
      label: String(r.fiscalYear),
      value: roundTo(r.revenueTriliun, 2),
      formatted: formatRevenueIdr(r.revenueIdr),
      status: r.isTargetSimulation ? "Dummy (Target Sim)" : r.dataStatus,
    }));

    return {
      id: makeChartId("rev-trend"),
      kind: resolvedKind,
      title: `Tren Revenue — ${buDisplayName} (${yearRange})`,
      takeaway,
      subtitle: `${buDisplayName} • Revenue (Rp triliun, baseline nol)`,
      xAxisLabels: years,
      targetSimulationFlags: targetFlags,
      yAxisLabel: "Revenue (Rp triliun)",
      unit: "Rp triliun",
      series: [
        {
          key: "value",
          name: "Revenue (Rp triliun)",
          type: resolvedKind === "line" ? "line" : "bar",
          unit: "Rp triliun",
          color: SWP_COLORS.primaryBlue,
          values,
        },
      ],
      supportsChartTypeToggle: true,
      ariaSummary: takeaway ?? `Tren Revenue ${buDisplayName} periode ${yearRange}.`,
      provenance,
      notes: provenance.caveats,
      tableRows,
      tableColumns: [
        { key: "label", label: "Tahun" },
        { key: "value", label: "Revenue (Rp triliun)" },
        { key: "status", label: "Status" },
      ],
    };
  }

  // Productivity (Revenue per HC in Rp miliar)
  const values = sorted.map((r) => roundTo(r.revenuePerHcMiliar, 2));
  const pct = formatPercentChange(
    first?.revenuePerHcMiliar ?? null,
    last?.revenuePerHcMiliar ?? null
  );
  const takeaway =
    first && last
      ? `Revenue/HC ${buDisplayName} berubah ${pct ?? "0%"} dari FY${first.fiscalYear} (${formatProductivityMiliar(first.revenuePerHcMiliar)}) ke FY${last.fiscalYear} (${formatProductivityMiliar(last.revenuePerHcMiliar)}).`
      : undefined;

  const tableRows: ChartDataRow[] = sorted.map((r) => ({
    label: String(r.fiscalYear),
    value: roundTo(r.revenuePerHcMiliar, 2),
    headcount: r.headcount,
    revenueTriliun: roundTo(r.revenueTriliun, 2),
    formatted: formatProductivityMiliar(r.revenuePerHcMiliar),
    status: r.isTargetSimulation ? "Dummy (Target Sim)" : r.dataStatus,
  }));

  return {
    id: makeChartId("prod-trend"),
    kind: resolvedKind,
    title: `Revenue per Headcount — ${buDisplayName} (${yearRange})`,
    takeaway,
    subtitle: `${buDisplayName} • Rp miliar/HC per tahun (baseline nol)`,
    xAxisLabels: years,
    targetSimulationFlags: targetFlags,
    yAxisLabel: "Revenue / HC (Rp miliar)",
    unit: "Rp miliar/HC",
    series: [
      {
        key: "value",
        name: "Revenue per HC",
        type: resolvedKind === "line" ? "line" : "bar",
        unit: "Rp miliar/HC",
        color: SWP_COLORS.primaryBlue,
        values,
      },
    ],
    supportsChartTypeToggle: true,
    ariaSummary: takeaway ?? `Tren Revenue per HC ${buDisplayName} periode ${yearRange}.`,
    provenance,
    notes: provenance.caveats,
    tableRows,
    tableColumns: [
      { key: "label", label: "Tahun" },
      { key: "value", label: "Revenue / HC (Rp miliar)" },
      { key: "revenueTriliun", label: "Revenue (Rp triliun)" },
      { key: "headcount", label: "Headcount (HC)" },
      { key: "status", label: "Status" },
    ],
  };
}

export function buildBuComparisonChart(params: {
  title: string;
  metric: "headcount" | "revenue" | "productivity";
  years: number[];
  rows: AnnualMetricRow[];
  provenance: ProvenanceMetadata;
}): SwpChartSpec {
  const { title, metric, years, rows, provenance } = params;
  const sortedYears = [...years].sort((a, b) => a - b);

  const unit =
    metric === "headcount"
      ? "HC"
      : metric === "revenue"
        ? "Rp triliun"
        : "Rp miliar/HC";

  const yAxisLabel =
    metric === "headcount"
      ? "Headcount (HC)"
      : metric === "revenue"
        ? "Revenue (Rp triliun)"
        : "Revenue / HC (Rp miliar)";

  const buOrder: string[] = [];
  const buMap = new Map<string, Map<number, AnnualMetricRow>>();
  for (const r of rows) {
    if (!buMap.has(r.displayName)) {
      buMap.set(r.displayName, new Map());
      buOrder.push(r.displayName);
    }
    buMap.get(r.displayName)!.set(r.fiscalYear, r);
  }

  const latestYear = sortedYears[sortedYears.length - 1];
  const extractVal = (row: AnnualMetricRow | undefined): number | null => {
    if (!row) return null;
    if (metric === "headcount") return row.headcount;
    if (metric === "revenue") return roundTo(row.revenueTriliun, 2);
    return roundTo(row.revenuePerHcMiliar, 2);
  };

  // Sort BUs descending by latest year value for instant visual ranking
  buOrder.sort((a, b) => {
    const va = extractVal(buMap.get(a)?.get(latestYear)) ?? -Infinity;
    const vb = extractVal(buMap.get(b)?.get(latestYear)) ?? -Infinity;
    return vb - va;
  });

  const topBu = buOrder[0];
  const bottomBu = buOrder[buOrder.length - 1];
  const topVal = extractVal(buMap.get(topBu)?.get(latestYear));
  const bottomVal = extractVal(buMap.get(bottomBu)?.get(latestYear));

  const takeaway =
    topBu && bottomBu && topBu !== bottomBu && topVal !== null && bottomVal !== null
      ? `Pada FY${latestYear}, tertinggi adalah ${topBu} (${topVal} ${unit}) dan terendah adalah ${bottomBu} (${bottomVal} ${unit}).`
      : undefined;

  const isSingleYear = sortedYears.length === 1;
  const useHorizontalBar = isSingleYear && buOrder.length > 5;

  const series = sortedYears.map((yr, idx) => ({
    key: `fy_${yr}`,
    name: yr >= 2026 ? `FY${yr} (Sim Target)` : `FY${yr}`,
    type: "bar" as const,
    unit,
    color:
      sortedYears.length === 1
        ? SWP_COLORS.primaryBlue
        : SWP_COLORS.categoricalCvdSafe[idx % SWP_COLORS.categoricalCvdSafe.length],
    values: buOrder.map((bu) => extractVal(buMap.get(bu)?.get(yr))),
  }));

  const tableRows: ChartDataRow[] = buOrder.map((bu) => {
    const entry: ChartDataRow = {
      label: bu,
      industry: buMap.get(bu)?.values().next().value?.industry ?? "-",
    };
    for (const yr of sortedYears) {
      entry[`fy_${yr}`] = extractVal(buMap.get(bu)?.get(yr));
    }
    return entry;
  });

  return {
    id: makeChartId("bu-compare"),
    kind: useHorizontalBar ? "bar" : "column",
    title,
    takeaway,
    subtitle: `${buOrder.length} Business Units (diurutkan tertinggi→terendah) • ${unit} • ${sortedYears.map((y) => `FY${y}`).join(", ")}`,
    xAxisLabels: buOrder,
    yAxisLabel,
    unit,
    series,
    supportsChartTypeToggle: sortedYears.length === 1 && !useHorizontalBar,
    ariaSummary: takeaway ?? title,
    provenance,
    notes: provenance.caveats,
    tableRows,
    tableColumns: [
      { key: "label", label: "Business Unit" },
      { key: "industry", label: "Industry" },
      ...sortedYears.map((yr) => ({ key: `fy_${yr}`, label: `FY${yr} (${unit})` })),
    ],
  };
}

/**
 * Phase 4 Visual: 10-BU Small Multiples Trend Grid (Shared Axis vs. Own Axis toggle).
 * Solves cluttered 10-line spaghetti overlays while keeping every BU readable in 3 seconds.
 */
export function buildSmallMultiplesChart(params: {
  metric: "headcount" | "revenue" | "productivity";
  rows: AnnualMetricRow[];
  provenance: ProvenanceMetadata;
}): SwpChartSpec {
  const { metric, rows, provenance } = params;
  const unit =
    metric === "headcount"
      ? "HC"
      : metric === "revenue"
        ? "Rp triliun"
        : "Rp miliar/HC";

  const metricLabel =
    metric === "headcount"
      ? "Headcount (HC)"
      : metric === "revenue"
        ? "Revenue (Rp triliun)"
        : "Revenue per HC (Rp miliar/HC)";

  const byBu = new Map<string, AnnualMetricRow[]>();
  for (const r of rows) {
    const list = byBu.get(r.buCode) ?? [];
    list.push(r);
    byBu.set(r.buCode, list);
  }

  const panels: SmallMultiplePanel[] = [];
  const allYearsSet = new Set<number>();

  for (const [, list] of byBu.entries()) {
    const sorted = [...list].sort((a, b) => a.fiscalYear - b.fiscalYear);
    sorted.forEach((r) => allYearsSet.add(r.fiscalYear));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];

    const extract = (r: AnnualMetricRow): number | null => {
      if (metric === "headcount") return r.headcount;
      if (metric === "revenue") return roundTo(r.revenueTriliun, 2);
      return roundTo(r.revenuePerHcMiliar, 2);
    };

    const latestVal = last ? extract(last) : null;
    const latestFormatted =
      metric === "headcount"
        ? formatHeadcount(last?.headcount ?? null)
        : metric === "revenue"
          ? formatRevenueIdr(last?.revenueIdr ?? null)
          : formatProductivityMiliar(last?.revenuePerHcMiliar ?? null);

    const changePct = formatPercentChange(
      first ? extract(first) : null,
      last ? extract(last) : null
    );

    panels.push({
      buCode: last.buCode,
      displayName: last.displayName,
      industry: last.outlookIndustry,
      years: sorted.map((r) => String(r.fiscalYear)),
      values: sorted.map(extract),
      targetSimulationFlags: sorted.map((r) => Boolean(r.isTargetSimulation)),
      latestValue: latestVal,
      latestFormatted,
      changePct,
    });
  }

  // Sort panels descending by latest value so top contributors appear first
  panels.sort((a, b) => (b.latestValue ?? -Infinity) - (a.latestValue ?? -Infinity));

  const sortedYears = Array.from(allYearsSet).sort((a, b) => a - b);
  const yearRange =
    sortedYears.length > 1
      ? `${sortedYears[0]}–${sortedYears[sortedYears.length - 1]}`
      : `FY${sortedYears[0] ?? 2026}`;

  const topGrowth = [...panels]
    .filter((p) => p.changePct !== null)
    .sort((a, b) => {
      const parsePct = (s: string | null) =>
        s ? Number(s.replace(/[%+]/g, "").replace(",", ".")) : -Infinity;
      return parsePct(b.changePct) - parsePct(a.changePct);
    })[0];

  const takeaway = topGrowth
    ? `Grid Small Multiples ${panels.length} BU (${yearRange}): pertumbuhan ${metricLabel} terkuat tercatat pada ${topGrowth.displayName} (${topGrowth.changePct}, FY${sortedYears[sortedYears.length - 1]}: ${topGrowth.latestFormatted}).`
    : `Perbandingan tren historis ${metricLabel} seluruh ${panels.length} Business Unit (${yearRange}).`;

  const tableRows: ChartDataRow[] = panels.map((p) => {
    const row: ChartDataRow = {
      label: p.displayName,
      industry: p.industry,
      changePct: p.changePct ?? "-",
    };
    p.years.forEach((yr, i) => {
      row[`fy_${yr}`] = p.values[i];
    });
    return row;
  });

  return {
    id: makeChartId("small-multiples"),
    kind: "small_multiples",
    title: `Small Multiples ${metricLabel} — ${panels.length} Business Units (${yearRange})`,
    takeaway,
    subtitle: `Skala Y seragam (default) untuk kejujuran besaran lintas BU; aktifkan 'Skala Mandiri' untuk melihat bentuk tren BU kecil`,
    xAxisLabels: sortedYears.map(String),
    yAxisLabel: metricLabel,
    unit,
    series: [],
    smallMultiples: panels,
    supportsSharedAxisToggle: true,
    ariaSummary: takeaway,
    provenance,
    notes: [
      "Small multiples menghindari grafik 10-garis yang menumpuk. Garis putus-putus pada 2025→2026 menandai FY2026 simulasi target.",
      ...provenance.caveats,
    ],
    tableRows,
    tableColumns: [
      { key: "label", label: "Business Unit" },
      { key: "industry", label: "Industri" },
      ...sortedYears.map((yr) => ({ key: `fy_${yr}`, label: `FY${yr}` })),
      { key: "changePct", label: `Δ ${yearRange}` },
    ],
  };
}

/**
 * Phase 4 Visual: 10-BU Portfolio Positioning Scatter (Headcount vs. Revenue per HC).
 * Visually demonstrates industry clustering (why Rule 3 forbids cross-industry MPP justification!).
 */
export function buildPortfolioScatterChart(params: {
  fiscalYear: number;
  rows: AnnualMetricRow[];
  provenance: ProvenanceMetadata;
}): SwpChartSpec {
  const { fiscalYear, rows, provenance } = params;
  const points: PortfolioScatterPoint[] = rows
    .filter(
      (r) =>
        r.headcount !== null &&
        r.revenueTriliun !== null &&
        r.revenuePerHcMiliar !== null
    )
    .map((r) => ({
      buCode: r.buCode,
      displayName: r.displayName,
      industry: r.industry,
      outlookIndustry: r.outlookIndustry,
      headcount: r.headcount!,
      revenueTriliun: roundTo(r.revenueTriliun!, 2)!,
      productivityMiliar: roundTo(r.revenuePerHcMiliar!, 2)!,
      fiscalYear: r.fiscalYear,
      isTargetSimulation: r.isTargetSimulation,
    }));

  const medHc = Math.round(median(points.map((p) => p.headcount)));
  const medProd = roundTo(median(points.map((p) => p.productivityMiliar)), 2) ?? 0;

  const highestProd = [...points].sort((a, b) => b.productivityMiliar - a.productivityMiliar)[0];
  const largestHc = [...points].sort((a, b) => b.headcount - a.headcount)[0];

  const takeaway =
    highestProd && largestHc
      ? `Klasterisasi industri FY${fiscalYear}: ${highestProd.displayName} (${highestProd.outlookIndustry}) mencatat Rev/HC tertinggi (${formatProductivityMiliar(highestProd.productivityMiliar)}, ${highestProd.headcount} HC), sementara ${largestHc.displayName} (${largestHc.outlookIndustry}) memiliki skala HC terbesar (${formatHeadcount(largestHc.headcount)}, ${formatProductivityMiliar(largestHc.productivityMiliar)}).`
      : undefined;

  const tableRows: ChartDataRow[] = [...points]
    .sort((a, b) => b.productivityMiliar - a.productivityMiliar)
    .map((p) => ({
      label: p.displayName,
      industry: p.outlookIndustry,
      headcount: p.headcount,
      revenueTriliun: p.revenueTriliun,
      productivityMiliar: p.productivityMiliar,
    }));

  return {
    id: makeChartId("portfolio-scatter"),
    kind: "portfolio_scatter",
    title: `Peta Posisi Portofolio: Headcount vs Revenue/HC — FY${fiscalYear}`,
    takeaway,
    subtitle: `Posisi X = Skala Headcount (HC) • Posisi Y = Revenue/HC (Rp miliar/HC) • Warna & bentuk simbol = Industri`,
    xAxisLabels: points.map((p) => p.displayName),
    yAxisLabel: "Revenue / HC (Rp miliar)",
    unit: "Rp miliar/HC & HC",
    series: [],
    scatterPoints: points,
    scatterMedians: { headcount: medHc, productivityMiliar: medProd },
    ariaSummary:
      takeaway ?? `Peta posisi Headcount versus Revenue per HC seluruh BU tahun ${fiscalYear}.`,
    provenance,
    notes: [
      `Garis putus-putus menandai median portofolio (HC = ${medHc.toLocaleString("id-ID")}, Rev/HC = Rp${medProd.toLocaleString("id-ID")} miliar). Peta ini secara visual menegaskan Rule 3: sektor padat modal (Nickel/Mining/Trading) dan sektor padat interaksi (Banking/Education) berada di klaster struktural berbeda.`,
      ...provenance.caveats,
    ],
    tableRows,
    tableColumns: [
      { key: "label", label: "Business Unit" },
      { key: "industry", label: "Industri" },
      { key: "headcount", label: "Headcount (HC)" },
      { key: "revenueTriliun", label: "Revenue (Rp triliun)" },
      { key: "productivityMiliar", label: "Revenue / HC (Rp miliar)" },
    ],
  };
}

export function buildWaterfallChartSpec(params: {
  buDisplayName: string;
  startYear: number;
  endYear: number;
  steps: WaterfallStep[];
  unexplainedDifference: number;
  provenance: ProvenanceMetadata;
}): SwpChartSpec {
  const { buDisplayName, startYear, endYear, steps, unexplainedDifference, provenance } = params;
  const opening = steps[0]?.value ?? 0;
  const closing = steps[steps.length - 1]?.value ?? 0;
  const net = closing - opening;

  const takeaway =
    unexplainedDifference === 0
      ? `Bridge HC ${buDisplayName} (${startYear}–${endYear}): berubah neto ${net >= 0 ? `+${net}` : net} HC (${opening} → ${closing} HC) dengan rekonsiliasi 100% cocok.`
      : `Bridge HC ${buDisplayName} (${startYear}–${endYear}): berubah neto ${net >= 0 ? `+${net}` : net} HC (${opening} → ${closing} HC), dengan selisih tak tercatat sebesar ${unexplainedDifference > 0 ? `+${unexplainedDifference}` : unexplainedDifference} HC.`;

  const notes = [...provenance.caveats];
  if (unexplainedDifference !== 0) {
    notes.unshift(
      `Rekonsiliasi menemukan selisih tak tercatat (Unexplained Variance) sebesar ${unexplainedDifference > 0 ? `+${unexplainedDifference}` : unexplainedDifference} HC antara jumlah movement dan closing snapshot aktual.`
    );
  } else {
    notes.unshift(
      "Auto-reconciliation PASSED: Opening + total IN − total OUT cocok 100% dengan Closing snapshot aktual."
    );
  }

  return {
    id: makeChartId("waterfall"),
    kind: "waterfall",
    title: `HC Waterfall IN–OUT Movement — ${buDisplayName} (${startYear}–${endYear})`,
    takeaway,
    subtitle: `${buDisplayName} • Perubahan kronologis Headcount (HC, palet colorblind-safe: Biru = IN, Oranye = OUT, Ungu = Variance)`,
    xAxisLabels: steps.map((s) => s.label),
    yAxisLabel: "Headcount (HC)",
    unit: "HC",
    series: [],
    waterfallSteps: steps,
    supportsChartTypeToggle: false,
    ariaSummary: takeaway,
    provenance,
    notes,
    tableRows: steps.map((s) => ({
      label: s.label.replace(/\n/g, " "),
      type: s.kind.toUpperCase(),
      value: s.value,
      display: s.displayLabel,
    })),
    tableColumns: [
      { key: "label", label: "Tahap / Periode" },
      { key: "type", label: "Tipe" },
      { key: "display", label: "Nilai / Dampak HC" },
    ],
  };
}
