import { asc, eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { swpAnnualMetrics } from "@/db/schema";
import {
  GLOBAL_ECONOMIC_SOURCE_CATALOG,
  getAllGlobalEconomicIndicators,
  type GlobalEconomicIndicatorRow,
} from "./global-economy";
import { resolveBusinessUnit } from "./swp-analytics";
import {
  computeProductivityMiliar,
  formatHeadcount,
  formatProductivityMiliar,
  formatRevenueIdr,
} from "./format";
import type { SuggestedQuestion, SwpChartSpec } from "./types";

export interface SectorMacroElasticityProfile {
  outlookIndustry: string;
  macroWeights: {
    idnGdp: number;
    worldGdp: number;
    chnGdp: number;
    indGdp: number;
    idnCpi: number;
  };
  revenueBeta: number; // Elasticity of BU revenue growth to weighted macro growth
  structuralTrendPct: number; // Annual secular headwind/tailwind (e.g., coal transition vs renewables capex)
  hcRevenueElasticity: number; // Elasticity of indicative HC change to revenue change
  fxSensitivityLabel: string;
  rationale: string;
}

/**
 * Auditable, transparent sector macro-sensitivity profiles calibrated for LANTIP's 8 SWP industries.
 * Every coefficient is exposed to the user and SWP Sr Expert — zero black-box weights.
 */
export const SECTOR_MACRO_PROFILES: Record<string, SectorMacroElasticityProfile> = {
  "Coal Mining": {
    outlookIndustry: "Coal Mining",
    macroWeights: { idnGdp: 0.05, worldGdp: 0.2, chnGdp: 0.4, indGdp: 0.35, idnCpi: 0.0 },
    revenueBeta: 0.95,
    structuralTrendPct: -1.8,
    hcRevenueElasticity: 0.16,
    fxSensitivityLabel: "Tinggi (pendapatan USD-linked; depresiasi IDR moderat membantu margin IDR)",
    rationale:
      "Permintaan batu bara termal Asia didorong GDP Tiongkok & India, namun ditekan normalisasi harga & transisi energi jangka menengah (IEA Coal 2025). Headcount tambang bersifat semi-tetap (elastisitas rendah).",
  },
  Nickel: {
    outlookIndustry: "Nickel",
    macroWeights: { idnGdp: 0.2, worldGdp: 0.35, chnGdp: 0.4, indGdp: 0.05, idnCpi: 0.0 },
    revenueBeta: 1.15,
    structuralTrendPct: 1.6,
    hcRevenueElasticity: 0.26,
    fxSensitivityLabel: "Tinggi (komoditas ekspor & smelter USD-linked)",
    rationale:
      "Permintaan baterai EV & stainless steel terkait erat dengan GDP Tiongkok & global serta hilirisasi Indonesia (IEA Critical Minerals 2025), dengan volatilitas siklus pasokan tinggi.",
  },
  Banking: {
    outlookIndustry: "Banking",
    macroWeights: { idnGdp: 0.7, worldGdp: 0.05, chnGdp: 0.0, indGdp: 0.0, idnCpi: 0.25 },
    revenueBeta: 1.1,
    structuralTrendPct: 0.5,
    hcRevenueElasticity: 0.18,
    fxSensitivityLabel: "Sedang (lebih sensitif pada suku bunga kredit & inflasi domestik)",
    rationale:
      "Pertumbuhan kredit & fee-based income mengikuti GDP & inflasi Indonesia (IMF WEO & World Bank Lending Rate), sementara digitalisasi menahan laju pertumbuhan HC cabang.",
  },
  Insurance: {
    outlookIndustry: "Insurance",
    macroWeights: { idnGdp: 0.65, worldGdp: 0.05, chnGdp: 0.0, indGdp: 0.0, idnCpi: 0.3 },
    revenueBeta: 1.05,
    structuralTrendPct: 0.4,
    hcRevenueElasticity: 0.22,
    fxSensitivityLabel: "Rendah–Sedang (sensitif pada inflasi klaim & imbal hasil obligasi domestik)",
    rationale:
      "Pertumbuhan premi & kapasitas underwriting mengikuti ekspansi GDP domestik & inflasi, dengan kebutuhan kapabilitas aktuaria dan manajemen risiko.",
  },
  Petrochemical: {
    outlookIndustry: "Petrochemical",
    macroWeights: { idnGdp: 0.45, worldGdp: 0.25, chnGdp: 0.3, indGdp: 0.0, idnCpi: 0.0 },
    revenueBeta: 1.0,
    structuralTrendPct: -0.6,
    hcRevenueElasticity: 0.18,
    fxSensitivityLabel: "Tinggi (feedstock & produk petrokimia berbasis USD)",
    rationale:
      "Permintaan industri manufaktur domestik & Tiongkok mendorong volume, namun margin tetap sensitif pada siklus kelebihan kapasitas petrokimia Asia.",
  },
  "Renewable Energy": {
    outlookIndustry: "Renewable Energy",
    macroWeights: { idnGdp: 0.55, worldGdp: 0.35, chnGdp: 0.1, indGdp: 0.0, idnCpi: 0.0 },
    revenueBeta: 1.1,
    structuralTrendPct: 2.2,
    hcRevenueElasticity: 0.3,
    fxSensitivityLabel: "Sedang (capex panel/turbin impor vs PPA jangka panjang)",
    rationale:
      "Ekspansi EBT & target dekarbonisasi menciptakan tailwind struktural pertumbuhan pendapatan (IEA Renewables 2025) dengan kebutuhan engineer proyek & O&M.",
  },
  Trading: {
    outlookIndustry: "Trading",
    macroWeights: { idnGdp: 0.4, worldGdp: 0.35, chnGdp: 0.25, indGdp: 0.0, idnCpi: 0.0 },
    revenueBeta: 1.05,
    structuralTrendPct: 0.2,
    hcRevenueElasticity: 0.16,
    fxSensitivityLabel: "Tinggi (arus perdagangan komoditas & energi lintas batas)",
    rationale:
      "Volume perdagangan energi/komoditas merespons aktivitas ekonomi Indonesia, Tiongkok, dan global dengan struktur organisasi komersial yang relatif ramping.",
  },
  Education: {
    outlookIndustry: "Education",
    macroWeights: { idnGdp: 0.65, worldGdp: 0.0, chnGdp: 0.0, indGdp: 0.0, idnCpi: 0.35 },
    revenueBeta: 0.85,
    structuralTrendPct: 0.3,
    hcRevenueElasticity: 0.32,
    fxSensitivityLabel: "Rendah (berbasis domestik IDR; sensitif daya beli & inflasi pendidikan)",
    rationale:
      "Penerimaan mahasiswa & biaya pendidikan mengikuti daya beli domestik (GDP & CPI Indonesia) serta kebutuhan menjaga rasio dosen–mahasiswa (OECD EAG 2026).",
  },
};

export interface YearlyForecastPoint {
  fiscalYear: number;
  macroCompositeGrowthPct: number;
  imfDrivers: {
    idnGdpPct: number;
    worldGdpPct: number;
    chnGdpPct: number;
    indGdpPct: number;
    idnCpiPct: number;
  };
  revenueTriliun: {
    base: number;
    upside: number;
    downside: number;
  };
  indicativeHeadcount: {
    base: number;
    upside: number;
    downside: number;
  };
  productivityMiliar: {
    base: number;
    upside: number;
    downside: number;
  };
}

export interface SwpMacroForecastResult {
  found: boolean;
  error?: string;
  businessUnit?: {
    buCode: string;
    displayName: string;
    industry: string;
    outlookIndustry: string;
  };
  horizon?: string;
  primaryChartMetric?: "productivity" | "revenue" | "headcount";
  baseline2026?: {
    fiscalYear: number;
    headcount: number;
    revenueTriliun: number;
    productivityMiliar: number;
    formattedHeadcount: string;
    formattedRevenue: string;
    formattedProductivity: string;
    datasetStatus: string;
  };
  modelMetadata?: {
    modelName: string;
    formulaSummary: string;
    profile: SectorMacroElasticityProfile;
    historicalRevenueCagrPct: number;
    historicalHcCagrPct: number;
    historicalRevenueVolatilityPct: number;
    backtestMapeRevenuePct: number | null;
    backtestYears: number[];
    confidenceLabel: string;
    worldBankStructuralContext: {
      latestUsdIdr: { year: number; value: number } | null;
      latestLendingRate: { year: number; value: number } | null;
    };
  };
  projections?: YearlyForecastPoint[];
  chart?: SwpChartSpec;
  sources?: Array<{
    provider: string;
    name: string;
    indicators: string[];
    apiEndpoint: string;
    portalUrl: string;
  }>;
  governanceNotice?: string;
  suggestedQuestions?: SuggestedQuestion[];
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function roundTo(val: number, decimals = 2): number {
  const factor = Math.pow(10, decimals);
  return Math.round(val * factor) / factor;
}

function calcCagr(startVal: number, endVal: number, periods: number): number {
  if (startVal <= 0 || endVal <= 0 || periods <= 0) return 0;
  return (Math.pow(endVal / startVal, 1 / periods) - 1) * 100;
}

function lookupIndicator(
  rows: GlobalEconomicIndicatorRow[],
  provider: "IMF_WEO" | "WORLD_BANK",
  code: string,
  country: string,
  year: number,
  fallback: number
): number {
  const exact = rows.find(
    (r) =>
      r.provider === provider &&
      r.indicatorCode === code &&
      r.countryCode === country &&
      r.fiscalYear === year
  );
  if (exact) return exact.value;

  // Fallback to closest available year in the same series
  const sameSeries = rows
    .filter((r) => r.provider === provider && r.indicatorCode === code && r.countryCode === country)
    .sort((a, b) => Math.abs(a.fiscalYear - year) - Math.abs(b.fiscalYear - year));
  return sameSeries[0]?.value ?? fallback;
}

/**
 * Deterministic Macro-Conditioned SWP Scenario Forecast Engine (FY2027–FY2029).
 * Combines PostgreSQL internal BU time series with live-synced IMF WEO forecasts & World Bank WDI benchmarks.
 * Zero LLM arithmetic guessing; strictly advisory (never auto-approves MPP/layoff targets).
 */
export async function generateSwpMacroForecast(
  db: AppDatabase,
  params: {
    buQuery: string;
    metric?: "productivity" | "revenue" | "headcount";
    horizonYears?: number;
  }
): Promise<SwpMacroForecastResult> {
  const resolved = await resolveBusinessUnit(db, params.buQuery);
  if (!resolved.match) {
    return {
      found: false,
      error: `Business Unit "${params.buQuery}" tidak ditemukan. Pilih salah satu dari 10 Business Unit LANTIP.`,
    };
  }

  const bu = resolved.match;
  const metric = params.metric ?? "productivity";
  const horizonYears = clamp(Math.round(params.horizonYears ?? 3), 1, 4);

  const [buMetricsRaw, econRows] = await Promise.all([
    db
      .select()
      .from(swpAnnualMetrics)
      .where(eq(swpAnnualMetrics.businessUnitId, bu.id))
      .orderBy(asc(swpAnnualMetrics.fiscalYear)),
    getAllGlobalEconomicIndicators(db),
  ]);

  const validMetrics = buMetricsRaw
    .filter((m) => m.headcount !== null && m.headcount > 0 && m.revenueIdr !== null)
    .map((m) => {
      const revIdr = Number(m.revenueIdr);
      const hc = Number(m.headcount);
      return {
        fiscalYear: m.fiscalYear,
        headcount: hc,
        revenueIdr: revIdr,
        revenueTriliun: revIdr / 1e12,
        productivityMiliar: computeProductivityMiliar(revIdr, hc) ?? 0,
        isTargetSimulation: m.isTargetSimulation,
        dataStatus: m.dataStatus,
      };
    });

  if (validMetrics.length < 2) {
    return {
      found: false,
      error: `Data historis Business Unit ${bu.displayName} belum mencukupi untuk proyeksi makro (minimal 2 tahun).`,
    };
  }

  const anchor = validMetrics[validMetrics.length - 1];
  const first = validMetrics[0];
  const profile =
    SECTOR_MACRO_PROFILES[bu.outlookIndustry] ?? SECTOR_MACRO_PROFILES["Trading"];

  // Compute historical revenue & HC CAGR and revenue return volatility
  const spanYears = Math.max(1, anchor.fiscalYear - first.fiscalYear);
  const histRevCagrPct = calcCagr(first.revenueTriliun, anchor.revenueTriliun, spanYears);
  const histHcCagrPct = calcCagr(first.headcount, anchor.headcount, spanYears);

  const yoyRevGrowths: number[] = [];
  for (let i = 1; i < validMetrics.length; i++) {
    const prev = validMetrics[i - 1].revenueTriliun;
    const curr = validMetrics[i].revenueTriliun;
    if (prev > 0 && curr > 0) {
      yoyRevGrowths.push(((curr - prev) / prev) * 100);
    }
  }
  const meanGrowth =
    yoyRevGrowths.length > 0
      ? yoyRevGrowths.reduce((a, b) => a + b, 0) / yoyRevGrowths.length
      : 0;
  const variance =
    yoyRevGrowths.length > 1
      ? yoyRevGrowths.reduce((acc, g) => acc + Math.pow(g - meanGrowth, 2), 0) /
        (yoyRevGrowths.length - 1)
      : 25;
  const rawVolatilityPct = Math.sqrt(variance);
  const boundedVolatilityPct = clamp(rawVolatilityPct, 3.5, 14.0);

  // Structural World Bank benchmarks (FX USD/IDR & Lending Rate)
  const wbFxRows = econRows
    .filter(
      (r) =>
        r.provider === "WORLD_BANK" &&
        r.indicatorCode === "PA.NUS.FCRF" &&
        r.countryCode === "IDN"
    )
    .sort((a, b) => a.fiscalYear - b.fiscalYear);
  const wbLendingRows = econRows
    .filter(
      (r) =>
        r.provider === "WORLD_BANK" &&
        r.indicatorCode === "FR.INR.LEND" &&
        r.countryCode === "IDN"
    )
    .sort((a, b) => a.fiscalYear - b.fiscalYear);

  const latestUsdIdr =
    wbFxRows.length > 0
      ? { year: wbFxRows[wbFxRows.length - 1].fiscalYear, value: roundTo(wbFxRows[wbFxRows.length - 1].value, 2) }
      : null;
  const latestLendingRate =
    wbLendingRows.length > 0
      ? {
          year: wbLendingRows[wbLendingRows.length - 1].fiscalYear,
          value: roundTo(wbLendingRows[wbLendingRows.length - 1].value, 2),
        }
      : null;

  // Helper: macro-conditioned annual revenue growth rate for any year y
  const computeMacroComposite = (year: number) => {
    const idnGdpPct = lookupIndicator(econRows, "IMF_WEO", "NGDP_RPCH", "IDN", year, 5.1);
    const worldGdpPct = lookupIndicator(econRows, "IMF_WEO", "NGDP_RPCH", "WEOWORLD", year, 3.3);
    const chnGdpPct = lookupIndicator(econRows, "IMF_WEO", "NGDP_RPCH", "CHN", year, 4.0);
    const indGdpPct = lookupIndicator(econRows, "IMF_WEO", "NGDP_RPCH", "IND", year, 6.9);
    const idnCpiPct = lookupIndicator(econRows, "IMF_WEO", "PCPIPCH", "IDN", year, 2.6);

    const w = profile.macroWeights;
    const composite =
      w.idnGdp * idnGdpPct +
      w.worldGdp * worldGdpPct +
      w.chnGdp * chnGdpPct +
      w.indGdp * indGdpPct +
      w.idnCpi * idnCpiPct;

    return {
      compositePct: composite,
      drivers: {
        idnGdpPct: roundTo(idnGdpPct, 2),
        worldGdpPct: roundTo(worldGdpPct, 2),
        chnGdpPct: roundTo(chnGdpPct, 2),
        indGdpPct: roundTo(indGdpPct, 2),
        idnCpiPct: roundTo(idnCpiPct, 2),
      },
    };
  };

  // In-sample rolling 1-step backtest on FY2023–FY2025 to report honest model accuracy (MAPE)
  const backtestErrors: number[] = [];
  const backtestYears: number[] = [];
  for (let i = 1; i < validMetrics.length; i++) {
    const prev = validMetrics[i - 1];
    const curr = validMetrics[i];
    if (curr.fiscalYear < 2023 || curr.fiscalYear > 2025) continue;
    const { compositePct } = computeMacroComposite(curr.fiscalYear);
    const predGrowthPct = clamp(
      0.3 * clamp(histRevCagrPct, -8, 12) +
        0.7 * (profile.revenueBeta * compositePct + profile.structuralTrendPct),
      -12,
      20
    );
    const predRev = prev.revenueTriliun * (1 + predGrowthPct / 100);
    if (curr.revenueTriliun > 0) {
      const ape = (Math.abs(curr.revenueTriliun - predRev) / curr.revenueTriliun) * 100;
      backtestErrors.push(ape);
      backtestYears.push(curr.fiscalYear);
    }
  }
  const backtestMapeRevenuePct =
    backtestErrors.length > 0
      ? roundTo(backtestErrors.reduce((a, b) => a + b, 0) / backtestErrors.length, 2)
      : null;

  const confidenceLabel =
    backtestMapeRevenuePct !== null && backtestMapeRevenuePct <= 10
      ? `Moderat–Tinggi (Backtest Revenue MAPE ${backtestMapeRevenuePct.toLocaleString("id-ID")}% pada FY${backtestYears[0]}–${backtestYears[backtestYears.length - 1]})`
      : backtestMapeRevenuePct !== null && backtestMapeRevenuePct <= 20
        ? `Moderat (Backtest Revenue MAPE ${backtestMapeRevenuePct.toLocaleString("id-ID")}%; rentan siklus komoditas/pasar)`
        : `Rendah–Moderat / Volatilitas Siklus Tinggi${backtestMapeRevenuePct !== null ? ` (Backtest MAPE ${backtestMapeRevenuePct.toLocaleString("id-ID")}%)` : ""} — gunakan sebagai rentang diskusi skenario`;

  // Generate FY2027..FY(2026+horizonYears) Base / Upside / Downside projections
  const projections: YearlyForecastPoint[] = [];
  let revBase = anchor.revenueTriliun;
  let revUp = anchor.revenueTriliun;
  let revDown = anchor.revenueTriliun;
  let hcBase = anchor.headcount;
  let hcUp = anchor.headcount;
  let hcDown = anchor.headcount;

  const dampenedRevTrend = clamp(histRevCagrPct, -8, 12);
  const dampenedHcTrend = clamp(histHcCagrPct, -4, 6);

  for (let step = 1; step <= horizonYears; step++) {
    const yr = anchor.fiscalYear + step;
    const { compositePct, drivers } = computeMacroComposite(yr);

    const baseRevGrowthPct = clamp(
      0.3 * dampenedRevTrend +
        0.7 * (profile.revenueBeta * compositePct + profile.structuralTrendPct),
      -12,
      20
    );

    const stepVol = boundedVolatilityPct * (0.38 / Math.sqrt(step));
    const upsideRevGrowthPct = clamp(baseRevGrowthPct + 1.0 * profile.revenueBeta + stepVol, -8, 26);
    const downsideRevGrowthPct = clamp(
      baseRevGrowthPct - 1.2 * profile.revenueBeta - stepVol * 1.1,
      -18,
      14
    );

    revBase = revBase * (1 + baseRevGrowthPct / 100);
    revUp = revUp * (1 + upsideRevGrowthPct / 100);
    revDown = Math.max(0.01, revDown * (1 + downsideRevGrowthPct / 100));

    // Indicative HC trajectory (conservative elasticity — fixed site/organizational stickiness)
    const baseHcGrowthPct = clamp(
      0.35 * dampenedHcTrend + profile.hcRevenueElasticity * baseRevGrowthPct,
      -4,
      6
    );
    const upHcGrowthPct = clamp(
      baseHcGrowthPct + Math.max(0.4, profile.hcRevenueElasticity * 2.5),
      -3,
      8
    );
    const downHcGrowthPct = clamp(
      baseHcGrowthPct - Math.max(0.5, profile.hcRevenueElasticity * 3.0),
      -6,
      4
    );

    hcBase = Math.max(1, Math.round(hcBase * (1 + baseHcGrowthPct / 100)));
    hcUp = Math.max(hcBase, Math.round(hcUp * (1 + upHcGrowthPct / 100)));
    hcDown = Math.max(1, Math.min(hcBase, Math.round(hcDown * (1 + downHcGrowthPct / 100))));

    // Productivity = Revenue (IDR) / HC / 1e9 = (Revenue_Triliun * 1000) / HC
    const prodBase = roundTo((revBase * 1000) / hcBase, 2);
    // Upside productivity pairs upside revenue with base/upside capacity (ensuring Upside >= Base >= Downside)
    const prodUp = roundTo(Math.max(prodBase, (revUp * 1000) / hcUp), 2);
    const prodDown = roundTo(Math.min(prodBase, (revDown * 1000) / hcDown), 2);

    const revDecimals = anchor.revenueTriliun < 1 ? 3 : 2;
    projections.push({
      fiscalYear: yr,
      macroCompositeGrowthPct: roundTo(compositePct, 2),
      imfDrivers: drivers,
      revenueTriliun: {
        base: roundTo(revBase, revDecimals),
        upside: roundTo(revUp, revDecimals),
        downside: roundTo(revDown, revDecimals),
      },
      indicativeHeadcount: {
        base: hcBase,
        upside: hcUp,
        downside: hcDown,
      },
      productivityMiliar: {
        base: prodBase,
        upside: prodUp,
        downside: prodDown,
      },
    });
  }

  // Build interactive ECharts Forecast Fan Chart spec
  const histLabels = validMetrics.map((m) => String(m.fiscalYear));
  const forecastLabels = projections.map((p) => `${p.fiscalYear}F`);
  const allLabels = [...histLabels, ...forecastLabels];
  const splitIndex = validMetrics.length - 1;

  const revDecimals = anchor.revenueTriliun < 1 ? 3 : 2;
  const extractHist = (m: (typeof validMetrics)[number]) =>
    metric === "revenue"
      ? roundTo(m.revenueTriliun, revDecimals)
      : metric === "headcount"
        ? m.headcount
        : roundTo(m.productivityMiliar, 2);

  const extractProj = (p: YearlyForecastPoint, scenario: "base" | "upside" | "downside") =>
    metric === "revenue"
      ? p.revenueTriliun[scenario]
      : metric === "headcount"
        ? p.indicativeHeadcount[scenario]
        : p.productivityMiliar[scenario];

  const anchorVal = extractHist(anchor);
  const historicalValues: Array<number | null> = [
    ...validMetrics.map(extractHist),
    ...projections.map(() => null),
  ];
  const baseValues: Array<number | null> = [
    ...validMetrics.slice(0, -1).map(() => null),
    anchorVal,
    ...projections.map((p) => extractProj(p, "base")),
  ];
  const upsideValues: Array<number | null> = [
    ...validMetrics.slice(0, -1).map(() => null),
    anchorVal,
    ...projections.map((p) => extractProj(p, "upside")),
  ];
  const downsideValues: Array<number | null> = [
    ...validMetrics.slice(0, -1).map(() => null),
    anchorVal,
    ...projections.map((p) => extractProj(p, "downside")),
  ];

  const metricLabel =
    metric === "revenue"
      ? "Revenue (Rp triliun)"
      : metric === "headcount"
        ? "Indicative Headcount (HC)"
        : "Revenue per HC (Rp miliar/HC)";
  const unit =
    metric === "revenue" ? "Rp triliun" : metric === "headcount" ? "HC" : "Rp miliar/HC";
  const lastProj = projections[projections.length - 1];
  const horizonLabel = `FY${projections[0].fiscalYear}–FY${lastProj.fiscalYear}`;

  const takeawayText =
    metric === "revenue"
      ? `Proyeksi makro IMF/World Bank (${horizonLabel}) menempatkan Revenue ${bu.displayName} pada Rp${lastProj.revenueTriliun.base.toLocaleString("id-ID")} triliun (Base) dengan rentang Rp${lastProj.revenueTriliun.downside.toLocaleString("id-ID")}–Rp${lastProj.revenueTriliun.upside.toLocaleString("id-ID")} triliun.`
      : metric === "headcount"
        ? `Rentang indikatif Headcount ${bu.displayName} (${horizonLabel}): ${lastProj.indicativeHeadcount.downside.toLocaleString("id-ID")}–${lastProj.indicativeHeadcount.upside.toLocaleString("id-ID")} HC (Base: ${lastProj.indicativeHeadcount.base.toLocaleString("id-ID")} HC) — bersifat simulasi skenario, bukan keputusan MPP.`
        : `Proyeksi makro IMF/World Bank (${horizonLabel}) memproyeksikan Revenue/HC ${bu.displayName} pada Rp${lastProj.productivityMiliar.base.toLocaleString("id-ID")} miliar/HC (Base) dengan rentang Rp${lastProj.productivityMiliar.downside.toLocaleString("id-ID")}–Rp${lastProj.productivityMiliar.upside.toLocaleString("id-ID")} miliar/HC.`;

  const chart: SwpChartSpec = {
    id: `forecast-fan-${bu.buCode.toLowerCase()}-${metric}-${Date.now()}`,
    kind: "forecast_fan",
    title: `AI Macro Scenario Forecast: ${metricLabel} — ${bu.displayName} (${horizonLabel})`,
    takeaway: takeawayText,
    subtitle: `${bu.displayName} (${bu.outlookIndustry}) • Historis FY${first.fiscalYear}–FY${anchor.fiscalYear}* + Proyeksi Makro IMF WEO & World Bank`,
    xAxisLabels: allLabels,
    targetSimulationFlags: [
      ...validMetrics.map((m) => m.isTargetSimulation),
      ...projections.map(() => true),
    ],
    yAxisLabel: metricLabel,
    unit,
    series: [
      {
        key: "historical",
        name: "Historis (Dummy/Simulasi)",
        type: "line",
        unit,
        color: "#1d4ed8",
        values: historicalValues,
      },
      {
        key: "base",
        name: "Forecast Base (IMF/WB)",
        type: "line",
        unit,
        color: "#4f46e5",
        values: baseValues,
      },
    ],
    forecastFan: {
      years: allLabels,
      historicalValues,
      baseValues,
      upsideValues,
      downsideValues,
      splitIndex,
    },
    ariaSummary: `${takeawayText} Model elastisitas makro sektor ${bu.outlookIndustry} menggunakan proyeksi GDP & inflasi IMF WEO serta indikator struktural World Bank.`,
    provenance: {
      businessUnits: [bu.displayName],
      industries: [bu.outlookIndustry],
      period: `FY${first.fiscalYear}–FY${lastProj.fiscalYear} (${horizonLabel} Forecast)`,
      unit,
      source: "PostgreSQL SWP Master + IMF WEO DataMapper API v1 + World Bank Open Data API v2",
      denominator: "HC annual snapshot",
      datasetStatus: "DATA DUMMY Baseline + Official Macro Forecast",
      hasTargetSimulation: true,
      caveats: [
        "Baseline internal FY2020–FY2026 merupakan DATA DUMMY (FY2026 simulasi target).",
        "Rentang Base/Upside/Downside FY2027–FY2029 adalah skenario kuantitatif berbasis proyeksi IMF WEO & World Bank, BUKAN keputusan MPP otomatis.",
      ],
    },
    notes: [
      "Model deterministik berbasis elastisitas sektor terhadap proyeksi IMF WEO (GDP IDN/World/CHN/IND & CPI) dan konteks World Bank WDI (USD/IDR & Lending Rate). Seluruh keputusan SWP/MPP wajib melalui review SWP Sr Expert & persetujuan OE Division Head.",
    ],
    tableColumns: [
      { key: "label", label: "Tahun" },
      { key: "downside", label: `Downside (${unit})` },
      { key: "base", label: `Base / Aktual (${unit})` },
      { key: "upside", label: `Upside (${unit})` },
      { key: "macro", label: "Sinyal Makro Sektor" },
    ],
    tableRows: [
      ...validMetrics.map((m) => ({
        label: m.isTargetSimulation ? `FY${m.fiscalYear}* (Sim)` : `FY${m.fiscalYear}`,
        downside: "-",
        base: extractHist(m),
        upside: "-",
        macro: "Baseline Internal (Dummy)",
      })),
      ...projections.map((p) => ({
        label: `FY${p.fiscalYear}F`,
        downside: extractProj(p, "downside"),
        base: extractProj(p, "base"),
        upside: extractProj(p, "upside"),
        macro: `Macro ${p.macroCompositeGrowthPct >= 0 ? "+" : ""}${p.macroCompositeGrowthPct}% (IDN GDP ${p.imfDrivers.idnGdpPct}%, World ${p.imfDrivers.worldGdpPct}%)`,
      })),
    ],
  };

  return {
    found: true,
    businessUnit: {
      buCode: bu.buCode,
      displayName: bu.displayName,
      industry: bu.industry,
      outlookIndustry: bu.outlookIndustry,
    },
    horizon: horizonLabel,
    primaryChartMetric: metric,
    baseline2026: {
      fiscalYear: anchor.fiscalYear,
      headcount: anchor.headcount,
      revenueTriliun: roundTo(anchor.revenueTriliun, 2),
      productivityMiliar: roundTo(anchor.productivityMiliar, 2),
      formattedHeadcount: formatHeadcount(anchor.headcount),
      formattedRevenue: formatRevenueIdr(anchor.revenueIdr),
      formattedProductivity: formatProductivityMiliar(anchor.productivityMiliar),
      datasetStatus: anchor.isTargetSimulation
        ? "DATA DUMMY (FY2026 simulasi target)"
        : anchor.dataStatus,
    },
    modelMetadata: {
      modelName: "LANTIP Macro-Conditioned Elasticity Scenario Model v1.0",
      formulaSummary: `RevGrowth(t) = 0.30 × DampenedHistCAGR(${roundTo(dampenedRevTrend, 2)}%) + 0.70 × [β(${profile.revenueBeta}) × SectorMacroIndex(t) + Trend(${profile.structuralTrendPct >= 0 ? "+" : ""}${profile.structuralTrendPct}%)] ; HCGrowth(t) = 0.35 × DampenedHistHCCAGR(${roundTo(dampenedHcTrend, 2)}%) + ε(${profile.hcRevenueElasticity}) × RevGrowth(t)`,
      profile,
      historicalRevenueCagrPct: roundTo(histRevCagrPct, 2),
      historicalHcCagrPct: roundTo(histHcCagrPct, 2),
      historicalRevenueVolatilityPct: roundTo(boundedVolatilityPct, 2),
      backtestMapeRevenuePct,
      backtestYears,
      confidenceLabel,
      worldBankStructuralContext: {
        latestUsdIdr,
        latestLendingRate,
      },
    },
    projections,
    chart,
    sources: GLOBAL_ECONOMIC_SOURCE_CATALOG.slice(0, 2).map((s) => ({
      provider: s.provider,
      name: s.name,
      indicators: s.indicators,
      apiEndpoint: s.apiEndpoint,
      portalUrl: s.portalUrl,
    })),
    governanceNotice:
      "Proyeksi ini menggabungkan baseline internal DATA DUMMY (FY2020–FY2026) dengan data ekonomi global resmi (IMF WEO DataMapper & World Bank Open Data). Rentang HC bersifat indikatif untuk simulasi skenario — keputusan rekrutmen/MPP tetap memerlukan review SWP Sr Expert dan persetujuan OE Division Head.",
    suggestedQuestions: [
      {
        label: `Proyeksi Revenue ${bu.displayName}`,
        prompt: `Prediksi Revenue ${bu.displayName} 2027–2029 berdasarkan proyeksi ekonomi global IMF & World Bank.`,
      },
      {
        label: `Simulasi HC Indikatif ${bu.displayName}`,
        prompt: `Bagaimana simulasi rentang indikatif Headcount ${bu.displayName} 2027–2029 berdasarkan ekonomi global?`,
      },
      {
        label: `Industry Outlook ${bu.outlookIndustry}`,
        prompt: `Lantip, prospek industri ${bu.outlookIndustry} 2027–2029 seperti apa untuk workforce kita?`,
      },
      {
        label: `Tren Revenue vs HC (2020–2026)`,
        prompt: `Tampilkan tren Revenue vs HC ${bu.displayName} dari 2020 sampai 2026.`,
      },
    ],
  };
}
