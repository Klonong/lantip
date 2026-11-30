export type SwpMetricType =
  | "headcount"
  | "revenue"
  | "productivity"
  | "revenue_vs_hc"
  | "business_target"
  | "production";

export type SwpExportFormat = "pptx" | "pdf" | "both";
export type SwpDeckMode = "single_slide" | "executive_deck";

export type SwpChartKind =
  | "column"
  | "bar"
  | "line"
  | "combo"
  | "waterfall"
  | "small_multiples"
  | "portfolio_scatter"
  | "forecast_fan"
  | "business_overview_slide";

export type BusinessOverviewMetricKey =
  | "production"
  | "revenue"
  | "headcount"
  | "productivity";

export interface BusinessOverviewDataPoint {
  year: string;
  fiscalYear: number;
  value: number | null;
  formattedValue: string;
  isTargetSimulation: boolean;
  isForecast: boolean;
  yoyDelta: number | null;
  yoyDeltaFormatted: string | null;
  yoyPct: number | null;
  yoyPctFormatted: string | null;
}

export interface BusinessOverviewForecastCalc {
  baseYear: number;
  forecastYear: number;
  baseValue: number;
  baseFormatted: string;
  changePct: number;
  changePctFormatted: string;
  deltaValue: number;
  deltaFormatted: string;
  exactForecastValue: number;
  forecastValue: number;
  forecastFormatted: string;
  formulaText: string;
  direction: "up" | "down" | "flat";
  isDerivedFromRevenueAndHc?: boolean;
}

export interface BusinessOverviewPanelSpec {
  key: BusinessOverviewMetricKey;
  title: string;
  shortTitle: string;
  unit: string;
  color: string;
  points: BusinessOverviewDataPoint[];
  forecastCalculation?: BusinessOverviewForecastCalc;
  crossCheckNote?: string;
  unitUnavailableNote?: string;
}

export interface BusinessOverviewSlideSpec {
  slideTitle: string;
  scopeLabel: string;
  industryLabel: string;
  includedBusinessUnits: Array<{
    buCode: string;
    displayName: string;
    industry: string;
    businessTargetUnit: string | null;
  }>;
  historicalYears: number[];
  forecastYear?: number;
  panels: BusinessOverviewPanelSpec[];
  consistencyCheckNote?: string;
}

export interface ProvenanceMetadata {
  businessUnits: string[];
  industries: string[];
  period: string;
  unit: string;
  source: string;
  denominator: string;
  datasetStatus: string;
  hasTargetSimulation: boolean;
  caveats: string[];
}

export interface ChartDataRow {
  label: string;
  [key: string]: string | number | null | undefined;
}

export interface ChartSeriesSpec {
  key: string;
  name: string;
  type: "bar" | "line";
  unit: string;
  color: string;
  yAxisIndex?: 0 | 1;
  values: Array<number | null>;
}

export interface WaterfallStep {
  label: string;
  kind: "opening" | "in" | "out" | "variance" | "closing";
  value: number; // Signed delta for in/out/variance; absolute total for opening/closing
  base: number; // Bottom of floating bar in ECharts stacked waterfall
  barHeight: number; // Positive visual bar height
  displayLabel: string; // e.g., "815", "+31", "-25", "818"
  categoryBreakdown?: Array<{ category: string; count: number }>;
}

export interface SmallMultiplePanel {
  buCode: string;
  displayName: string;
  industry: string;
  years: string[];
  values: Array<number | null>;
  targetSimulationFlags: boolean[];
  latestValue: number | null;
  latestFormatted: string;
  changePct: string | null;
}

export interface PortfolioScatterPoint {
  buCode: string;
  displayName: string;
  industry: string;
  outlookIndustry: string;
  headcount: number;
  revenueTriliun: number;
  productivityMiliar: number;
  fiscalYear: number;
  isTargetSimulation: boolean;
}

export interface SwpChartSpec {
  id: string;
  kind: SwpChartKind;
  title: string;
  takeaway?: string;
  subtitle: string;
  xAxisLabels: string[];
  targetSimulationFlags?: boolean[]; // Marks which xAxis points (e.g., FY2026) are target simulations
  yAxisLabel: string;
  secondaryYAxisLabel?: string;
  unit: string;
  series: ChartSeriesSpec[];
  waterfallSteps?: WaterfallStep[];
  smallMultiples?: SmallMultiplePanel[];
  scatterPoints?: PortfolioScatterPoint[];
  scatterMedians?: { headcount: number; productivityMiliar: number };
  forecastFan?: {
    years: string[];
    historicalValues: Array<number | null>;
    baseValues: Array<number | null>;
    upsideValues: Array<number | null>;
    downsideValues: Array<number | null>;
    splitIndex: number; // Index of anchor year (e.g., 2026*) where forecast begins
  };
  businessOverview?: BusinessOverviewSlideSpec;
  preferredExportFormat?: SwpExportFormat;
  preferredDeckMode?: SwpDeckMode;
  supportsChartTypeToggle?: boolean;
  supportsIndexedMode?: boolean;
  supportsSmallMultiplesMode?: boolean;
  supportsSharedAxisToggle?: boolean;
  ariaSummary?: string;
  provenance: ProvenanceMetadata;
  notes: string[];
  tableRows: ChartDataRow[];
  tableColumns: Array<{ key: string; label: string }>;
}

export interface SuggestedQuestion {
  label: string;
  prompt: string;
}

export interface BusinessUnitInfo {
  id: number;
  buCode: string;
  name: string;
  displayName: string;
  industry: string;
  outlookIndustry: string;
  aliases: string[];
  businessTargetUnit: string | null;
}

export interface AnnualMetricRow {
  businessUnitId: number;
  buCode: string;
  businessUnit: string;
  displayName: string;
  industry: string;
  outlookIndustry: string;
  fiscalYear: number;
  headcount: number | null;
  revenueIdr: number | null;
  revenueTriliun: number | null;
  revenuePerHcMiliar: number | null;
  businessTargetValue: number | null;
  businessTargetUnit: string | null;
  denominatorType: string;
  dataStatus: string;
  isTargetSimulation: boolean;
  sourceSheet: string;
}

export interface OutlookCitation {
  sourceCode: string;
  publisher: string;
  publisherCategory: string;
  reportTitle: string;
  publicationDate: string;
  sourceUrl: string;
  outlookHorizon: string;
  uncertaintyNotes: string;
}

export interface OutlookScenario {
  name: "Base" | "Upside" | "Downside";
  macroAssumption: string;
  workforceImplication: string;
  capabilityFocus: string;
}

export interface IndustryOutlookSpec {
  outlookIndustry: string;
  requestedHorizon: string;
  mode: "VERIFIED_CITED" | "SCENARIO_ONLY_NO_VERIFIED_SOURCE";
  mappedBusinessUnits: Array<{
    buCode: string;
    displayName: string;
    industry: string;
    hc2026: number | null;
    revenue2026Formatted: string;
    productivity2026Formatted: string;
    hc3YrDelta: number | null;
    prod3YrPctChange: string | null;
  }>;
  citations: OutlookCitation[];
  macroDrivers?: {
    demand: string;
    pricingOrCommodity: string;
    regulation: string;
    technology: string;
    keyRisks: string[];
  };
  swpWorkforceLens: {
    capacity: string;
    fixedVsVariable: string;
    productivityLens: string;
    capabilityRisks: string[];
  };
  scenarios?: OutlookScenario[];
  sourceLimitationNotice?: string;
  uncertaintyStatement: string;
  governanceDisclaimer: string;
}

export type BenchmarkMetricKey =
  | "revenue"
  | "production"
  | "headcount"
  | "revenue_per_hc"
  | "production_per_hc";

export interface CompetitorYearMetrics {
  fiscalYear: number;
  revenueIdr: number | null;
  revenueTriliun: number | null;
  revenueFormatted: string;
  revenueOriginalText: string;
  productionValue: number | null;
  productionUnit: string | null;
  productionFormatted: string;
  headcount: number | null;
  headcountFormatted: string;
  revenuePerHcMiliar: number | null;
  revenuePerHcFormatted: string;
  productionPerHcValue: number | null;
  productionPerHcUnit: string | null;
  productionPerHcFormatted: string;
  sourceName: string;
  sourceUrl: string | null;
  filingDate: string | null;
  dataStatus: string;
}

export interface CompetitorEntityBenchmark {
  code: string;
  name: string;
  ticker: string;
  isTargetBu: boolean;
  isInternalPeer: boolean;
  outlookIndustry: string;
  headcountScope: string;
  latestYear: number;
  latest: CompetitorYearMetrics;
  history: CompetitorYearMetrics[];
  threeYearChanges: {
    revenuePct: string | null;
    productionPct: string | null;
    headcountPct: string | null;
    revenuePerHcPct: string | null;
    productionPerHcPct: string | null;
  };
  notes: string | null;
}

export interface CompetitorPeerStats {
  latestYear: number;
  peerCount: number;
  medianRevenueTriliun: number | null;
  medianProductionValue: number | null;
  medianHeadcount: number | null;
  medianRevenuePerHcMiliar: number | null;
  medianProductionPerHcValue: number | null;
  targetRanks: {
    revenue: string | null;
    production: string | null;
    headcount: string | null;
    revenuePerHc: string | null;
    productionPerHc: string | null;
  };
  targetVsMedianPct: {
    revenue: string | null;
    production: string | null;
    headcount: string | null;
    revenuePerHc: string | null;
    productionPerHc: string | null;
  };
}

export interface CompetitorSourceCitation {
  companyCode: string;
  companyName: string;
  ticker: string;
  yearsCovered: string;
  sourceName: string;
  sourceUrl: string | null;
  filingDate: string | null;
  currencyAndScopeNote: string;
  dataStatus: "INTERNAL_DUMMY" | "VERIFIED_PUBLIC_FILING";
}

export interface CompetitorBenchmarkSpec {
  id: string;
  title: string;
  subtitle: string;
  outlookIndustry: string;
  comparisonYears: number[];
  latestYear: number;
  productionUnit: string | null;
  productionPerHcUnit: string | null;
  hasHomogeneousProductionUnit: boolean;
  targetBuCode: string;
  targetBuName: string;
  targetLatestInternal2026Note?: string;
  mode: "VERIFIED_EXTERNAL_PEERS" | "INTERNAL_PEERS_ONLY" | "NO_PEERS_AVAILABLE";
  entities: CompetitorEntityBenchmark[];
  peerStats: CompetitorPeerStats;
  keyInsights: string[];
  sources: CompetitorSourceCitation[];
  governanceNotes: string[];
}
