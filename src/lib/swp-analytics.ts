import { and, asc, eq, gte, inArray, lte } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  businessUnits,
  datasetBatches,
  hcMovements,
  swpAnnualMetrics,
  swpMetricRules,
} from "@/db/schema";
import {
  computeProductivityMiliar,
  formatDatasetStatusBadge,
  formatHeadcount,
  formatPercentChange,
  formatProductivityMiliar,
  formatRevenueIdr,
  roundTo,
} from "./format";
import {
  buildBuComparisonChart,
  buildBusinessOverviewSlideSpec,
  buildPortfolioScatterChart,
  buildSingleBuTrendChart,
  buildSmallMultiplesChart,
  buildWaterfallChartSpec,
  type BusinessOverviewYearAggregate,
} from "./chart-specs";
import type {
  AnnualMetricRow,
  BusinessUnitInfo,
  ProvenanceMetadata,
  SuggestedQuestion,
  SwpChartSpec,
  SwpDeckMode,
  SwpExportFormat,
  WaterfallStep,
} from "./types";

let seedPromise: Promise<void> | null = null;

/**
 * Verifies PostgreSQL SWP master tables are populated via SQL migration (0005_seed_swp_master.sql).
 * Zero Excel file dependency; hc_movements remains empty until populated via POST /api/swp/sync.
 */
export async function ensureMasterDataSeeded(db: AppDatabase): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    const existing = await db.select({ id: businessUnits.id }).from(businessUnits).limit(1);
    if (existing.length === 0) {
      throw new Error(
        "Tabel business_units masih kosong. Jalankan 'npm run db:migrate' untuk menjalankan migrasi SQL PostgreSQL."
      );
    }
  })().catch((err) => {
    seedPromise = null;
    throw err;
  });
  return seedPromise;
}

export async function getAllBusinessUnits(db: AppDatabase): Promise<BusinessUnitInfo[]> {
  const rows = await db.select().from(businessUnits).orderBy(asc(businessUnits.id));
  return rows.map((r) => ({
    id: r.id,
    buCode: r.buCode,
    name: r.name,
    displayName: r.displayName,
    industry: r.industry,
    outlookIndustry: r.outlookIndustry,
    aliases: Array.isArray(r.aliases) ? r.aliases : [],
    businessTargetUnit: r.businessTargetUnit,
  }));
}

export async function resolveBusinessUnit(
  db: AppDatabase,
  query: string
): Promise<{
  match: BusinessUnitInfo | null;
  candidates: BusinessUnitInfo[];
}> {
  const allBus = await getAllBusinessUnits(db);
  const q = query.trim().toLowerCase();
  if (!q) return { match: null, candidates: allBus };

  // 1. Exact code, name, displayName, or alias match
  for (const bu of allBus) {
    if (
      bu.buCode.toLowerCase() === q ||
      bu.name.toLowerCase() === q ||
      bu.displayName.toLowerCase() === q ||
      bu.aliases.some((a) => a.toLowerCase() === q)
    ) {
      return { match: bu, candidates: [bu] };
    }
  }

  // 2. Substring / token match
  const partial = allBus.filter((bu) => {
    const haystack = [bu.buCode, bu.name, bu.displayName, ...bu.aliases]
      .join(" ")
      .toLowerCase();
    return haystack.includes(q) || q.includes(bu.displayName.toLowerCase());
  });

  if (partial.length === 1) {
    return { match: partial[0], candidates: partial };
  }

  return { match: null, candidates: partial.length > 0 ? partial : allBus };
}

async function fetchAnnualMetricRows(
  db: AppDatabase,
  filters: {
    buIds?: number[];
    industry?: string;
    years?: number[];
    startYear?: number;
    endYear?: number;
  }
): Promise<AnnualMetricRow[]> {
  const conditions = [];
  if (filters.buIds && filters.buIds.length > 0) {
    conditions.push(inArray(swpAnnualMetrics.businessUnitId, filters.buIds));
  }
  if (filters.years && filters.years.length > 0) {
    conditions.push(inArray(swpAnnualMetrics.fiscalYear, filters.years));
  }
  if (filters.startYear !== undefined) {
    conditions.push(gte(swpAnnualMetrics.fiscalYear, filters.startYear));
  }
  if (filters.endYear !== undefined) {
    conditions.push(lte(swpAnnualMetrics.fiscalYear, filters.endYear));
  }

  const rawRows = await db
    .select({
      businessUnitId: businessUnits.id,
      buCode: businessUnits.buCode,
      businessUnit: businessUnits.name,
      displayName: businessUnits.displayName,
      industry: businessUnits.industry,
      outlookIndustry: businessUnits.outlookIndustry,
      fiscalYear: swpAnnualMetrics.fiscalYear,
      headcount: swpAnnualMetrics.headcount,
      revenueIdr: swpAnnualMetrics.revenueIdr,
      businessTargetValue: swpAnnualMetrics.businessTargetValue,
      businessTargetUnit: swpAnnualMetrics.businessTargetUnit,
      denominatorType: swpAnnualMetrics.denominatorType,
      dataStatus: swpAnnualMetrics.dataStatus,
      isTargetSimulation: swpAnnualMetrics.isTargetSimulation,
      sourceSheet: swpAnnualMetrics.sourceSheet,
    })
    .from(swpAnnualMetrics)
    .innerJoin(businessUnits, eq(swpAnnualMetrics.businessUnitId, businessUnits.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(asc(businessUnits.id), asc(swpAnnualMetrics.fiscalYear));

  let mapped: AnnualMetricRow[] = rawRows.map((r) => {
    const revNum = r.revenueIdr !== null ? Number(r.revenueIdr) : null;
    const tgtNum = r.businessTargetValue !== null ? Number(r.businessTargetValue) : null;
    const prod = computeProductivityMiliar(revNum, r.headcount);
    return {
      businessUnitId: r.businessUnitId,
      buCode: r.buCode,
      businessUnit: r.businessUnit,
      displayName: r.displayName,
      industry: r.industry,
      outlookIndustry: r.outlookIndustry,
      fiscalYear: r.fiscalYear,
      headcount: r.headcount,
      revenueIdr: revNum,
      revenueTriliun: revNum !== null ? revNum / 1_000_000_000_000 : null,
      revenuePerHcMiliar: prod,
      businessTargetValue: tgtNum,
      businessTargetUnit: r.businessTargetUnit,
      denominatorType: r.denominatorType,
      dataStatus: r.dataStatus,
      isTargetSimulation: r.isTargetSimulation,
      sourceSheet: r.sourceSheet,
    };
  });

  if (filters.industry) {
    const indQ = filters.industry.trim().toLowerCase();
    mapped = mapped.filter(
      (r) =>
        r.industry.toLowerCase().includes(indQ) ||
        r.outlookIndustry.toLowerCase().includes(indQ)
    );
  }

  return mapped;
}

function buildProvenance(
  rows: AnnualMetricRow[],
  unit: string,
  extraCaveats: string[] = []
): ProvenanceMetadata {
  const uniqueBus = Array.from(new Set(rows.map((r) => r.businessUnit)));
  const uniqueIndustries = Array.from(new Set(rows.map((r) => r.industry)));
  const years = Array.from(new Set(rows.map((r) => r.fiscalYear))).sort((a, b) => a - b);
  const period =
    years.length === 0
      ? "N/A"
      : years.length === 1
        ? `FY${years[0]}`
        : `FY${years[0]}–FY${years[years.length - 1]}`;
  const hasTargetSim = rows.some((r) => r.isTargetSimulation);
  const statuses = rows.map((r) => r.dataStatus);
  const caveats: string[] = [
    "Seluruh angka merupakan DATA DUMMY / simulasi (bukan angka resmi korporasi); FY2026 bersifat simulasi target.",
    "Denominator: HC annual snapshot (untuk analisis produktivitas tahunan yang lebih ketat, average annual FTE lebih disarankan).",
    ...extraCaveats,
  ];

  return {
    businessUnits: uniqueBus,
    industries: uniqueIndustries,
    period,
    unit,
    source: "Revenue + HC master (PostgreSQL SWP Master)",
    denominator: "HC annual snapshot",
    datasetStatus: formatDatasetStatusBadge(hasTargetSim, statuses),
    hasTargetSimulation: hasTargetSim,
    caveats,
  };
}

export function buildSuggestedQuestions(context: {
  buDisplayName?: string;
  industry?: string;
  metric?: string;
  hasMovementData?: boolean;
}): SuggestedQuestion[] {
  const bu = context.buDisplayName ?? "Bunga Batu Bara";
  const items: SuggestedQuestion[] = [
    {
      label: `Tren HC 3 tahun (${bu})`,
      prompt: `Tampilkan chart HC ${bu} 3 tahun terakhir.`,
    },
    {
      label: `Chart Revenue/HC (${bu})`,
      prompt: `Bandingkan Revenue per HC ${bu} 2024 sampai 2026.`,
    },
    {
      label: `Tren Revenue vs HC`,
      prompt: `Tampilkan tren Revenue vs HC ${bu} dari 2020 sampai 2026.`,
    },
    {
      label: context.hasMovementData ? `Waterfall HC (${bu})` : `Cek Waterfall HC`,
      prompt: `Tampilkan HC waterfall IN-OUT ${bu} periode 2024–2026.`,
    },
    {
      label: `Perbandingan 10 BU (2026)`,
      prompt: `Bandingkan Headcount seluruh BU tahun 2026.`,
    },
  ];
  return items.slice(0, 5);
}

/**
 * Tool 1: Deterministic KPI & Historical Metrics Query (P0)
 */
export async function querySwpMetrics(
  db: AppDatabase,
  params: {
    buQuery?: string;
    industry?: string;
    years?: number[];
    startYear?: number;
    endYear?: number;
    includeBusinessTarget?: boolean;
  }
) {
  let buIds: number[] | undefined;
  let resolvedBu: BusinessUnitInfo | null = null;

  if (params.buQuery && params.buQuery.trim().toLowerCase() !== "all") {
    const res = await resolveBusinessUnit(db, params.buQuery);
    if (!res.match) {
      return {
        found: false,
        error: `Business Unit "${params.buQuery}" tidak ditemukan secara spesifik.`,
        availableBusinessUnits: res.candidates.map((c) => `${c.displayName} (${c.buCode} - ${c.industry})`),
      };
    }
    resolvedBu = res.match;
    buIds = [res.match.id];
  }

  const rows = await fetchAnnualMetricRows(db, {
    buIds,
    industry: params.industry,
    years: params.years,
    startYear: params.startYear,
    endYear: params.endYear,
  });

  if (rows.length === 0) {
    return {
      found: false,
      error: "Data tidak ditemukan untuk filter Business Unit / tahun yang diminta. Sesuai Rule 1, LANTIP tidak membuat angka perkiraan.",
      availableYears: [2020, 2021, 2022, 2023, 2024, 2025, 2026],
    };
  }

  // Group aggregates by year (weighted productivity = Sum(Revenue) / Sum(HC) / 1e9)
  const years = Array.from(new Set(rows.map((r) => r.fiscalYear))).sort((a, b) => a - b);
  const groupTotalsByYear = years.map((yr) => {
    const yrRows = rows.filter((r) => r.fiscalYear === yr);
    const totalHc = yrRows.every((r) => r.headcount !== null)
      ? yrRows.reduce((acc, r) => acc + (r.headcount ?? 0), 0)
      : null;
    const totalRevIdr = yrRows.every((r) => r.revenueIdr !== null)
      ? yrRows.reduce((acc, r) => acc + (r.revenueIdr ?? 0), 0)
      : null;
    const weightedProd = computeProductivityMiliar(totalRevIdr, totalHc);
    return {
      fiscalYear: yr,
      buCount: yrRows.length,
      totalHeadcount: totalHc,
      totalHeadcountFormatted: formatHeadcount(totalHc),
      totalRevenueIdr: totalRevIdr,
      totalRevenueFormatted: formatRevenueIdr(totalRevIdr),
      weightedRevenuePerHcMiliar: roundTo(weightedProd, 2),
      weightedRevenuePerHcFormatted: formatProductivityMiliar(weightedProd),
    };
  });

  // Compute period delta if single BU with multiple years
  let periodChange = null;
  if (resolvedBu && rows.length >= 2) {
    const first = rows[0];
    const last = rows[rows.length - 1];
    periodChange = {
      fromYear: first.fiscalYear,
      toYear: last.fiscalYear,
      headcountDiff:
        first.headcount !== null && last.headcount !== null
          ? last.headcount - first.headcount
          : null,
      headcountPctChange: formatPercentChange(first.headcount, last.headcount),
      revenuePctChange: formatPercentChange(first.revenueIdr, last.revenueIdr),
      productivityPctChange: formatPercentChange(
        first.revenuePerHcMiliar,
        last.revenuePerHcMiliar
      ),
    };
  }

  const extraCaveats: string[] = [];
  if (params.includeBusinessTarget) {
    extraCaveats.push(
      "Rule 4: Business output / HC berada di luar cakupan KPI produktivitas SWP saat ini (KPI resmi SWP adalah Revenue per Headcount)."
    );
  }

  const provenance = buildProvenance(rows, "HC, Revenue (IDR), Revenue/HC (Rp miliar/HC)", extraCaveats);

  return {
    found: true,
    scope: resolvedBu ? resolvedBu.displayName : params.industry ? `Industry: ${params.industry}` : "All 10 Business Units",
    records: rows.map((r) => ({
      businessUnit: r.businessUnit,
      displayName: r.displayName,
      buCode: r.buCode,
      industry: r.industry,
      outlookIndustry: r.outlookIndustry,
      fiscalYear: r.fiscalYear,
      headcount: r.headcount,
      headcountFormatted: formatHeadcount(r.headcount),
      revenueIdr: r.revenueIdr,
      revenueFormatted: formatRevenueIdr(r.revenueIdr),
      revenuePerHcMiliar: roundTo(r.revenuePerHcMiliar, 2),
      revenuePerHcFormatted: formatProductivityMiliar(r.revenuePerHcMiliar),
      ...(params.includeBusinessTarget
        ? {
            businessTargetValue: r.businessTargetValue,
            businessTargetUnit: r.businessTargetUnit,
          }
        : {}),
      dataStatus: r.dataStatus,
      isTargetSimulation: r.isTargetSimulation,
    })),
    groupTotalsByYear: resolvedBu ? undefined : groupTotalsByYear,
    periodChange,
    provenance,
    suggestedQuestions: buildSuggestedQuestions({
      buDisplayName: resolvedBu?.displayName,
      industry: resolvedBu?.industry ?? params.industry,
    }),
  };
}

/**
 * Tool 2: Chat-to-Chart Generator for Single BU Trends (P0 + P1)
 */
export async function generateTrendChartData(
  db: AppDatabase,
  params: {
    buQuery: string;
    metric: "headcount" | "revenue" | "productivity" | "revenue_vs_hc" | "production";
    startYear?: number;
    endYear?: number;
    lastNYears?: number;
    chartType?: "column" | "line" | "combo";
    preferredExportFormat?: SwpExportFormat;
    deckMode?: SwpDeckMode;
  }
): Promise<{
  found: boolean;
  error?: string;
  availableBusinessUnits?: string[];
  summary?: Record<string, unknown>;
  chart?: SwpChartSpec;
  provenance?: ProvenanceMetadata;
  suggestedQuestions?: SuggestedQuestion[];
}> {
  const res = await resolveBusinessUnit(db, params.buQuery);
  if (!res.match) {
    return {
      found: false,
      error: `Business Unit "${params.buQuery}" tidak ditemukan secara spesifik.`,
      availableBusinessUnits: res.candidates.map((c) => `${c.displayName} (${c.buCode})`),
    };
  }

  let rows = await fetchAnnualMetricRows(db, {
    buIds: [res.match.id],
    startYear: params.startYear,
    endYear: params.endYear,
  });

  if (params.lastNYears && params.lastNYears > 0 && rows.length > params.lastNYears) {
    rows = rows.slice(-params.lastNYears);
  }

  if (rows.length === 0) {
    return {
      found: false,
      error: `Tidak ada data untuk ${res.match.displayName} pada rentang tahun yang diminta.`,
    };
  }

  const prodUnit = rows[rows.length - 1]?.businessTargetUnit ?? res.match.businessTargetUnit ?? "Unit";
  const unit =
    params.metric === "headcount"
      ? "HC"
      : params.metric === "revenue"
        ? "Rp triliun"
        : params.metric === "revenue_vs_hc"
          ? "Rp triliun & HC"
          : params.metric === "production"
            ? prodUnit
            : "Rp miliar/HC";

  const extraCaveats =
    params.metric === "production"
      ? [
          "Rule 4: Production menampilkan output operasional mentah (business_target_value); KPI produktivitas resmi SWP adalah Revenue per Headcount (Rp miliar/HC).",
        ]
      : [];

  const provenance = buildProvenance(rows, unit, extraCaveats);
  const chart = buildSingleBuTrendChart({
    buDisplayName: res.match.displayName,
    metric: params.metric,
    rows,
    chartType: params.chartType,
    preferredExportFormat: params.preferredExportFormat ?? "both",
    preferredDeckMode: params.deckMode,
    provenance,
  });

  const first = rows[0];
  const last = rows[rows.length - 1];

  return {
    found: true,
    summary: {
      businessUnit: res.match.displayName,
      industry: res.match.industry,
      period: provenance.period,
      latestYear: last.fiscalYear,
      latestHeadcount: formatHeadcount(last.headcount),
      latestRevenue: formatRevenueIdr(last.revenueIdr),
      latestProductivity: formatProductivityMiliar(last.revenuePerHcMiliar),
      headcountDelta:
        first.headcount !== null && last.headcount !== null
          ? last.headcount - first.headcount
          : null,
      productivityPctChange: formatPercentChange(
        first.revenuePerHcMiliar,
        last.revenuePerHcMiliar
      ),
      points: rows.map((r) => ({
        year: r.fiscalYear,
        headcount: r.headcount,
        revenueFormatted: formatRevenueIdr(r.revenueIdr),
        productivityMiliar: roundTo(r.revenuePerHcMiliar, 2),
      })),
    },
    chart,
    provenance,
    suggestedQuestions: buildSuggestedQuestions({
      buDisplayName: res.match.displayName,
      industry: res.match.industry,
      metric: params.metric,
    }),
  };
}

/**
 * Tool 3: Multi-BU / Industry Comparison with Rule 3 Cross-Industry MPP Guard (P1)
 */
export async function compareBusinessUnitsData(
  db: AppDatabase,
  params: {
    buQueries?: string[];
    industry?: string;
    years?: number[];
    metric: "headcount" | "revenue" | "productivity";
  }
) {
  let buIds: number[] | undefined;
  const unresolved: string[] = [];

  if (params.buQueries && params.buQueries.length > 0) {
    buIds = [];
    for (const q of params.buQueries) {
      const res = await resolveBusinessUnit(db, q);
      if (res.match) {
        buIds.push(res.match.id);
      } else {
        unresolved.push(q);
      }
    }
    if (buIds.length === 0) {
      const all = await getAllBusinessUnits(db);
      return {
        found: false,
        error: `Business Unit tidak ditemukan: ${unresolved.join(", ")}`,
        availableBusinessUnits: all.map((b) => `${b.displayName} (${b.buCode})`),
      };
    }
  }

  const years = params.years && params.years.length > 0 ? params.years : [2026];
  const rows = await fetchAnnualMetricRows(db, {
    buIds,
    industry: params.industry,
    years,
  });

  if (rows.length === 0) {
    return {
      found: false,
      error: "Tidak ada data perbandingan yang cocok dengan filter yang diminta.",
    };
  }

  const distinctIndustries = Array.from(new Set(rows.map((r) => r.industry)));
  const crossIndustryMppWarning =
    params.metric === "productivity" && distinctIndustries.length > 1;

  const extraCaveats: string[] = [];
  if (crossIndustryMppWarning) {
    extraCaveats.push(
      "Rule 3 (Cross-Industry Guard): Revenue/HC sangat dipengaruhi struktur modal & karakter industri (mis. Mining vs Education/Banking). Perbandingan lintas industri ini bersifat deskriptif dan TIDAK boleh digunakan langsung untuk menjustifikasi keputusan MPP/headcount."
    );
  }

  const unit =
    params.metric === "headcount"
      ? "HC"
      : params.metric === "revenue"
        ? "Rp triliun"
        : "Rp miliar/HC";

  const provenance = buildProvenance(rows, unit, extraCaveats);

  const metricLabel =
    params.metric === "headcount"
      ? "Headcount"
      : params.metric === "revenue"
        ? "Revenue"
        : "Revenue per Headcount";

  const scopeLabel = params.industry
    ? `Industri ${params.industry}`
    : buIds && buIds.length <= 4
      ? Array.from(new Set(rows.map((r) => r.displayName))).join(" vs ")
      : "Seluruh Business Unit";

  const chart = buildBuComparisonChart({
    title: `Perbandingan ${metricLabel} — ${scopeLabel} (${years.map((y) => `FY${y}`).join(", ")})`,
    metric: params.metric,
    years,
    rows,
    provenance,
  });

  return {
    found: true,
    crossIndustryMppWarning,
    distinctIndustries,
    unresolvedInputs: unresolved.length > 0 ? unresolved : undefined,
    ranking: chart.tableRows,
    chart,
    provenance,
    suggestedQuestions: buildSuggestedQuestions({
      buDisplayName: rows[0]?.displayName,
      industry: params.industry,
      metric: params.metric,
    }),
  };
}

/**
 * Tool 4: Conditional HC Waterfall IN–OUT Movement & Auto-Reconciliation (Slide 4 / P1)
 * Strictly obeys UAT GOVERNANCE: NEVER invents IN/OUT movement counts when hc_movements is empty!
 */
export async function getHcWaterfallData(
  db: AppDatabase,
  params: {
    buQuery: string;
    startYear?: number;
    endYear?: number;
    breakdownByCategory?: boolean;
  }
) {
  const res = await resolveBusinessUnit(db, params.buQuery);
  if (!res.match) {
    return {
      found: false,
      available: false,
      status: "BU_NOT_FOUND",
      error: `Business Unit "${params.buQuery}" tidak ditemukan.`,
      availableBusinessUnits: res.candidates.map((c) => `${c.displayName} (${c.buCode})`),
    };
  }

  const startYear = params.startYear ?? 2024;
  const endYear = params.endYear ?? 2026;
  const openingYear = startYear - 1;

  // Fetch actual annual HC snapshots from openingYear..endYear
  const snapshots = await fetchAnnualMetricRows(db, {
    buIds: [res.match.id],
    startYear: openingYear,
    endYear,
  });

  const snapshotMap = new Map(snapshots.map((s) => [s.fiscalYear, s.headcount]));
  const openingHc = snapshotMap.get(openingYear) ?? null;
  const closingHc = snapshotMap.get(endYear) ?? null;

  // Query real recorded IN–OUT movement transactions from PostgreSQL
  const movementRows = await db
    .select()
    .from(hcMovements)
    .where(
      and(
        eq(hcMovements.businessUnitId, res.match.id),
        gte(hcMovements.fiscalYear, startYear),
        lte(hcMovements.fiscalYear, endYear)
      )
    )
    .orderBy(asc(hcMovements.fiscalYear), asc(hcMovements.effectiveDate));

  const provenance = buildProvenance(snapshots, "HC", [
    "HC Waterfall IN–OUT hanya ditampilkan dari transaksi movement aktual yang tercatat di database PostgreSQL (tabel hc_movements).",
  ]);

  if (movementRows.length === 0) {
    // CRITICAL GOVERNANCE GUARD: No movement rows exist -> refuse to fabricate +IN/-OUT counts!
    const snapshotChart =
      snapshots.length > 0
        ? buildSingleBuTrendChart({
            buDisplayName: res.match.displayName,
            metric: "headcount",
            rows: snapshots,
            chartType: "column",
            provenance: {
              ...provenance,
              caveats: [
                "Data transaksi HC Movement (IN/OUT) belum tersedia di database. Chart di bawah hanya menampilkan annual HC snapshot aktual (bukan IN–OUT waterfall).",
                ...provenance.caveats,
              ],
            },
          })
        : undefined;

    return {
      found: true,
      available: false,
      status: "MOVEMENT_DATA_UNAVAILABLE",
      governanceNotice:
        "Data detail transaksi HC Movement (IN/OUT: hire, transfer IN/OUT, exits) BELUM tersedia di tabel hc_movements untuk periode ini. Sesuai aturan UAT Governance, LANTIP TIDAK akan mengarang angka IN/OUT.",
      businessUnit: res.match.displayName,
      requestedRange: `${startYear}–${endYear}`,
      actualSnapshots: snapshots.map((s) => ({
        fiscalYear: s.fiscalYear,
        headcount: s.headcount,
        isTargetSimulation: s.isTargetSimulation,
      })),
      netSnapshotChange:
        openingHc !== null && closingHc !== null ? closingHc - openingHc : null,
      requiredMovementSchema: [
        "Business Unit (BU)",
        "Effective Date",
        "Movement Category (HIRE, TRANSFER_IN, TRANSFER_OUT, RESIGNATION, RETIREMENT, EXIT)",
        "Direction (IN / OUT)",
        "HC Impact (jumlah orang agregat, tanpa PII karyawan)",
        "Period & Opening/Closing Snapshot",
      ],
      chart: snapshotChart,
      provenance,
      suggestedQuestions: buildSuggestedQuestions({
        buDisplayName: res.match.displayName,
        industry: res.match.industry,
        hasMovementData: false,
      }),
    };
  }

  // Movement data IS present -> build chronological Waterfall bridge + auto-reconciliation!
  const openingVal = openingHc ?? 0;
  const steps: WaterfallStep[] = [
    {
      label: `Opening\n${startYear}\n(FY${openingYear})`,
      kind: "opening",
      value: openingVal,
      base: 0,
      barHeight: openingVal,
      displayLabel: String(openingVal),
    },
  ];

  let running = openingVal;
  let totalIn = 0;
  let totalOut = 0;

  for (let yr = startYear; yr <= endYear; yr++) {
    const yrMovements = movementRows.filter((m) => m.fiscalYear === yr);
    const inMovs = yrMovements.filter((m) => m.direction === "IN");
    const outMovs = yrMovements.filter((m) => m.direction === "OUT");

    if (params.breakdownByCategory) {
      // Drill-down by movement category
      const groupByCat = (list: typeof yrMovements) => {
        const m = new Map<string, number>();
        for (const item of list) {
          m.set(item.movementCategory, (m.get(item.movementCategory) ?? 0) + item.hcImpact);
        }
        return Array.from(m.entries());
      };

      for (const [cat, count] of groupByCat(inMovs)) {
        if (count <= 0) continue;
        steps.push({
          label: `${yr}\n${cat}`,
          kind: "in",
          value: count,
          base: running,
          barHeight: count,
          displayLabel: `+${count}`,
        });
        running += count;
        totalIn += count;
      }

      for (const [cat, count] of groupByCat(outMovs)) {
        if (count <= 0) continue;
        const nextRunning = running - count;
        steps.push({
          label: `${yr}\n${cat}`,
          kind: "out",
          value: -count,
          base: Math.max(0, nextRunning),
          barHeight: count,
          displayLabel: `-${count}`,
        });
        running = nextRunning;
        totalOut += count;
      }
    } else {
      // Yearly IN / OUT summary bridge matching Slide 4 layout
      const yrIn = inMovs.reduce((s, m) => s + m.hcImpact, 0);
      const yrOut = outMovs.reduce((s, m) => s + m.hcImpact, 0);

      if (yrIn > 0) {
        const breakdown = Array.from(
          inMovs.reduce((acc, m) => {
            acc.set(m.movementCategory, (acc.get(m.movementCategory) ?? 0) + m.hcImpact);
            return acc;
          }, new Map<string, number>())
        ).map(([category, count]) => ({ category, count }));

        steps.push({
          label: `${yr}\nIN`,
          kind: "in",
          value: yrIn,
          base: running,
          barHeight: yrIn,
          displayLabel: `+${yrIn}`,
          categoryBreakdown: breakdown,
        });
        running += yrIn;
        totalIn += yrIn;
      }

      if (yrOut > 0) {
        const breakdown = Array.from(
          outMovs.reduce((acc, m) => {
            acc.set(m.movementCategory, (acc.get(m.movementCategory) ?? 0) + m.hcImpact);
            return acc;
          }, new Map<string, number>())
        ).map(([category, count]) => ({ category, count }));

        const nextRunning = running - yrOut;
        steps.push({
          label: `${yr}\nOUT`,
          kind: "out",
          value: -yrOut,
          base: Math.max(0, nextRunning),
          barHeight: yrOut,
          displayLabel: `-${yrOut}`,
          categoryBreakdown: breakdown,
        });
        running = nextRunning;
        totalOut += yrOut;
      }
    }
  }

  // Auto-reconciliation against actual closing snapshot
  const reconciledClosing = running;
  const actualClosing = closingHc ?? reconciledClosing;
  const unexplainedDifference = actualClosing - reconciledClosing;

  if (unexplainedDifference !== 0) {
    const base =
      unexplainedDifference > 0
        ? reconciledClosing
        : Math.max(0, actualClosing);
    steps.push({
      label: `Unexplained\nVariance`,
      kind: "variance",
      value: unexplainedDifference,
      base,
      barHeight: Math.abs(unexplainedDifference),
      displayLabel:
        unexplainedDifference > 0
          ? `+${unexplainedDifference}`
          : String(unexplainedDifference),
    });
  }

  steps.push({
    label: `Closing\n${endYear}`,
    kind: "closing",
    value: actualClosing,
    base: 0,
    barHeight: actualClosing,
    displayLabel: String(actualClosing),
  });

  const chart = buildWaterfallChartSpec({
    buDisplayName: res.match.displayName,
    startYear,
    endYear,
    steps,
    unexplainedDifference,
    provenance,
  });

  return {
    found: true,
    available: true,
    status: unexplainedDifference === 0 ? "RECONCILED" : "VARIANCE_DETECTED",
    businessUnit: res.match.displayName,
    period: `${startYear}–${endYear}`,
    openingSnapshot: { year: openingYear, headcount: openingVal },
    closingSnapshot: { year: endYear, headcount: actualClosing },
    totalIn,
    totalOut,
    netRecordedMovement: totalIn - totalOut,
    unexplainedDifference,
    chart,
    provenance,
    suggestedQuestions: buildSuggestedQuestions({
      buDisplayName: res.match.displayName,
      industry: res.match.industry,
      hasMovementData: true,
    }),
  };
}

/**
 * Phase 4 Visual Tool: 10-BU Small Multiples Trend Grid OR Portfolio Positioning Scatter Matrix
 */
export async function generatePortfolioVisualData(
  db: AppDatabase,
  params: {
    visualType: "small_multiples" | "portfolio_scatter";
    metric?: "headcount" | "revenue" | "productivity";
    fiscalYear?: number;
    startYear?: number;
    endYear?: number;
    industry?: string;
  }
) {
  if (params.visualType === "portfolio_scatter") {
    const year = params.fiscalYear ?? 2026;
    const rows = await fetchAnnualMetricRows(db, {
      years: [year],
      industry: params.industry,
    });
    if (rows.length === 0) {
      return { found: false, error: `Tidak ada data portofolio untuk tahun ${year}.` };
    }

    const distinctIndustries = Array.from(new Set(rows.map((r) => r.industry)));
    const crossIndustryMppWarning = distinctIndustries.length > 1;
    const provenance = buildProvenance(rows, "HC & Rp miliar/HC", [
      ...(crossIndustryMppWarning
        ? [
            "Rule 3 (Cross-Industry Guard): Peta posisi lintas industri ini bersifat deskriptif untuk memahami klasterisasi sektor dan TIDAK boleh digunakan langsung untuk menjustifikasi keputusan MPP.",
          ]
        : []),
    ]);

    const chart = buildPortfolioScatterChart({
      fiscalYear: year,
      rows,
      provenance,
    });

    return {
      found: true,
      crossIndustryMppWarning,
      chart,
      provenance,
      suggestedQuestions: [
        {
          label: "Small Multiples 10 BU (2020–2026)",
          prompt: "Tampilkan grid small multiples tren Revenue per HC seluruh 10 BU dari 2020 sampai 2026.",
        },
        {
          label: "Bandingkan HC 10 BU (2026)",
          prompt: "Bandingkan Headcount seluruh 10 BU pada tahun 2026.",
        },
        {
          label: "Prospek Mining 2027–2029",
          prompt: "Lantip, prospek mining 2027–2029 seperti apa untuk workforce kita?",
        },
      ],
    };
  }

  // Default: Small Multiples across all 10 BUs (or filtered industry)
  const metric = params.metric ?? "productivity";
  const rows = await fetchAnnualMetricRows(db, {
    startYear: params.startYear ?? 2020,
    endYear: params.endYear ?? 2026,
    industry: params.industry,
  });
  if (rows.length === 0) {
    return { found: false, error: "Tidak ada data untuk grid small multiples." };
  }

  const distinctIndustries = Array.from(new Set(rows.map((r) => r.industry)));
  const crossIndustryMppWarning = metric === "productivity" && distinctIndustries.length > 1;
  const unit =
    metric === "headcount"
      ? "HC"
      : metric === "revenue"
        ? "Rp triliun"
        : "Rp miliar/HC";

  const provenance = buildProvenance(rows, unit, [
    ...(crossIndustryMppWarning
      ? [
          "Rule 3 (Cross-Industry Guard): Tren Revenue/HC lintas industri bersifat deskriptif; fokuslah pada arah pertumbuhan internal masing-masing BU, bukan perbandingan langsung antar-industri untuk MPP.",
        ]
      : []),
  ]);

  const chart = buildSmallMultiplesChart({ metric, rows, provenance });

  return {
    found: true,
    crossIndustryMppWarning,
    chart,
    provenance,
    suggestedQuestions: [
      {
        label: "Peta Posisi HC vs Rev/HC (2026)",
        prompt: "Tampilkan peta posisi (scatter plot) Headcount vs Revenue per HC seluruh 10 BU tahun 2026.",
      },
      {
        label: "Small Multiples Headcount 10 BU",
        prompt: "Tampilkan grid small multiples tren Headcount seluruh 10 BU 2020–2026.",
      },
      {
        label: "Tren Revenue vs HC Nickel Permata",
        prompt: "Tampilkan tren Revenue vs HC Nickel Permata Mandiri 2020–2026.",
      },
    ],
  };
}

/**
 * Tool 5 & API Helper: Portfolio & Governance Overview
 */
export async function getPortfolioOverview(db: AppDatabase) {
  const [bus, batches, rules, latestRows, movementCountRows] = await Promise.all([
    getAllBusinessUnits(db),
    db.select().from(datasetBatches).orderBy(asc(datasetBatches.id)),
    db.select().from(swpMetricRules).orderBy(asc(swpMetricRules.id)),
    fetchAnnualMetricRows(db, { years: [2026] }),
    db.select({ id: hcMovements.id }).from(hcMovements),
  ]);

  const totalHc2026 = latestRows.reduce((acc, r) => acc + (r.headcount ?? 0), 0);
  const totalRev2026 = latestRows.reduce((acc, r) => acc + (r.revenueIdr ?? 0), 0);
  const groupProd2026 = computeProductivityMiliar(totalRev2026, totalHc2026);

  return {
    businessUnits: bus,
    availableYears: [2020, 2021, 2022, 2023, 2024, 2025, 2026],
    latestSummary2026: {
      fiscalYear: 2026,
      totalHeadcount: totalHc2026,
      totalHeadcountFormatted: formatHeadcount(totalHc2026),
      totalRevenueIdr: totalRev2026,
      totalRevenueFormatted: formatRevenueIdr(totalRev2026),
      groupProductivityMiliar: roundTo(groupProd2026, 2),
      groupProductivityFormatted: formatProductivityMiliar(groupProd2026),
      datasetStatus: "DATA DUMMY (FY2026 simulasi target)",
    },
    hcMovementsCount: movementCountRows.length,
    hcWaterfallReady: movementCountRows.length > 0,
    activeBatch: batches[batches.length - 1] ?? null,
    metricRules: rules,
    buSnapshot2026: latestRows.map((r) => ({
      buCode: r.buCode,
      displayName: r.displayName,
      industry: r.industry,
      outlookIndustry: r.outlookIndustry,
      headcount: r.headcount,
      revenueFormatted: formatRevenueIdr(r.revenueIdr),
      revenueTriliun: roundTo(r.revenueTriliun, 2),
      productivityMiliar: roundTo(r.revenuePerHcMiliar, 2),
      productivityFormatted: formatProductivityMiliar(r.revenuePerHcMiliar),
    })),
  };
}

function normalizeIndustryAlias(raw?: string): string | undefined {
  if (!raw) return undefined;
  const q = raw.trim().toLowerCase();
  if (!q || q === "all" || q === "semua" || q === "portfolio" || q === "portofolio") {
    return undefined;
  }
  if (/(mining|tambang|batu\s*bara|coal)/.test(q)) return "Mining";
  if (/(nickel|nikel)/.test(q)) return "Nickel";
  if (/(bank|perbankan)/.test(q)) return "Banking";
  if (/(asuransi|insurance)/.test(q)) return "Insurance";
  if (/(financial|keuangan)/.test(q)) return "Financial Services";
  if (/(petrochem|petrokimia)/.test(q)) return "Petrochemical";
  if (/(renewable|ebt|energi\s*terbarukan|solar|surya)/.test(q)) return "Renewable Energy";
  if (/(trading|perdagangan)/.test(q)) return "Trading";
  if (/(education|pendidikan|kampus|universitas|politeknik)/.test(q)) return "Education";
  return raw.trim();
}

/**
 * Tool: 1-Slide Executive Business Overview (4 Separate Demography Charts: Production, Revenue, Headcount, Productivity)
 * Supports 3-year historical demography (e.g., 2024–2026) + optional 2027F scenario forecast with exact % up/down calculations,
 * and flexible PPTX / PDF export.
 */
export async function generateBusinessOverviewSlideData(
  db: AppDatabase,
  params: {
    slideTitle?: string;
    buQuery?: string;
    industry?: string;
    years?: number[];
    startYear?: number;
    endYear?: number;
    lastNYears?: number;
    forecastYear?: number;
    forecastAdjustments?: {
      productionPct?: number;
      revenuePct?: number;
      headcountPct?: number;
      productivityPct?: number;
    };
    preferredExportFormat?: SwpExportFormat;
    deckMode?: SwpDeckMode;
  }
) {
  let buIds: number[] | undefined;
  let resolvedBu: BusinessUnitInfo | null = null;
  let effectiveIndustry = normalizeIndustryAlias(params.industry);

  if (params.buQuery && params.buQuery.trim().toLowerCase() !== "all") {
    const res = await resolveBusinessUnit(db, params.buQuery);
    if (res.match) {
      resolvedBu = res.match;
      buIds = [res.match.id];
    } else if (!effectiveIndustry) {
      // Resilience: if an industry name like "Mining" was passed into buQuery, resolve as industry
      const fallbackInd = normalizeIndustryAlias(params.buQuery);
      if (fallbackInd) {
        const testRows = await fetchAnnualMetricRows(db, { industry: fallbackInd, years: [2026] });
        if (testRows.length > 0) {
          effectiveIndustry = fallbackInd;
        }
      }
      if (!effectiveIndustry) {
        return {
          found: false,
          error: `Business Unit atau industri "${params.buQuery}" tidak ditemukan secara spesifik.`,
          availableBusinessUnits: res.candidates.map((c) => `${c.displayName} (${c.buCode} - ${c.industry})`),
        };
      }
    }
  }

  let rows = await fetchAnnualMetricRows(db, {
    buIds,
    industry: resolvedBu ? undefined : effectiveIndustry,
    years: params.years,
    startYear: params.startYear,
    endYear: params.endYear,
  });

  if (rows.length === 0) {
    return {
      found: false,
      error: "Data tidak ditemukan untuk filter Business Unit / industri / periode yang diminta.",
      availableYears: [2020, 2021, 2022, 2023, 2024, 2025, 2026],
    };
  }

  // Default to last 3 years (2024, 2025, 2026) when neither explicit years nor start/end are passed
  const distinctYears = Array.from(new Set(rows.map((r) => r.fiscalYear))).sort((a, b) => a - b);
  const targetLastN =
    params.lastNYears ??
    (!params.years && params.startYear === undefined && params.endYear === undefined ? 3 : undefined);
  if (targetLastN && targetLastN > 0 && distinctYears.length > targetLastN) {
    const keepSet = new Set(distinctYears.slice(-targetLastN));
    rows = rows.filter((r) => keepSet.has(r.fiscalYear));
  }

  const keptYears = Array.from(new Set(rows.map((r) => r.fiscalYear))).sort((a, b) => a - b);

  // Deduplicate included BUs in deterministic order
  const buMap = new Map<
    string,
    { buCode: string; displayName: string; industry: string; businessTargetUnit: string | null }
  >();
  for (const r of rows) {
    if (!buMap.has(r.buCode)) {
      buMap.set(r.buCode, {
        buCode: r.buCode,
        displayName: r.displayName,
        industry: r.industry,
        businessTargetUnit: r.businessTargetUnit,
      });
    }
  }
  const includedBusinessUnits = Array.from(buMap.values());

  // Determine whether all included BUs share the exact same Production unit (e.g., Mining: BBB + GMR -> MMT)
  const distinctProdUnits = Array.from(
    new Set(
      includedBusinessUnits
        .map((b) => b.businessTargetUnit)
        .filter((u): u is string => Boolean(u && u.trim()))
    )
  );
  const homogeneousProdUnit = distinctProdUnits.length === 1 ? distinctProdUnits[0] : null;
  const productionUnit = homogeneousProdUnit ?? `Index (${keptYears[0]}=100)`;
  const productionUnitUnavailableNote = homogeneousProdUnit
    ? undefined
    : `Satuan produksi antar-BU berbeda (${distinctProdUnits.join(", ")}); chart Production dinormalisasi sebagai Index (${keptYears[0]}=100) agar tidak menjumlahkan satuan berbeda.`;

  // For heterogeneous portfolio index, compute per-BU base value in keptYears[0]
  const buBaseProdMap = new Map<string, number>();
  if (!homogeneousProdUnit) {
    const firstYr = keptYears[0];
    for (const r of rows) {
      if (r.fiscalYear === firstYr && r.businessTargetValue !== null && r.businessTargetValue > 0) {
        buBaseProdMap.set(r.buCode, r.businessTargetValue);
      }
    }
  }

  const yearlyAggregates: BusinessOverviewYearAggregate[] = keptYears.map((yr) => {
    const yrRows = rows.filter((r) => r.fiscalYear === yr);
    const totalHc = yrRows.every((r) => r.headcount !== null)
      ? yrRows.reduce((acc, r) => acc + (r.headcount ?? 0), 0)
      : null;
    const totalRevIdr = yrRows.every((r) => r.revenueIdr !== null)
      ? yrRows.reduce((acc, r) => acc + (r.revenueIdr ?? 0), 0)
      : null;
    const weightedProd = computeProductivityMiliar(totalRevIdr, totalHc);

    let prodVal: number | null = null;
    if (homogeneousProdUnit) {
      prodVal = yrRows.every((r) => r.businessTargetValue !== null)
        ? yrRows.reduce((acc, r) => acc + (r.businessTargetValue ?? 0), 0)
        : null;
    } else {
      const indices: number[] = [];
      for (const r of yrRows) {
        const base = buBaseProdMap.get(r.buCode);
        if (base && r.businessTargetValue !== null) {
          indices.push((r.businessTargetValue / base) * 100);
        }
      }
      prodVal =
        indices.length > 0 ? indices.reduce((a, b) => a + b, 0) / indices.length : null;
    }

    return {
      fiscalYear: yr,
      isTargetSimulation: yrRows.some((r) => r.isTargetSimulation),
      productionValue: prodVal,
      revenueTriliun: totalRevIdr !== null ? totalRevIdr / 1_000_000_000_000 : null,
      headcount: totalHc,
      productivityMiliar: weightedProd,
    };
  });

  const slideTitle = params.slideTitle?.trim() || "Business Overview";
  const scopeLabel = resolvedBu
    ? `${resolvedBu.displayName} (${resolvedBu.industry})`
    : effectiveIndustry
      ? `${effectiveIndustry} (${includedBusinessUnits.map((b) => b.displayName).join(" & ")})`
      : `Seluruh Portofolio (${includedBusinessUnits.length} Business Units)`;

  const industryLabel = resolvedBu
    ? resolvedBu.industry
    : effectiveIndustry ?? Array.from(new Set(includedBusinessUnits.map((b) => b.industry))).join(", ");

  const provenance = buildProvenance(
    rows,
    `Production (${productionUnit}), Revenue (Rp triliun), HC, Productivity (Rp miliar/HC)`
  );

  const chart = buildBusinessOverviewSlideSpec({
    slideTitle,
    scopeLabel,
    industryLabel,
    includedBusinessUnits,
    yearlyAggregates,
    productionUnit,
    productionUnitUnavailableNote,
    forecastYear: params.forecastYear,
    forecastAdjustments: params.forecastAdjustments,
    preferredExportFormat: params.preferredExportFormat ?? "both",
    preferredDeckMode: params.deckMode,
    provenance,
  });

  const overview = chart.businessOverview!;

  return {
    found: true,
    slideTitle,
    scope: scopeLabel,
    includedBusinessUnits,
    historicalYears: overview.historicalYears,
    forecastYear: overview.forecastYear ?? null,
    preferredExportFormat: chart.preferredExportFormat,
    preferredDeckMode: chart.preferredDeckMode ?? "single_slide",
    metricsBreakdown: overview.panels.map((p) => ({
      metric: p.title,
      unit: p.unit,
      series: p.points.map((pt) => ({
        year: pt.year,
        value: pt.value,
        formatted: pt.formattedValue,
        isTargetSimulation: pt.isTargetSimulation,
        isForecast: pt.isForecast,
        yoyDeltaFormatted: pt.yoyDeltaFormatted,
        yoyPctFormatted: pt.yoyPctFormatted,
      })),
      forecastCalculation: p.forecastCalculation ?? null,
      crossCheckNote: p.crossCheckNote ?? null,
    })),
    consistencyCheckNote: overview.consistencyCheckNote ?? null,
    chart,
    provenance,
    suggestedQuestions: [
      {
        label: "Simulasi Skenario Lain (2027F)",
        prompt: `Buat ulang slide Business Overview ${resolvedBu?.displayName ?? effectiveIndustry ?? "Mining"} dengan skenario konservatif: Production +10%, Revenue +8%, Headcount -5%, Productivity +3%.`,
      },
      {
        label: "Detail per BU Mining (BBB vs GMR)",
        prompt: "Bandingkan Revenue per HC dan Headcount Bunga Batu Bara vs Gerakan Mineral Resources tahun 2024 sampai 2026.",
      },
      {
        label: "Prospek Industri 2027–2029",
        prompt: `Lantip, prospek industri ${industryLabel} 2027–2029 seperti apa untuk workforce kita?`,
      },
    ],
  };
}
