import { asc } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { globalEconomicIndicators } from "@/db/schema";

export type EconomicProvider = "IMF_WEO" | "WORLD_BANK";

export interface GlobalEconomicIndicatorRow {
  provider: EconomicProvider;
  indicatorCode: string;
  indicatorName: string;
  countryCode: string;
  countryName: string;
  fiscalYear: number;
  value: number;
  unit: string;
  isForecast: boolean;
  sourceUrl: string;
  portalUrl: string;
  dataUpdatedLabel: string;
  fetchedAt?: string;
}

export interface GlobalEconomicSourceCatalogItem {
  id: string;
  provider: string;
  name: string;
  coverage: string;
  apiEndpoint: string;
  portalUrl: string;
  authRequired: string;
  indicators: string[];
  roleInForecast: string;
}

/**
 * Official, verified global economic data sources integrated into LANTIP.
 * IMF DataMapper v1 and World Bank Open Data v2 are live-connected with zero API key required.
 */
export const GLOBAL_ECONOMIC_SOURCE_CATALOG: GlobalEconomicSourceCatalogItem[] = [
  {
    id: "IMF_WEO_DATAMAPPER",
    provider: "International Monetary Fund (IMF)",
    name: "World Economic Outlook (WEO) DataMapper API v1",
    coverage: "Historical (2020–2025) & Official Forecasts (2026–2030) for World, Indonesia, China, India, USA",
    apiEndpoint: "https://www.imf.org/external/datamapper/api/v1/NGDP_RPCH",
    portalUrl: "https://www.imf.org/external/datamapper/NGDP_RPCH@WEO/IDN/WEOWORLD/CHN/IND",
    authRequired: "Free / Open REST JSON (No API Key)",
    indicators: [
      "NGDP_RPCH (Real GDP Growth % YoY)",
      "PCPIPCH (Consumer Price Inflation % YoY)",
      "LUR (Unemployment Rate % of labor force)",
    ],
    roleInForecast:
      "Primary forward-looking 2027–2029 macroeconomic demand, regional growth (IDN/CHN/IND/World), and inflation driver.",
  },
  {
    id: "WORLD_BANK_OPEN_DATA",
    provider: "World Bank Group",
    name: "World Development Indicators (WDI) Open Data API v2",
    coverage: "Historical structural & financial indicators (2020–2025, updated 2026-11-11)",
    apiEndpoint:
      "https://api.worldbank.org/v2/country/IDN/indicator/PA.NUS.FCRF?format=json&date=2020:2026",
    portalUrl: "https://data.worldbank.org/country/indonesia",
    authRequired: "Free / Open REST JSON (No API Key)",
    indicators: [
      "NY.GDP.MKTP.KD.ZG (GDP Growth % YoY — IDN & World)",
      "FP.CPI.TOTL.ZG (CPI Inflation % YoY — IDN)",
      "PA.NUS.FCRF (Official FX Rate IDR per USD — IDN)",
      "FR.INR.LEND (Lending Interest Rate % p.a. — IDN)",
      "SL.UEM.TOTL.ZS (ILO Unemployment Rate % — IDN)",
    ],
    roleInForecast:
      "Structural FX (USD/IDR export sensitivity for Coal/Nickel/Trading), credit-rate context (Banking/Insurance), and historical cross-check.",
  },
  {
    id: "WORLD_BANK_COMMODITY_CMO",
    provider: "World Bank Group",
    name: "Commodity Markets Outlook (Pink Sheet — Reference)",
    coverage: "Energy, Thermal Coal, Nickel, Petrochemicals & Fertilizer global benchmarks",
    apiEndpoint: "https://www.worldbank.org/en/research/commodity-markets",
    portalUrl: "https://hdl.handle.net/10986/45735",
    authRequired: "Open Public Download (Excel/CSV)",
    indicators: ["Coal (Australia/Newcastle)", "Nickel (LME)", "Crude Oil (Brent)", "Natural Gas"],
    roleInForecast:
      "Calibrates commodity-sector structural elasticity & downside/upside cycle bounds alongside IEA Coal/Critical Minerals.",
  },
  {
    id: "FRED_ST_LOUIS_OPTIONAL",
    provider: "Federal Reserve Bank of St. Louis (FRED)",
    name: "FRED Economic Data API (Optional Enterprise Connector)",
    coverage: "Global monthly commodity prices & US interest rate curves",
    apiEndpoint: "https://fred.stlouisfed.org/docs/api/fred/",
    portalUrl: "https://fred.stlouisfed.org/",
    authRequired: "Free API Key (Optional for monthly commodity extension)",
    indicators: ["PCOALAUUSDM (Coal)", "PNICKUSDM (Nickel)", "POILBREUSDM (Brent)", "FEDFUNDS"],
    roleInForecast:
      "Optional enterprise add-on for monthly high-frequency commodity & global liquidity monitoring.",
  },
];

const IMF_COUNTRIES: Record<string, string> = {
  IDN: "Indonesia",
  WEOWORLD: "World (Global)",
  CHN: "China",
  IND: "India",
  USA: "United States",
};

interface ImfSeriesConfig {
  indicatorCode: string;
  indicatorName: string;
  unit: string;
  countries: string[];
  portalUrl: string;
}

const IMF_SERIES_CONFIG: ImfSeriesConfig[] = [
  {
    indicatorCode: "NGDP_RPCH",
    indicatorName: "Real GDP Growth (Annual %)",
    unit: "% YoY",
    countries: ["IDN", "WEOWORLD", "CHN", "IND", "USA"],
    portalUrl: "https://www.imf.org/external/datamapper/NGDP_RPCH@WEO/IDN/WEOWORLD/CHN/IND",
  },
  {
    indicatorCode: "PCPIPCH",
    indicatorName: "Inflation Rate, Average Consumer Prices (Annual %)",
    unit: "% YoY",
    countries: ["IDN", "WEOWORLD", "CHN", "IND", "USA"],
    portalUrl: "https://www.imf.org/external/datamapper/PCPIPCH@WEO/IDN/WEOWORLD",
  },
  {
    indicatorCode: "LUR",
    indicatorName: "Unemployment Rate (% of Labor Force)",
    unit: "% of labor force",
    countries: ["IDN", "CHN", "USA"],
    portalUrl: "https://www.imf.org/external/datamapper/LUR@WEO/IDN",
  },
];

interface WbSeriesConfig {
  countryCode: string;
  countryName: string;
  indicatorCode: string;
  indicatorName: string;
  unit: string;
  portalUrl: string;
}

const WB_SERIES_CONFIG: WbSeriesConfig[] = [
  {
    countryCode: "IDN",
    countryName: "Indonesia",
    indicatorCode: "NY.GDP.MKTP.KD.ZG",
    indicatorName: "GDP Growth (Annual %)",
    unit: "% YoY",
    portalUrl: "https://data.worldbank.org/indicator/NY.GDP.MKTP.KD.ZG?locations=ID",
  },
  {
    countryCode: "WLD",
    countryName: "World (Global)",
    indicatorCode: "NY.GDP.MKTP.KD.ZG",
    indicatorName: "GDP Growth (Annual %)",
    unit: "% YoY",
    portalUrl: "https://data.worldbank.org/indicator/NY.GDP.MKTP.KD.ZG",
  },
  {
    countryCode: "IDN",
    countryName: "Indonesia",
    indicatorCode: "FP.CPI.TOTL.ZG",
    indicatorName: "Consumer Price Inflation (Annual %)",
    unit: "% YoY",
    portalUrl: "https://data.worldbank.org/indicator/FP.CPI.TOTL.ZG?locations=ID",
  },
  {
    countryCode: "IDN",
    countryName: "Indonesia",
    indicatorCode: "PA.NUS.FCRF",
    indicatorName: "Official Exchange Rate (IDR per USD, Period Average)",
    unit: "IDR/USD",
    portalUrl: "https://data.worldbank.org/indicator/PA.NUS.FCRF?locations=ID",
  },
  {
    countryCode: "IDN",
    countryName: "Indonesia",
    indicatorCode: "FR.INR.LEND",
    indicatorName: "Lending Interest Rate (% p.a.)",
    unit: "% p.a.",
    portalUrl: "https://data.worldbank.org/indicator/FR.INR.LEND?locations=ID",
  },
  {
    countryCode: "IDN",
    countryName: "Indonesia",
    indicatorCode: "SL.UEM.TOTL.ZS",
    indicatorName: "Unemployment Rate, ILO Modeled (%)",
    unit: "% of labor force",
    portalUrl: "https://data.worldbank.org/indicator/SL.UEM.TOTL.ZS?locations=ID",
  },
];

function expandImfSeed(
  indicatorCode: string,
  indicatorName: string,
  unit: string,
  portalUrl: string,
  seriesByCountry: Record<string, Record<number, number>>
): GlobalEconomicIndicatorRow[] {
  const out: GlobalEconomicIndicatorRow[] = [];
  const sourceUrl = `https://www.imf.org/external/datamapper/api/v1/${indicatorCode}`;
  for (const [countryCode, byYear] of Object.entries(seriesByCountry)) {
    for (const [yearStr, val] of Object.entries(byYear)) {
      const fiscalYear = Number(yearStr);
      out.push({
        provider: "IMF_WEO",
        indicatorCode,
        indicatorName,
        countryCode,
        countryName: IMF_COUNTRIES[countryCode] ?? countryCode,
        fiscalYear,
        value: val,
        unit,
        isForecast: fiscalYear >= 2026,
        sourceUrl,
        portalUrl,
        dataUpdatedLabel: "2026-10 (IMF WEO)",
      });
    }
  }
  return out;
}

function expandWbSeed(
  cfg: WbSeriesConfig,
  byYear: Record<number, number>
): GlobalEconomicIndicatorRow[] {
  const sourceUrl = `https://api.worldbank.org/v2/country/${cfg.countryCode}/indicator/${cfg.indicatorCode}?format=json&date=2020:2026`;
  return Object.entries(byYear).map(([yearStr, val]) => ({
    provider: "WORLD_BANK",
    indicatorCode: cfg.indicatorCode,
    indicatorName: cfg.indicatorName,
    countryCode: cfg.countryCode,
    countryName: cfg.countryName,
    fiscalYear: Number(yearStr),
    value: val,
    unit: cfg.unit,
    isForecast: false,
    sourceUrl,
    portalUrl: cfg.portalUrl,
    dataUpdatedLabel: "2026-11-11 (World Bank WDI)",
  }));
}

/**
 * Genuine verified baseline captured directly from IMF DataMapper API v1 & World Bank Open Data API v2
 * (fetched 2026-11-27; WDI last updated 2026-11-11). Enables instant deterministic boot even in air-gapped environments,
 * while POST /api/swp/economy refreshes live from upstream APIs anytime.
 */
export const VERIFIED_GLOBAL_ECONOMY_SNAPSHOT: GlobalEconomicIndicatorRow[] = [
  ...expandImfSeed(
    "NGDP_RPCH",
    "Real GDP Growth (Annual %)",
    "% YoY",
    "https://www.imf.org/external/datamapper/NGDP_RPCH@WEO/IDN/WEOWORLD/CHN/IND",
    {
      IDN: { 2022: 5.3, 2023: 5.0, 2024: 5.0, 2025: 5.1, 2026: 5.1, 2027: 5.1, 2028: 5.2, 2029: 5.2, 2030: 5.2 },
      WEOWORLD: { 2022: 3.8, 2023: 3.3, 2024: 3.5, 2025: 3.5, 2026: 3.1, 2027: 3.4, 2028: 3.3, 2029: 3.2, 2030: 3.1 },
      CHN: { 2022: 3.1, 2023: 5.4, 2024: 5.0, 2025: 5.0, 2026: 4.5, 2027: 4.0, 2028: 4.0, 2029: 3.7, 2030: 3.3 },
      IND: { 2022: 7.6, 2023: 7.3, 2024: 7.2, 2025: 7.8, 2026: 7.0, 2027: 7.0, 2028: 6.9, 2029: 6.9, 2030: 6.8 },
      USA: { 2022: 2.4, 2023: 2.9, 2024: 3.0, 2025: 2.3, 2026: 2.3, 2027: 2.3, 2028: 2.1, 2029: 1.9, 2030: 1.8 },
    }
  ),
  ...expandImfSeed(
    "PCPIPCH",
    "Inflation Rate, Average Consumer Prices (Annual %)",
    "% YoY",
    "https://www.imf.org/external/datamapper/PCPIPCH@WEO/IDN/WEOWORLD",
    {
      IDN: { 2022: 4.1, 2023: 3.7, 2024: 2.3, 2025: 1.9, 2026: 3.3, 2027: 2.8, 2028: 2.5, 2029: 2.5, 2030: 2.5 },
      WEOWORLD: { 2022: 8.7, 2023: 6.7, 2024: 5.8, 2025: 4.1, 2026: 4.7, 2027: 4.1, 2028: 3.5, 2029: 3.3, 2030: 3.2 },
      CHN: { 2022: 2.0, 2023: 0.2, 2024: 0.2, 2025: 0.0, 2026: 1.0, 2027: 1.4, 2028: 1.6, 2029: 1.9, 2030: 2.0 },
      IND: { 2022: 6.6, 2023: 5.4, 2024: 4.6, 2025: 2.0, 2026: 5.0, 2027: 4.4, 2028: 3.9, 2029: 4.0, 2030: 4.0 },
      USA: { 2022: 8.0, 2023: 4.1, 2024: 3.0, 2025: 2.7, 2026: 3.6, 2027: 2.8, 2028: 2.1, 2029: 1.9, 2030: 1.9 },
    }
  ),
  ...expandImfSeed(
    "LUR",
    "Unemployment Rate (% of Labor Force)",
    "% of labor force",
    "https://www.imf.org/external/datamapper/LUR@WEO/IDN",
    {
      IDN: { 2022: 5.9, 2023: 5.3, 2024: 4.9, 2025: 4.9, 2026: 4.7, 2027: 4.7, 2028: 4.7, 2029: 4.7, 2030: 4.7 },
      CHN: { 2022: 5.6, 2023: 5.2, 2024: 5.1, 2025: 5.1, 2026: 5.1, 2027: 5.1, 2028: 5.1, 2029: 5.1, 2030: 5.1 },
      USA: { 2022: 3.7, 2023: 3.6, 2024: 4.0, 2025: 4.3, 2026: 4.2, 2027: 4.0, 2028: 4.0, 2029: 3.9, 2030: 3.9 },
    }
  ),
  ...expandWbSeed(WB_SERIES_CONFIG[0], { 2020: -2.07, 2021: 3.7, 2022: 5.31, 2023: 5.05, 2024: 5.03, 2025: 5.11 }),
  ...expandWbSeed(WB_SERIES_CONFIG[1], { 2020: -2.89, 2021: 6.49, 2022: 3.44, 2023: 2.86, 2024: 2.9, 2025: 2.92 }),
  ...expandWbSeed(WB_SERIES_CONFIG[2], { 2020: 1.92, 2021: 1.56, 2022: 4.21, 2023: 3.67, 2024: 2.18, 2025: 1.91 }),
  ...expandWbSeed(WB_SERIES_CONFIG[3], {
    2020: 14582.2,
    2021: 14308.14,
    2022: 14849.85,
    2023: 15236.88,
    2024: 15855.45,
    2025: 16477.87,
  }),
  ...expandWbSeed(WB_SERIES_CONFIG[4], { 2020: 9.54, 2021: 8.92, 2022: 8.52, 2023: 8.93, 2024: 8.8, 2025: 8.5 }),
  ...expandWbSeed(WB_SERIES_CONFIG[5], { 2020: 4.25, 2021: 3.83, 2022: 3.46, 2023: 3.31, 2024: 3.3, 2025: 3.24 }),
];

let economySeedPromise: Promise<void> | null = null;

export async function upsertGlobalEconomicRows(
  db: AppDatabase,
  rows: GlobalEconomicIndicatorRow[]
): Promise<number> {
  let count = 0;
  for (const r of rows) {
    await db
      .insert(globalEconomicIndicators)
      .values({
        provider: r.provider,
        indicatorCode: r.indicatorCode,
        indicatorName: r.indicatorName,
        countryCode: r.countryCode,
        countryName: r.countryName,
        fiscalYear: r.fiscalYear,
        value: r.value.toFixed(4),
        unit: r.unit,
        isForecast: r.isForecast,
        sourceUrl: r.sourceUrl,
        portalUrl: r.portalUrl,
        dataUpdatedLabel: r.dataUpdatedLabel,
        fetchedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [
          globalEconomicIndicators.provider,
          globalEconomicIndicators.indicatorCode,
          globalEconomicIndicators.countryCode,
          globalEconomicIndicators.fiscalYear,
        ],
        set: {
          indicatorName: r.indicatorName,
          countryName: r.countryName,
          value: r.value.toFixed(4),
          unit: r.unit,
          isForecast: r.isForecast,
          sourceUrl: r.sourceUrl,
          portalUrl: r.portalUrl,
          dataUpdatedLabel: r.dataUpdatedLabel,
          fetchedAt: new Date(),
        },
      });
    count++;
  }
  return count;
}

export async function ensureGlobalEconomySeeded(db: AppDatabase): Promise<void> {
  if (economySeedPromise) return economySeedPromise;
  economySeedPromise = (async () => {
    const existing = await db
      .select({ id: globalEconomicIndicators.id })
      .from(globalEconomicIndicators)
      .limit(1);
    if (existing.length === 0) {
      await upsertGlobalEconomicRows(db, VERIFIED_GLOBAL_ECONOMY_SNAPSHOT);
    }
  })().catch((err) => {
    economySeedPromise = null;
    throw err;
  });
  return economySeedPromise;
}

export function resetGlobalEconomySeedGuard(): void {
  economySeedPromise = null;
}

/**
 * Pure parser for IMF DataMapper API v1 JSON payload (`values[indicatorCode][countryCode][year]`).
 */
export function parseImfDataMapperResponse(
  cfg: ImfSeriesConfig,
  json: unknown
): GlobalEconomicIndicatorRow[] {
  const rows: GlobalEconomicIndicatorRow[] = [];
  const root = json as { values?: Record<string, Record<string, Record<string, unknown>>> };
  const indicatorMap = root?.values?.[cfg.indicatorCode];
  if (!indicatorMap || typeof indicatorMap !== "object") return rows;

  const sourceUrl = `https://www.imf.org/external/datamapper/api/v1/${cfg.indicatorCode}`;
  const updatedLabel = `${new Date().toISOString().slice(0, 7)} (IMF WEO Live)`;

  for (const countryCode of cfg.countries) {
    const yearMap = indicatorMap[countryCode];
    if (!yearMap || typeof yearMap !== "object") continue;

    for (const [yearStr, rawVal] of Object.entries(yearMap)) {
      const fiscalYear = Number(yearStr);
      const numVal = Number(rawVal);
      if (
        !Number.isInteger(fiscalYear) ||
        fiscalYear < 2020 ||
        fiscalYear > 2030 ||
        !Number.isFinite(numVal)
      ) {
        continue;
      }
      rows.push({
        provider: "IMF_WEO",
        indicatorCode: cfg.indicatorCode,
        indicatorName: cfg.indicatorName,
        countryCode,
        countryName: IMF_COUNTRIES[countryCode] ?? countryCode,
        fiscalYear,
        value: numVal,
        unit: cfg.unit,
        isForecast: fiscalYear >= 2026,
        sourceUrl,
        portalUrl: cfg.portalUrl,
        dataUpdatedLabel: updatedLabel,
      });
    }
  }
  return rows;
}

/**
 * Pure parser for World Bank Open Data API v2 JSON tuple (`[metadata, records[]]`).
 */
export function parseWorldBankApiResponse(
  cfg: WbSeriesConfig,
  json: unknown
): GlobalEconomicIndicatorRow[] {
  const rows: GlobalEconomicIndicatorRow[] = [];
  if (!Array.isArray(json) || json.length < 2 || !Array.isArray(json[1])) return rows;

  const meta = (json[0] ?? {}) as { lastupdated?: string };
  const updatedLabel = meta.lastupdated
    ? `${meta.lastupdated} (World Bank WDI Live)`
    : `${new Date().toISOString().slice(0, 10)} (World Bank WDI Live)`;
  const sourceUrl = `https://api.worldbank.org/v2/country/${cfg.countryCode}/indicator/${cfg.indicatorCode}?format=json&date=2020:2026`;

  for (const rec of json[1] as Array<{ date?: string; value?: number | null }>) {
    if (rec?.value === null || rec?.value === undefined) continue;
    const fiscalYear = Number(rec.date);
    const numVal = Number(rec.value);
    if (
      !Number.isInteger(fiscalYear) ||
      fiscalYear < 2020 ||
      fiscalYear > 2030 ||
      !Number.isFinite(numVal)
    ) {
      continue;
    }
    rows.push({
      provider: "WORLD_BANK",
      indicatorCode: cfg.indicatorCode,
      indicatorName: cfg.indicatorName,
      countryCode: cfg.countryCode,
      countryName: cfg.countryName,
      fiscalYear,
      value: numVal,
      unit: cfg.unit,
      isForecast: false,
      sourceUrl,
      portalUrl: cfg.portalUrl,
      dataUpdatedLabel: updatedLabel,
    });
  }
  return rows;
}

export interface LiveEconomySyncResult {
  syncedAt: string;
  imfRowsSynced: number;
  worldBankRowsSynced: number;
  totalUpserted: number;
  liveFetchSucceeded: boolean;
  warnings: string[];
}

/**
 * Pulls live global macroeconomic indicators & 2027–2030 forecasts directly from
 * IMF DataMapper API v1 and World Bank Open Data API v2 into PostgreSQL.
 */
export async function syncLiveGlobalEconomy(
  db: AppDatabase,
  fetchImpl: typeof fetch = globalThis.fetch
): Promise<LiveEconomySyncResult> {
  const warnings: string[] = [];
  const collectedImf: GlobalEconomicIndicatorRow[] = [];
  const collectedWb: GlobalEconomicIndicatorRow[] = [];

  await Promise.all([
    // 1. Live IMF DataMapper API v1 fetches (3 requests covering IDN, WEOWORLD, CHN, IND, USA through 2030)
    ...IMF_SERIES_CONFIG.map(async (cfg) => {
      const url = `https://www.imf.org/external/datamapper/api/v1/${cfg.indicatorCode}`;
      try {
        const res = await fetchImpl(url, {
          headers: { Accept: "application/json", "User-Agent": "LANTIP-SWP-AI/1.0" },
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) {
          warnings.push(`IMF ${cfg.indicatorCode} returned HTTP ${res.status}`);
          return;
        }
        const json = await res.json();
        collectedImf.push(...parseImfDataMapperResponse(cfg, json));
      } catch (err) {
        warnings.push(
          `IMF ${cfg.indicatorCode} unreachable: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }),

    // 2. Live World Bank Open Data API v2 fetches
    ...WB_SERIES_CONFIG.map(async (cfg) => {
      const url = `https://api.worldbank.org/v2/country/${cfg.countryCode}/indicator/${cfg.indicatorCode}?format=json&date=2020:2026&per_page=20`;
      try {
        const res = await fetchImpl(url, {
          headers: { Accept: "application/json", "User-Agent": "LANTIP-SWP-AI/1.0" },
          signal: AbortSignal.timeout(12_000),
        });
        if (!res.ok) {
          warnings.push(`World Bank ${cfg.countryCode}/${cfg.indicatorCode} returned HTTP ${res.status}`);
          return;
        }
        const json = await res.json();
        collectedWb.push(...parseWorldBankApiResponse(cfg, json));
      } catch (err) {
        warnings.push(
          `World Bank ${cfg.countryCode}/${cfg.indicatorCode} unreachable: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }),
  ]);

  const allLive = [...collectedImf, ...collectedWb];
  let totalUpserted = 0;
  if (allLive.length > 0) {
    totalUpserted = await upsertGlobalEconomicRows(db, allLive);
  }

  return {
    syncedAt: new Date().toISOString(),
    imfRowsSynced: collectedImf.length,
    worldBankRowsSynced: collectedWb.length,
    totalUpserted,
    liveFetchSucceeded: allLive.length > 0,
    warnings,
  };
}

export async function getAllGlobalEconomicIndicators(
  db: AppDatabase
): Promise<GlobalEconomicIndicatorRow[]> {
  await ensureGlobalEconomySeeded(db);
  const rows = await db
    .select()
    .from(globalEconomicIndicators)
    .orderBy(
      asc(globalEconomicIndicators.provider),
      asc(globalEconomicIndicators.indicatorCode),
      asc(globalEconomicIndicators.countryCode),
      asc(globalEconomicIndicators.fiscalYear)
    );

  return rows.map((r) => ({
    provider: r.provider === "WORLD_BANK" ? "WORLD_BANK" : "IMF_WEO",
    indicatorCode: r.indicatorCode,
    indicatorName: r.indicatorName,
    countryCode: r.countryCode,
    countryName: r.countryName,
    fiscalYear: r.fiscalYear,
    value: Number(r.value),
    unit: r.unit,
    isForecast: r.isForecast,
    sourceUrl: r.sourceUrl,
    portalUrl: r.portalUrl,
    dataUpdatedLabel: r.dataUpdatedLabel,
    fetchedAt: r.fetchedAt instanceof Date ? r.fetchedAt.toISOString() : String(r.fetchedAt),
  }));
}

export async function getGlobalEconomyDashboard(db: AppDatabase) {
  const rows = await getAllGlobalEconomicIndicators(db);

  const pickSeries = (provider: EconomicProvider, code: string, country: string) =>
    rows
      .filter(
        (r) => r.provider === provider && r.indicatorCode === code && r.countryCode === country
      )
      .sort((a, b) => a.fiscalYear - b.fiscalYear);

  const latestOf = (series: GlobalEconomicIndicatorRow[]) =>
    series.length > 0 ? series[series.length - 1] : null;

  const avgForecast = (series: GlobalEconomicIndicatorRow[], startYr = 2027, endYr = 2029) => {
    const slice = series.filter((r) => r.fiscalYear >= startYr && r.fiscalYear <= endYr);
    if (slice.length === 0) return null;
    const avg = slice.reduce((acc, s) => acc + s.value, 0) / slice.length;
    return Math.round(avg * 100) / 100;
  };

  const imfIdnGdp = pickSeries("IMF_WEO", "NGDP_RPCH", "IDN");
  const imfWorldGdp = pickSeries("IMF_WEO", "NGDP_RPCH", "WEOWORLD");
  const imfChnGdp = pickSeries("IMF_WEO", "NGDP_RPCH", "CHN");
  const imfIndGdp = pickSeries("IMF_WEO", "NGDP_RPCH", "IND");
  const imfIdnCpi = pickSeries("IMF_WEO", "PCPIPCH", "IDN");
  const imfWorldCpi = pickSeries("IMF_WEO", "PCPIPCH", "WEOWORLD");
  const imfIdnUnemp = pickSeries("IMF_WEO", "LUR", "IDN");
  const wbFx = pickSeries("WORLD_BANK", "PA.NUS.FCRF", "IDN");
  const wbLending = pickSeries("WORLD_BANK", "FR.INR.LEND", "IDN");

  const latestFetchedAt =
    rows
      .map((r) => r.fetchedAt ?? "")
      .sort()
      .pop() ?? new Date().toISOString();

  return {
    totalRecords: rows.length,
    lastSyncedAt: latestFetchedAt,
    highlights: {
      indonesiaGdp2027_2029Avg: avgForecast(imfIdnGdp),
      worldGdp2027_2029Avg: avgForecast(imfWorldGdp),
      chinaGdp2027_2029Avg: avgForecast(imfChnGdp),
      indiaGdp2027_2029Avg: avgForecast(imfIndGdp),
      indonesiaCpi2027_2029Avg: avgForecast(imfIdnCpi),
      worldCpi2027_2029Avg: avgForecast(imfWorldCpi),
      indonesiaUnemployment2027_2029Avg: avgForecast(imfIdnUnemp),
      latestUsdIdr: latestOf(wbFx),
      latestLendingRate: latestOf(wbLending),
    },
    imfForecastMatrix: [2025, 2026, 2027, 2028, 2029, 2030].map((yr) => ({
      year: yr,
      isForecast: yr >= 2026,
      idnGdp: imfIdnGdp.find((r) => r.fiscalYear === yr)?.value ?? null,
      worldGdp: imfWorldGdp.find((r) => r.fiscalYear === yr)?.value ?? null,
      chnGdp: imfChnGdp.find((r) => r.fiscalYear === yr)?.value ?? null,
      indGdp: imfIndGdp.find((r) => r.fiscalYear === yr)?.value ?? null,
      idnCpi: imfIdnCpi.find((r) => r.fiscalYear === yr)?.value ?? null,
      worldCpi: imfWorldCpi.find((r) => r.fiscalYear === yr)?.value ?? null,
    })),
    worldBankStructural: {
      usdIdrSeries: wbFx.map((r) => ({ year: r.fiscalYear, value: r.value })),
      lendingRateSeries: wbLending.map((r) => ({ year: r.fiscalYear, value: r.value })),
    },
    sources: GLOBAL_ECONOMIC_SOURCE_CATALOG,
  };
}
