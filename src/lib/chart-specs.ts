import type {
  AnnualMetricRow,
  BenchmarkMetricKey,
  BusinessOverviewDataPoint,
  BusinessOverviewForecastCalc,
  BusinessOverviewPanelSpec,
  BusinessOverviewSlideSpec,
  ChartDataRow,
  CompetitorBenchmarkSpec,
  CompetitorYearMetrics,
  PortfolioScatterPoint,
  ProvenanceMetadata,
  SmallMultiplePanel,
  SwpChartSpec,
  SwpDeckMode,
  SwpExportFormat,
  WaterfallStep,
} from "./types";
import {
  formatHeadcount,
  formatIntegerId,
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
  metric: "headcount" | "revenue" | "productivity" | "revenue_vs_hc" | "production";
  rows: AnnualMetricRow[];
  chartType?: "column" | "line" | "combo";
  preferredExportFormat?: SwpExportFormat;
  preferredDeckMode?: SwpDeckMode;
  provenance: ProvenanceMetadata;
}): SwpChartSpec {
  const { buDisplayName, metric, rows, provenance, preferredExportFormat, preferredDeckMode } = params;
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
      preferredExportFormat: preferredExportFormat ?? "both",
      preferredDeckMode,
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
      preferredExportFormat: preferredExportFormat ?? "both",
      preferredDeckMode,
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
      preferredExportFormat: preferredExportFormat ?? "both",
      preferredDeckMode,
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

  if (metric === "production") {
    const prodUnit = last?.businessTargetUnit ?? first?.businessTargetUnit ?? "Unit";
    const values = sorted.map((r) => roundTo(r.businessTargetValue, 2));
    const pct = formatPercentChange(first?.businessTargetValue ?? null, last?.businessTargetValue ?? null);
    const fmtProd = (v: number | null) =>
      v === null
        ? "-"
        : `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(v)} ${prodUnit}`;

    const takeaway =
      first && last
        ? `Production / Output ${buDisplayName} berubah ${pct ?? "0%"} dari FY${first.fiscalYear} (${fmtProd(first.businessTargetValue)}) menjadi ${fmtProd(last.businessTargetValue)} pada FY${last.fiscalYear}.`
        : undefined;

    const tableRows: ChartDataRow[] = sorted.map((r) => ({
      label: String(r.fiscalYear),
      value: roundTo(r.businessTargetValue, 2),
      formatted: fmtProd(r.businessTargetValue),
      status: r.isTargetSimulation ? "Dummy (Target Sim)" : r.dataStatus,
    }));

    return {
      id: makeChartId("prod-output-trend"),
      kind: resolvedKind,
      title: `Tren Production — ${buDisplayName} (${yearRange})`,
      takeaway,
      subtitle: `${buDisplayName} • Production / Output (${prodUnit}, baseline nol)`,
      xAxisLabels: years,
      targetSimulationFlags: targetFlags,
      yAxisLabel: `Production (${prodUnit})`,
      unit: prodUnit,
      series: [
        {
          key: "value",
          name: `Production (${prodUnit})`,
          type: resolvedKind === "line" ? "line" : "bar",
          unit: prodUnit,
          color: "#0D9488",
          values,
        },
      ],
      supportsChartTypeToggle: true,
      preferredExportFormat: preferredExportFormat ?? "both",
      preferredDeckMode,
      ariaSummary: takeaway ?? `Tren Production ${buDisplayName} periode ${yearRange}.`,
      provenance,
      notes: provenance.caveats,
      tableRows,
      tableColumns: [
        { key: "label", label: "Tahun" },
        { key: "value", label: `Production (${prodUnit})` },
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
    preferredExportFormat: preferredExportFormat ?? "both",
    preferredDeckMode,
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

const idDec2Fmt = new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const idPctFmt = new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
});

function formatSignedPercent(pct: number): string {
  const rounded = Math.round(pct * 100) / 100;
  const sign = rounded > 0 ? "+" : "";
  return `${sign}${idPctFmt.format(rounded)}%`;
}

function formatOverviewMetricValue(
  key: BusinessOverviewPanelSpec["key"],
  value: number | null,
  unit: string
): string {
  if (value === null || !Number.isFinite(value)) return "-";
  if (key === "headcount") return `${formatIntegerId(value)} HC`;
  if (key === "revenue") return `Rp${idDec2Fmt.format(value)} T`;
  if (key === "productivity") return `Rp${idDec2Fmt.format(value)} M/HC`;
  return `${idDec2Fmt.format(value)} ${unit}`;
}

function formatOverviewMetricDelta(
  key: BusinessOverviewPanelSpec["key"],
  delta: number | null,
  unit: string
): string | null {
  if (delta === null || !Number.isFinite(delta)) return null;
  const sign = delta > 0 ? "+" : delta < 0 ? "-" : "";
  const abs = Math.abs(delta);
  if (key === "headcount") return `${sign}${formatIntegerId(abs)} HC`;
  if (key === "revenue") return `${sign}Rp${idDec2Fmt.format(abs)} T`;
  if (key === "productivity") return `${sign}Rp${idDec2Fmt.format(abs)} M/HC`;
  return `${sign}${idDec2Fmt.format(abs)} ${unit}`;
}

function formatFactorExpr(pct: number): string {
  const absPct = Math.abs(Math.round(pct * 100) / 100);
  const absStr = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 2 }).format(absPct);
  return pct >= 0 ? `(1 + ${absStr}%)` : `(1 - ${absStr}%)`;
}

export interface BusinessOverviewYearAggregate {
  fiscalYear: number;
  isTargetSimulation: boolean;
  productionValue: number | null;
  revenueTriliun: number | null;
  headcount: number | null;
  productivityMiliar: number | null;
}

/**
 * Builds a 1-Slide 4-Chart Executive Business Overview spec (Production, Revenue, Headcount, Productivity)
 * covering historical 3-year demography + optional 2027F scenario forecast with explicit % up/down calculations.
 */
export function buildBusinessOverviewSlideSpec(params: {
  slideTitle: string;
  scopeLabel: string;
  industryLabel: string;
  includedBusinessUnits: BusinessOverviewSlideSpec["includedBusinessUnits"];
  yearlyAggregates: BusinessOverviewYearAggregate[];
  productionUnit: string;
  productionUnitUnavailableNote?: string;
  forecastYear?: number;
  forecastAdjustments?: {
    productionPct?: number;
    revenuePct?: number;
    headcountPct?: number;
    productivityPct?: number;
  };
  preferredExportFormat?: SwpExportFormat;
  preferredDeckMode?: SwpDeckMode;
  provenance: ProvenanceMetadata;
}): SwpChartSpec {
  const {
    slideTitle,
    scopeLabel,
    industryLabel,
    includedBusinessUnits,
    yearlyAggregates,
    productionUnit,
    productionUnitUnavailableNote,
    forecastYear,
    forecastAdjustments,
    preferredExportFormat,
    preferredDeckMode,
    provenance,
  } = params;

  const sorted = [...yearlyAggregates].sort((a, b) => a.fiscalYear - b.fiscalYear);
  const historicalYears = sorted.map((y) => y.fiscalYear);
  const lastHist = sorted[sorted.length - 1];
  const hasAnyForecast = Boolean(
    forecastAdjustments &&
      (forecastAdjustments.productionPct !== undefined ||
        forecastAdjustments.revenuePct !== undefined ||
        forecastAdjustments.headcountPct !== undefined ||
        forecastAdjustments.productivityPct !== undefined)
  );
  const resolvedForecastYear =
    hasAnyForecast ? (forecastYear ?? (lastHist ? lastHist.fiscalYear + 1 : 2027)) : undefined;

  const buildPanel = (opts: {
    key: BusinessOverviewPanelSpec["key"];
    title: string;
    shortTitle: string;
    unit: string;
    color: string;
    extract: (row: BusinessOverviewYearAggregate) => number | null;
    explicitPct?: number;
    derivedForecastValue?: number | null;
    unitUnavailableNote?: string;
  }): BusinessOverviewPanelSpec => {
    const points: BusinessOverviewDataPoint[] = [];

    for (let i = 0; i < sorted.length; i++) {
      const row = sorted[i];
      const rawVal = opts.extract(row);
      const val =
        rawVal === null
          ? null
          : opts.key === "headcount"
            ? Math.round(rawVal)
            : roundTo(rawVal, 2);

      let yoyDelta: number | null = null;
      let yoyPct: number | null = null;
      if (i > 0 && val !== null) {
        const prevVal = points[i - 1]?.value ?? null;
        if (prevVal !== null && prevVal !== 0) {
          yoyDelta =
            opts.key === "headcount" ? Math.round(val - prevVal) : roundTo(val - prevVal, 2);
          yoyPct = roundTo(((val - prevVal) / Math.abs(prevVal)) * 100, 2);
        }
      }

      points.push({
        year: row.isTargetSimulation ? `${row.fiscalYear}*` : String(row.fiscalYear),
        fiscalYear: row.fiscalYear,
        value: val,
        formattedValue: formatOverviewMetricValue(opts.key, val, opts.unit),
        isTargetSimulation: row.isTargetSimulation,
        isForecast: false,
        yoyDelta,
        yoyDeltaFormatted: formatOverviewMetricDelta(opts.key, yoyDelta, opts.unit),
        yoyPct,
        yoyPctFormatted: yoyPct !== null ? formatSignedPercent(yoyPct) : null,
      });
    }

    let forecastCalculation: BusinessOverviewForecastCalc | undefined;
    const basePoint = points[points.length - 1];
    const baseRaw = lastHist ? opts.extract(lastHist) : null;

    if (resolvedForecastYear && basePoint && baseRaw !== null && baseRaw > 0) {
      if (opts.explicitPct !== undefined) {
        const pct = opts.explicitPct;
        const exactForecast = baseRaw * (1 + pct / 100);
        const displayForecast =
          opts.key === "headcount" ? Math.round(exactForecast) : roundTo(exactForecast, 2)!;
        const baseForDisplay =
          opts.key === "headcount" ? Math.round(baseRaw) : roundTo(baseRaw, 2)!;
        const deltaVal =
          opts.key === "headcount"
            ? displayForecast - baseForDisplay
            : roundTo(exactForecast - baseRaw, 2)!;

        const baseFormatted = formatOverviewMetricValue(opts.key, baseForDisplay, opts.unit);
        const forecastFormatted = formatOverviewMetricValue(opts.key, displayForecast, opts.unit);
        const deltaFormatted = formatOverviewMetricDelta(opts.key, deltaVal, opts.unit) ?? "0";
        const changePctFormatted = formatSignedPercent(pct);

        const baseNumLabel =
          opts.key === "headcount"
            ? formatIntegerId(baseForDisplay)
            : opts.key === "revenue"
              ? `Rp${idDec2Fmt.format(baseForDisplay)} T`
              : opts.key === "productivity"
                ? `Rp${idDec2Fmt.format(baseForDisplay)} M`
                : idDec2Fmt.format(baseForDisplay);

        const exactHcSuffix =
          opts.key === "headcount" && Math.abs(exactForecast - displayForecast) >= 0.005
            ? `${idDec2Fmt.format(exactForecast)} ≈ ${forecastFormatted}`
            : forecastFormatted;

        forecastCalculation = {
          baseYear: basePoint.fiscalYear,
          forecastYear: resolvedForecastYear,
          baseValue: baseForDisplay,
          baseFormatted,
          changePct: pct,
          changePctFormatted,
          deltaValue: deltaVal,
          deltaFormatted,
          exactForecastValue: roundTo(exactForecast, 4)!,
          forecastValue: displayForecast,
          forecastFormatted,
          formulaText: `${baseNumLabel} × ${formatFactorExpr(pct)} = ${exactHcSuffix} (${deltaFormatted})`,
          direction: pct > 0 ? "up" : pct < 0 ? "down" : "flat",
          isDerivedFromRevenueAndHc: false,
        };

        points.push({
          year: `${resolvedForecastYear}F`,
          fiscalYear: resolvedForecastYear,
          value: displayForecast,
          formattedValue: forecastFormatted,
          isTargetSimulation: false,
          isForecast: true,
          yoyDelta: deltaVal,
          yoyDeltaFormatted: deltaFormatted,
          yoyPct: pct,
          yoyPctFormatted: changePctFormatted,
        });
      } else if (opts.derivedForecastValue !== undefined && opts.derivedForecastValue !== null) {
        const displayForecast = roundTo(opts.derivedForecastValue, 2)!;
        const baseForDisplay = roundTo(baseRaw, 2)!;
        const deltaVal = roundTo(displayForecast - baseForDisplay, 2)!;
        const impliedPct = roundTo(((opts.derivedForecastValue - baseRaw) / baseRaw) * 100, 2)!;
        const baseFormatted = formatOverviewMetricValue(opts.key, baseForDisplay, opts.unit);
        const forecastFormatted = formatOverviewMetricValue(opts.key, displayForecast, opts.unit);
        const deltaFormatted = formatOverviewMetricDelta(opts.key, deltaVal, opts.unit) ?? "0";
        const changePctFormatted = formatSignedPercent(impliedPct);

        forecastCalculation = {
          baseYear: basePoint.fiscalYear,
          forecastYear: resolvedForecastYear,
          baseValue: baseForDisplay,
          baseFormatted,
          changePct: impliedPct,
          changePctFormatted,
          deltaValue: deltaVal,
          deltaFormatted,
          exactForecastValue: roundTo(opts.derivedForecastValue, 4)!,
          forecastValue: displayForecast,
          forecastFormatted,
          formulaText: `Implied Revenue ${resolvedForecastYear}F ÷ HC ${resolvedForecastYear}F = ${forecastFormatted} (${deltaFormatted} / ${changePctFormatted})`,
          direction: impliedPct > 0 ? "up" : impliedPct < 0 ? "down" : "flat",
          isDerivedFromRevenueAndHc: true,
        };

        points.push({
          year: `${resolvedForecastYear}F`,
          fiscalYear: resolvedForecastYear,
          value: displayForecast,
          formattedValue: forecastFormatted,
          isTargetSimulation: false,
          isForecast: true,
          yoyDelta: deltaVal,
          yoyDeltaFormatted: deltaFormatted,
          yoyPct: impliedPct,
          yoyPctFormatted: changePctFormatted,
        });
      }
    }

    return {
      key: opts.key,
      title: opts.title,
      shortTitle: opts.shortTitle,
      unit: opts.unit,
      color: opts.color,
      points,
      forecastCalculation,
      unitUnavailableNote: opts.unitUnavailableNote,
    };
  };

  const productionPanel = buildPanel({
    key: "production",
    title: "Production",
    shortTitle: "Production",
    unit: productionUnit,
    color: "#0D9488",
    extract: (r) => r.productionValue,
    explicitPct: forecastAdjustments?.productionPct,
    unitUnavailableNote: productionUnitUnavailableNote,
  });

  const revenuePanel = buildPanel({
    key: "revenue",
    title: "Revenue",
    shortTitle: "Revenue",
    unit: "Rp triliun",
    color: SWP_COLORS.primaryBlue,
    extract: (r) => r.revenueTriliun,
    explicitPct: forecastAdjustments?.revenuePct,
  });

  const headcountPanel = buildPanel({
    key: "headcount",
    title: "Headcount",
    shortTitle: "Headcount",
    unit: "HC",
    color: SWP_COLORS.contrastOrange,
    extract: (r) => r.headcount,
    explicitPct: forecastAdjustments?.headcountPct,
  });

  // Compute implied Productivity 2027F if Revenue & HC both have forecasts (or baselines)
  let impliedProductivity2027: number | null = null;
  if (
    resolvedForecastYear &&
    lastHist &&
    lastHist.revenueTriliun !== null &&
    lastHist.headcount !== null &&
    lastHist.headcount > 0 &&
    (forecastAdjustments?.revenuePct !== undefined ||
      forecastAdjustments?.headcountPct !== undefined)
  ) {
    const revForecastTriliun =
      revenuePanel.forecastCalculation?.exactForecastValue ?? lastHist.revenueTriliun;
    const hcForecast =
      headcountPanel.forecastCalculation?.forecastValue ?? lastHist.headcount;
    if (hcForecast > 0) {
      impliedProductivity2027 = (revForecastTriliun * 1_000) / hcForecast;
    }
  }

  const productivityPanel = buildPanel({
    key: "productivity",
    title: "Productivity (Revenue/HC)",
    shortTitle: "Productivity",
    unit: "Rp miliar/HC",
    color: "#7C3AED",
    extract: (r) => r.productivityMiliar,
    explicitPct: forecastAdjustments?.productivityPct,
    derivedForecastValue:
      forecastAdjustments?.productivityPct === undefined ? impliedProductivity2027 : undefined,
  });

  // Check mathematical consistency between explicit Productivity % and implied (Rev % / HC %)
  let consistencyCheckNote: string | undefined;
  if (
    resolvedForecastYear &&
    forecastAdjustments?.productivityPct !== undefined &&
    impliedProductivity2027 !== null &&
    lastHist?.productivityMiliar &&
    lastHist.productivityMiliar > 0
  ) {
    const impliedPct = roundTo(
      ((impliedProductivity2027 - lastHist.productivityMiliar) / lastHist.productivityMiliar) * 100,
      1
    )!;
    if (Math.abs(impliedPct - forecastAdjustments.productivityPct) >= 0.5) {
      const explicitVal = productivityPanel.forecastCalculation?.forecastFormatted ?? "-";
      const impliedVal = formatOverviewMetricValue("productivity", impliedProductivity2027, "Rp miliar/HC");
      consistencyCheckNote = `Catatan Konsistensi Matematis: Chart Productivity menampilkan asumsi target eksplisit user (${formatSignedPercent(forecastAdjustments.productivityPct)} → ${explicitVal}). Sebagai cross-check, jika dihitung langsung dari rasio Revenue ${resolvedForecastYear}F ÷ HC ${resolvedForecastYear}F, Productivity tersirat adalah ${impliedVal} (${formatSignedPercent(impliedPct)}).`;
      productivityPanel.crossCheckNote = `Cross-check Rev÷HC: ${impliedVal} (${formatSignedPercent(impliedPct)})`;
    }
  }

  const panels = [productionPanel, revenuePanel, headcountPanel, productivityPanel];
  const allYearLabels = revenuePanel.points.map((p) => p.year);

  const histRange =
    historicalYears.length > 1
      ? `${historicalYears[0]}–${historicalYears[historicalYears.length - 1]}`
      : `FY${historicalYears[0] ?? 2026}`;

  const periodSubtitle = resolvedForecastYear
    ? `${scopeLabel} • Historis ${histRange} + Forecast ${resolvedForecastYear}F (4 Chart Terpisah dalam 1 Slide)`
    : `${scopeLabel} • Demography 3 Tahun ${histRange} (4 Chart Terpisah dalam 1 Slide)`;

  const forecastSummaryBits = panels
    .filter((p) => p.forecastCalculation)
    .map(
      (p) =>
        `${p.shortTitle} ${p.forecastCalculation!.changePctFormatted} (${p.forecastCalculation!.forecastFormatted})`
    );

  const takeaway =
    forecastSummaryBits.length > 0
      ? `Simulasi ${resolvedForecastYear}F vs ${lastHist?.fiscalYear ?? 2026}* (${scopeLabel}): ${forecastSummaryBits.join(" • ")}.`
      : `Ringkasan 4 metrik utama ${scopeLabel} periode ${histRange} dalam 1 slide eksekutif (Production, Revenue, Headcount, dan Productivity).`;

  const tableColumns = [
    { key: "metric", label: "Metrik" },
    { key: "unit", label: "Satuan" },
    ...allYearLabels.map((yr) => ({ key: `y_${yr.replace(/[^0-9a-zA-Z]/g, "")}`, label: `FY${yr}` })),
    { key: "yoyHistory", label: "Perubahan Historis (YoY)" },
    ...(resolvedForecastYear
      ? [
          { key: "forecastPct", label: `% Forecast ${resolvedForecastYear}F` },
          { key: "forecastDelta", label: `Selisih (${resolvedForecastYear}F vs ${lastHist?.fiscalYear ?? 2026}*)` },
          { key: "formula", label: `Kalkulasi ${resolvedForecastYear}F` },
        ]
      : []),
  ];

  const tableRows: ChartDataRow[] = panels.map((panel) => {
    const row: ChartDataRow = {
      label: panel.title,
      metric: panel.title,
      unit: panel.unit,
    };

    for (const pt of panel.points) {
      row[`y_${pt.year.replace(/[^0-9a-zA-Z]/g, "")}`] = pt.formattedValue;
    }

    const histYoYs = panel.points
      .filter((pt) => !pt.isForecast && pt.yoyPctFormatted !== null)
      .map((pt, idx) => {
        const prevYr = panel.points[idx]?.year ?? "";
        return `${prevYr}→${pt.year}: ${pt.yoyPctFormatted} (${pt.yoyDeltaFormatted ?? "-"})`;
      });
    row.yoyHistory = histYoYs.length > 0 ? histYoYs.join(" | ") : "-";

    if (resolvedForecastYear) {
      row.forecastPct = panel.forecastCalculation?.changePctFormatted ?? "-";
      row.forecastDelta = panel.forecastCalculation?.deltaFormatted ?? "-";
      row.formula = panel.forecastCalculation?.formulaText ?? "-";
    }

    return row;
  });

  const notes: string[] = [
    "Rule 4 Clarity: Chart Production menampilkan output operasional mentah (business_target_value), sedangkan KPI produktivitas resmi SWP tetap menggunakan Revenue per Headcount (Rp miliar/HC).",
    ...(resolvedForecastYear
      ? [
          `Proyeksi ${resolvedForecastYear}F merupakan simulasi skenario berbasis asumsi persentase yang diminta pengguna (bukan keputusan MPP/PHK otomatis; memerlukan review SWP Sr Expert & persetujuan OE Division Head).`,
        ]
      : []),
    ...(consistencyCheckNote ? [consistencyCheckNote] : []),
    ...provenance.caveats,
  ];

  const businessOverview: BusinessOverviewSlideSpec = {
    slideTitle,
    scopeLabel,
    industryLabel,
    includedBusinessUnits,
    historicalYears,
    forecastYear: resolvedForecastYear,
    panels,
    consistencyCheckNote,
  };

  return {
    id: makeChartId("business-overview"),
    kind: "business_overview_slide",
    title: slideTitle,
    takeaway,
    subtitle: periodSubtitle,
    xAxisLabels: allYearLabels,
    targetSimulationFlags: revenuePanel.points.map((p) => p.isTargetSimulation),
    yAxisLabel: "Multi-Metrik (4 Chart Terpisah)",
    unit: `${productionUnit} | Rp triliun | HC | Rp miliar/HC`,
    series: [],
    businessOverview,
    preferredExportFormat: preferredExportFormat ?? "both",
    preferredDeckMode,
    supportsChartTypeToggle: false,
    ariaSummary: `${slideTitle} — ${takeaway}`,
    provenance,
    notes,
    tableRows,
    tableColumns,
  };
}

/**
 * Pure client/server helper: Builds an export-ready SwpChartSpec from a CompetitorBenchmarkSpec
 * so the user can export any benchmark metric chart directly to PPT (.pptx), PDF (.pdf), or CSV.
 */
export function buildBenchmarkExportChartSpec(
  benchmark: CompetitorBenchmarkSpec,
  metric: BenchmarkMetricKey = "revenue_per_hc",
  mode: "snapshot" | "trend3y" = "snapshot"
): SwpChartSpec {
  const unit =
    metric === "revenue"
      ? "Rp triliun"
      : metric === "production"
        ? benchmark.productionUnit ?? "Unit"
        : metric === "headcount"
          ? "HC"
          : metric === "revenue_per_hc"
            ? "Rp miliar/HC"
            : benchmark.productionPerHcUnit ?? "Output/HC";

  const metricLabel =
    metric === "revenue"
      ? "Revenue (Rp triliun)"
      : metric === "production"
        ? `Production (${unit})`
        : metric === "headcount"
          ? "Total Headcount (HC)"
          : metric === "revenue_per_hc"
            ? "Productivity: Revenue / HC (Rp miliar/HC)"
            : `Productivity: Production / HC (${unit})`;

  const extractVal = (m: CompetitorYearMetrics): number | null => {
    if (metric === "revenue") return m.revenueTriliun;
    if (metric === "production") return m.productionValue;
    if (metric === "headcount") return m.headcount;
    if (metric === "revenue_per_hc") return m.revenuePerHcMiliar;
    return m.productionPerHcValue;
  };

  const trend = mode === "trend3y";
  const labels = trend ? benchmark.comparisonYears.map(String) : benchmark.entities.map((e) =>
    e.isTargetBu ? `${e.name} (Internal)` : `${e.name} (${e.code})`
  );
  const values = benchmark.entities.map((e) => extractVal(e.latest));

  return {
    id: `bench-chart-${benchmark.id}-${metric}${trend ? "-trend" : ""}`,
    kind: trend ? "line" : "column",
    title: `Competitor Benchmark ${metricLabel} — ${benchmark.targetBuName} vs Peers (FY${trend ? benchmark.comparisonYears.join("–") : benchmark.latestYear})`,
    takeaway: benchmark.keyInsights[0],
    subtitle: `${benchmark.outlookIndustry} • FY${benchmark.latestYear} • Internal DATA DUMMY vs Verified Public Filings`,
    xAxisLabels: labels,
    yAxisLabel: metricLabel,
    unit,
    series: trend ? benchmark.entities.map((entity, index) => ({
      key: entity.code, name: entity.name, type: "line", unit,
      color: SWP_COLORS.categoricalCvdSafe[index % SWP_COLORS.categoricalCvdSafe.length],
      values: benchmark.comparisonYears.map(year => {
        const row = entity.history.find(point => point.fiscalYear === year);
        return row ? extractVal(row) : null;
      }),
    })) : [
      {
        key: metric,
        name: `FY${benchmark.latestYear}`,
        type: "bar",
        unit,
        color: SWP_COLORS.primaryBlue,
        values,
      },
    ],
    preferredExportFormat: "both",
    provenance: {
      businessUnits: [benchmark.targetBuName],
      industries: [benchmark.outlookIndustry],
      period:
        benchmark.comparisonYears.length > 1
          ? `FY${benchmark.comparisonYears[0]}–FY${benchmark.comparisonYears[benchmark.comparisonYears.length - 1]}`
          : `FY${benchmark.latestYear}`,
      unit,
      source: "PostgreSQL SWP Master (Internal) & IDX Audited Annual Reports (Peers)",
      denominator: "Annual HC Snapshot / Reported Consolidated Employees",
      datasetStatus: "INTERNAL DATA DUMMY vs VERIFIED PUBLIC FILINGS",
      hasTargetSimulation: false,
      caveats: benchmark.governanceNotes,
    },
    notes: benchmark.governanceNotes,
    tableColumns: [
      { key: "entity", label: "Perusahaan" },
      { key: "year", label: "Tahun" },
      { key: "revenue", label: "Revenue (Rp T)" },
      { key: "production", label: `Production (${benchmark.productionUnit ?? "Unit"})` },
      { key: "headcount", label: "Headcount (HC)" },
      { key: "revenuePerHc", label: "Revenue/HC (Rp M)" },
      { key: "productionPerHc", label: `Production/HC (${benchmark.productionPerHcUnit ?? "Unit/HC"})` },
      { key: "source", label: "Sumber" },
    ],
    tableRows: benchmark.entities.map((e) => ({
      label: e.name,
      entity: `${e.name} (${e.ticker})`,
      year: `FY${e.latestYear}`,
      revenue: e.latest.revenueFormatted,
      production: e.latest.productionFormatted,
      headcount: e.latest.headcountFormatted,
      revenuePerHc: e.latest.revenuePerHcFormatted,
      productionPerHc: e.latest.productionPerHcFormatted,
      source: e.latest.sourceName,
    })),
  };
}
