export type SwpMetricType = "headcount" | "revenue" | "productivity" | "revenue_vs_hc" | "business_target";

export type SwpChartKind =
  | "column"
  | "bar"
  | "line"
  | "combo"
  | "waterfall"
  | "small_multiples"
  | "portfolio_scatter"
  | "forecast_fan";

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
