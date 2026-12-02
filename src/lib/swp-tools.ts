import { tool } from "ai";
import { z } from "zod";
import type { AppDatabase } from "@/db";
import {
  compareBusinessUnitsData,
  generateBusinessOverviewSlideData,
  generatePortfolioVisualData,
  generateTrendChartData,
  getHcWaterfallData,
  getPortfolioOverview,
  querySwpMetrics,
} from "./swp-analytics";
import { getIndustryOutlookData } from "./swp-outlook";
import { getGlobalEconomyDashboard } from "./global-economy";
import { generateSwpMacroForecast } from "./swp-forecast";
import { benchmarkWithCompetitors } from "./swp-benchmark";
import { MAX_PRESENTATION_SLIDES, presentationPlanSchema, type Presentation } from "./presentation";
import { presentationChartSchema } from "./presentation-chart";
import type { SwpChartSpec } from "./types";

/**
 * Deterministic PostgreSQL-backed SWP tools exposed to Gemini via Vercel AI SDK.
 * Every numeric calculation and chart payload originates from PostgreSQL — zero LLM math guessing.
 */
export function createLantipTools(db: AppDatabase, requestedSlideCount?: number, requestText = "") {
  const chartsById = new Map<string, SwpChartSpec>();
  async function rememberChart<T extends { chart?: SwpChartSpec }>(result: Promise<T>): Promise<T> {
    const data = await result;
    if (data.chart) chartsById.set(data.chart.id, data.chart);
    return data;
  }

  return {
    preparePowerPoint: tool({
      description: "Build the ordered plan for both PPT and PDF, including the exact requested total. For a visual slide, first generate the chart and supply its chart.id as chartId. Put grounded Next Insight and Recommendation / Takeaways in the slide body. Use generateBusinessOverviewSlide for production, revenue, headcount and productivity together.",
      parameters: presentationPlanSchema,
      execute: async (plan) => {
        if (
          requestedSlideCount !== undefined &&
          (requestedSlideCount < 1 || requestedSlideCount > MAX_PRESENTATION_SLIDES)
        ) {
          return { error: `PPT/PDF mendukung 1–${MAX_PRESENTATION_SLIDES} slide per file.` };
        }
        if (requestedSlideCount !== undefined && plan.slides.length !== requestedSlideCount) {
          return {
            error: `Expected exactly ${requestedSlideCount} slides including the cover. Retry with ${requestedSlideCount} ordered slides.`,
          };
        }
        if (requestedSlideCount !== undefined && requestedSlideCount > 1 && (plan.slides[0].body.length || plan.slides[0].chartId)) {
          return { error: "Use a title-only cover as slide 1. Fit the remaining content into the requested total." };
        }
        const slides: Presentation["slides"] = [];
        for (const { chartId, ...slide } of plan.slides) {
          if (!chartId) {
            slides.push(slide);
            continue;
          }
          const chart = chartsById.get(chartId);
          if (!chart) {
            return { error: "Generate the requested chart in this turn first, then retry with its exact chart.id on the requested slide." };
          }
          const embedded = presentationChartSchema.safeParse(chart);
          if (!embedded.success) {
            return { error: `Chart "${chart.title}" has an unsupported type or insufficient plottable data for this PowerPoint slide.` };
          }
          slides.push({ ...slide, chart: embedded.data });
        }
        const requestedVisual = requestText.split(/[.!?\n]/).some((sentence) =>
          !/\b(?:without|no|not|tanpa|jangan|tidak)\b/i.test(sentence) &&
          /\b(?:tarik|tampilkan|tambahkan|sertakan|masukkan|buatkan|berisi|dengan|add|include|show|with)\s+(?:(?:an?|the|one|sebuah|\d+|separate|tren[d]?|line|bar|column)\s+)*(?:charts?|grafik|graphs?|diagram|plots?)\b/i.test(sentence)
        );
        if (requestedVisual && !slides.some((slide) => slide.chart)) {
          return { error: "The requested chart is missing. Generate the appropriate chart, then retry with its chart.id on the requested slide." };
        }
        return { presentation: { slides } };
      },
    }),

    getSwpMetrics: tool({
      description:
        "Query deterministic Headcount, Revenue (IDR), and Revenue per Headcount (Rp miliar/HC) metrics from PostgreSQL for a Business Unit, industry, or all 10 BUs across FY2020–FY2026.",
      parameters: z.object({
        buQuery: z
          .string()
          .optional()
          .describe(
            'Business Unit name or code (e.g., "Bunga Batu Bara", "BBB", "Bank Milik Kita", "Nickel Permata Mandiri"). Omit or pass "all" for portfolio-wide summary.'
          ),
        industry: z
          .string()
          .optional()
          .describe(
            'Optional industry filter (e.g., "Mining", "Coal Mining", "Financial Services", "Banking", "Insurance", "Education", "Petrochemical", "Renewable Energy", "Trading", "Nickel").'
          ),
        years: z
          .array(z.number().int().min(2020).max(2030))
          .optional()
          .describe("Specific fiscal years to query (e.g., [2026] or [2024, 2025, 2026])."),
        startYear: z.number().int().min(2020).max(2030).optional().describe("Start fiscal year (inclusive)."),
        endYear: z.number().int().min(2020).max(2030).optional().describe("End fiscal year (inclusive)."),
        includeBusinessTarget: z
          .boolean()
          .optional()
          .describe(
            "Set true ONLY if the user explicitly asks about raw production/business targets. Remember Rule 4: Business output / HC is out of scope for SWP productivity KPI."
          ),
      }),
      execute: async (params) => querySwpMetrics(db, params),
    }),

    generateSwpChart: tool({
      description:
        "Generate an interactive standard SWP chart (blue column chart by default, line chart if requested, or Revenue vs HC combo chart) for a single Business Unit across a time range (e.g., 3-year demography 2024–2026).",
      parameters: z.object({
        buQuery: z
          .string()
          .describe('Business Unit name or code (e.g., "Bunga Batu Bara", "Bank Milik Kita").'),
        metric: z
          .enum(["headcount", "revenue", "productivity", "revenue_vs_hc", "production"])
          .describe(
            'Metric to visualize: "headcount" (HC), "revenue" (Rp triliun), "productivity" (Revenue per HC in Rp miliar/HC), "revenue_vs_hc" (2-panel / dual-axis trend), or "production" (raw business output).'
          ),
        startYear: z.number().int().min(2020).max(2030).optional(),
        endYear: z.number().int().min(2020).max(2030).optional(),
        lastNYears: z
          .number()
          .int()
          .min(2)
          .max(10)
          .optional()
          .describe('Use when user asks for "3 tahun terakhir" (lastNYears=3) or "5 tahun terakhir".'),
        chartType: z
          .enum(["column", "line", "combo"])
          .optional()
          .describe('Default is "column" (standard SWP blue columns). Use "line" only if requested, or "combo" for revenue_vs_hc.'),
        preferredExportFormat: z
          .enum(["pptx", "pdf", "both"])
          .optional()
          .describe('Export highlight preference when user asks for PDF or PPT/PowerPoint ("pdf", "pptx", or "both"). Both PDF and PPTX are always available.'),
        }),
      execute: async (params) => rememberChart(generateTrendChartData(db, params)),
    }),

    generateBusinessOverviewSlide: tool({
      description:
        "Build a 1-slide Executive Business Overview containing 4 SEPARATE demography charts (Production, Revenue, Headcount, and Productivity) side-by-side in a 2x2 slide layout for a Business Unit, an industry (e.g., Mining = BBB + GMR), or the full portfolio across a 3-year window (e.g., 2024–2026), with optional custom next-year forecast percentage adjustments (e.g., 2027 Production +20%, Revenue +15%, Headcount -3%, Productivity +5%) and full deterministic up/down % calculation formulas.",
      parameters: z.object({
        slideTitle: z
          .string()
          .optional()
          .describe('Custom executive slide title (e.g., "Business Overview"). Defaults to "Business Overview".'),
        buQuery: z
          .string()
          .optional()
          .describe('Optional specific Business Unit name/code (e.g., "Bunga Batu Bara", "Bank Milik Kita"). Omit when targeting an industry like Mining or all BUs.'),
        industry: z
          .string()
          .optional()
          .describe('Optional industry filter (e.g., "Mining", "Coal Mining", "Nickel", "Banking", "Insurance", "Petrochemical", "Renewable Energy", "Trading", "Education").'),
        years: z
          .array(z.number().int().min(2020).max(2030))
          .optional()
          .describe("Explicit historical years to show (e.g., [2024, 2025, 2026])."),
        startYear: z.number().int().min(2020).max(2030).optional(),
        endYear: z.number().int().min(2020).max(2030).optional(),
        lastNYears: z
          .number()
          .int()
          .min(2)
          .max(7)
          .optional()
          .describe('Defaults to 3 (last 3 years: 2024, 2025, 2026).'),
        forecastYear: z
          .number()
          .int()
          .min(2027)
          .max(2035)
          .optional()
          .describe("Target forecast year when percentage adjustments are provided (e.g., 2027)."),
        forecastAdjustments: z
          .object({
            productionPct: z
              .number()
              .min(-99)
              .max(500)
              .optional()
              .describe("Percentage change for Production vs baseline year (positive = increase, e.g., 20 for +20%; negative = decrease, e.g., -5 for -5%)."),
            revenuePct: z
              .number()
              .min(-99)
              .max(500)
              .optional()
              .describe("Percentage change for Revenue vs baseline year (e.g., 15 for +15%)."),
            headcountPct: z
              .number()
              .min(-99)
              .max(500)
              .optional()
              .describe("Percentage change for Headcount vs baseline year (e.g., -3 for -3% / naik -3%)."),
            productivityPct: z
              .number()
              .min(-99)
              .max(500)
              .optional()
              .describe("Optional explicit percentage change for Productivity (Revenue/HC) vs baseline year (e.g., 5 for +5%). If omitted when Revenue/HC are forecasted, derived automatically."),
          })
          .optional()
          .describe("User-specified scenario forecast percentage adjustments applied to the latest baseline year (e.g., FY2026)."),
        preferredExportFormat: z
          .enum(["pptx", "pdf", "both"])
          .optional()
          .describe('Requested document format ("pptx" for PowerPoint, "pdf" for PDF, or "both").'),
        }),
      execute: async (params) => rememberChart(generateBusinessOverviewSlideData(db, params)),
    }),

    compareBusinessUnits: tool({
      description:
        "Compare Headcount, Revenue, or Revenue per Headcount across multiple Business Units, within an industry, or across all 10 BUs, producing a ranked bar/column chart and automatic Rule 3 cross-industry MPP governance checks.",
      parameters: z.object({
        buQueries: z
          .array(z.string())
          .optional()
          .describe("List of specific BU names/codes to compare. Leave empty to compare all 10 BUs (or filter by industry)."),
        industry: z
          .string()
          .optional()
          .describe('Filter comparison to a single industry (e.g., "Mining", "Financial Services", "Education").'),
        years: z
          .array(z.number().int().min(2020).max(2030))
          .optional()
          .describe("Fiscal year(s) to compare. Defaults to [2026]."),
        metric: z
          .enum(["headcount", "revenue", "productivity"])
          .describe('Metric to compare: "headcount", "revenue", or "productivity" (Revenue/HC).'),
      }),
      execute: async (params) => rememberChart(compareBusinessUnitsData(db, params)),
    }),

    getHcWaterfall: tool({
      description:
        "Build a chronological HC IN–OUT Waterfall bridge chart for a Business Unit from recorded hc_movements in PostgreSQL with auto-reconciliation. If no movement data exists, safely returns MOVEMENT_DATA_UNAVAILABLE and actual snapshots without fabricating movements.",
      parameters: z.object({
        buQuery: z.string().describe('Business Unit name or code (e.g., "Bunga Batu Bara").'),
        startYear: z
          .number()
          .int()
          .min(2021)
          .max(2030)
          .optional()
          .describe("First movement year in the bridge (default 2024; opening snapshot uses startYear - 1)."),
        endYear: z
          .number()
          .int()
          .min(2021)
          .max(2030)
          .optional()
          .describe("Final closing year in the bridge (default 2026)."),
        breakdownByCategory: z
          .boolean()
          .optional()
          .describe("Set true if user asks to drill down by movement category (HIRE, TRANSFER_IN, RESIGNATION, etc.)."),
      }),
      execute: async (params) => getHcWaterfallData(db, params),
    }),

    generatePortfolioVisual: tool({
      description:
        'Generate advanced multi-BU SWP visualizations: "small_multiples" (10-BU trend grid across 2020–2026 avoiding cluttered spaghetti lines) OR "portfolio_scatter" (Headcount vs Revenue/HC positioning scatter plot showing industry clusters).',
      parameters: z.object({
        visualType: z
          .enum(["small_multiples", "portfolio_scatter"])
          .describe(
            '"small_multiples" for multi-year trends across all 10 BUs; "portfolio_scatter" for Headcount vs Revenue/HC positioning in a given year.'
          ),
        metric: z
          .enum(["headcount", "revenue", "productivity"])
          .optional()
          .describe('Metric for small_multiples (defaults to "productivity").'),
        fiscalYear: z
          .number()
          .int()
          .min(2020)
          .max(2030)
          .optional()
          .describe("Target fiscal year for portfolio_scatter (defaults to 2026)."),
        startYear: z.number().int().min(2020).max(2030).optional(),
        endYear: z.number().int().min(2020).max(2030).optional(),
        industry: z.string().optional(),
      }),
      execute: async (params) => generatePortfolioVisualData(db, params),
    }),

    getIndustryOutlook: tool({
      description:
        "Retrieve verified external 1–3 year industry outlook (2027–2029) from approved sources (IMF, World Bank, OECD, IEA, regulators) mapped to the 8 SWP industries and linked to internal Business Unit baselines, workforce implications, capability risks, and uncertainty statements. Returns scenario-only fallback if no verified current source is active.",
      parameters: z.object({
        industryQuery: z
          .string()
          .optional()
          .describe(
            'Industry name or Indonesian alias (e.g., "Coal Mining", "mining", "Nickel", "Banking", "Insurance", "Petrochemical", "Renewable Energy", "Trading", "Education").'
          ),
        buQuery: z
          .string()
          .optional()
          .describe(
            'Optional Business Unit name/code (e.g., "Bunga Batu Bara", "Bank Milik Kita") to automatically map to its outlook industry.'
          ),
        horizon: z
          .string()
          .optional()
          .describe('Outlook horizon requested by user (default "2027–2029").'),
      }),
      execute: async (params) => getIndustryOutlookData(db, params),
    }),

    getPortfolioOverview: tool({
      description:
        "Get the full list of all 10 Business Units, their industries, available fiscal years (2020–2026), FY2026 group totals, HC movement data readiness, and official SWP Metric Guide definitions & rules.",
      parameters: z.object({}),
      execute: async () => getPortfolioOverview(db),
    }),

    forecastSwpWithGlobalEconomy: tool({
      description:
        "Run deterministic 2027–2029 SWP scenario forecasting (Base / Upside / Downside) for a Business Unit conditioned on live-synced global economic data from IMF WEO DataMapper API v1 (GDP growth for Indonesia, World, China, India & CPI) and World Bank Open Data API v2 (USD/IDR exchange rate & lending interest rate). Returns an interactive forecast fan chart, explicit model formula/elasticities, historical MAPE backtest, and official source URLs.",
      parameters: z.object({
        buQuery: z
          .string()
          .describe('Business Unit name or code (e.g., "Bunga Batu Bara", "BBB", "Bank Milik Kita", "Nickel Permata Mandiri").'),
        metric: z
          .enum(["productivity", "revenue", "headcount"])
          .optional()
          .describe('Primary metric to chart in the forecast fan ("productivity" [default], "revenue", or "headcount").'),
        horizonYears: z
          .number()
          .int()
          .min(1)
          .max(4)
          .optional()
          .describe("Forecast horizon in years starting FY2027 (default 3 = FY2027–FY2029)."),
      }),
      execute: async (params) => generateSwpMacroForecast(db, params),
    }),

    getGlobalEconomicIndicators: tool({
      description:
        "Retrieve live-synced global economic indicators and 2026–2030 official projections stored in PostgreSQL from IMF WEO DataMapper API v1 (GDP growth, CPI inflation, unemployment for Indonesia, World, China, India, USA) and World Bank Open Data API v2 (USD/IDR FX, lending rate) along with official API & portal source URLs.",
      parameters: z.object({}),
      execute: async () => getGlobalEconomyDashboard(db),
    }),

    benchmarkCompetitors: tool({
      description:
        "Benchmark an internal Business Unit against verified same-industry external public competitors (IDX / Audited Annual Reports in PostgreSQL competitor_benchmarks) across 3-year historical data (FY2022–FY2024). Returns Revenue, Production/Business Output, Total Headcount, Revenue/HC, Production/HC, peer medians, target ranks, comparison table, interactive multi-metric chart, deterministic key insights, and mandatory source + fiscal year citations (zero AI assumptions).",
      parameters: z.object({
        buQuery: z
          .string()
          .describe('Target internal Business Unit name or code (e.g., "Bunga Batu Bara", "BBB", "Bank Milik Kita", "Nickel Permata Mandiri").'),
        competitorQueries: z
          .array(z.string())
          .optional()
          .describe('Optional specific competitor tickers or names to compare (e.g., ["PTBA", "ITMG", "BYAN"] or ["BBCA", "BMRI", "BBRI"]). Omit to auto-select top same-industry peers.'),
        peerCount: z
          .number()
          .int()
          .min(1)
          .max(6)
          .optional()
          .describe("Number of external same-industry competitors to include when competitorQueries is omitted (default 3, e.g., 3 perusahaan mining lainnya)."),
        years: z
          .array(z.number().int().min(2020).max(2026))
          .optional()
          .describe("Optional specific fiscal years to compare (defaults to latest 3 overlapping verified years, e.g., [2022, 2023, 2024])."),
        includeInternalPeers: z
          .boolean()
          .optional()
          .describe("Set true to also include same-industry internal sibling BUs alongside external peers."),
      }),
      execute: async (params) => benchmarkWithCompetitors(db, params),
    }),
  };
}
