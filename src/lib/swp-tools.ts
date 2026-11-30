import { tool } from "ai";
import { z } from "zod";
import type { AppDatabase } from "@/db";
import {
  compareBusinessUnitsData,
  generatePortfolioVisualData,
  generateTrendChartData,
  getHcWaterfallData,
  getPortfolioOverview,
  querySwpMetrics,
} from "./swp-analytics";
import { getIndustryOutlookData } from "./swp-outlook";
import { getGlobalEconomyDashboard } from "./global-economy";
import { generateSwpMacroForecast } from "./swp-forecast";

/**
 * Deterministic PostgreSQL-backed SWP tools exposed to Gemini via Vercel AI SDK.
 * Every numeric calculation and chart payload originates from PostgreSQL — zero LLM math guessing.
 */
export function createLantipTools(db: AppDatabase) {
  return {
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
        "Generate an interactive standard SWP chart (blue column chart by default, line chart if requested, or Revenue vs HC combo chart) for a single Business Unit across a time range.",
      parameters: z.object({
        buQuery: z
          .string()
          .describe('Business Unit name or code (e.g., "Bunga Batu Bara", "Bank Milik Kita").'),
        metric: z
          .enum(["headcount", "revenue", "productivity", "revenue_vs_hc"])
          .describe(
            'Metric to visualize: "headcount" (HC), "revenue" (Rp triliun), "productivity" (Revenue per HC in Rp miliar/HC), or "revenue_vs_hc" (dual-axis trend).'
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
      }),
      execute: async (params) => generateTrendChartData(db, params),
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
      execute: async (params) => compareBusinessUnitsData(db, params),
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
  };
}
