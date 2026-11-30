import { and, asc, eq, inArray } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { businessUnits, competitorBenchmarks, swpAnnualMetrics } from "@/db/schema";
import {
  computeProductivityMiliar,
  formatHeadcount,
  formatPercentChange,
  formatProductivityMiliar,
  formatRevenueIdr,
  roundTo,
} from "./format";
import { resolveBusinessUnit } from "./swp-analytics";
import { buildBenchmarkExportChartSpec } from "./chart-specs";
import type {
  CompetitorBenchmarkSpec,
  CompetitorEntityBenchmark,
  CompetitorPeerStats,
  CompetitorSourceCitation,
  CompetitorYearMetrics,
  SuggestedQuestion,
  SwpChartSpec,
} from "./types";

export { buildBenchmarkExportChartSpec };

const idDec2 = new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function median(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sorted = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * Computes Production / Headcount in human-readable industry units (strictly Rule 1 null-safe).
 * Example: MMT / HC -> Ribu ton/HC (value * 1000 / HC), Rp triliun / HC -> Rp miliar/HC.
 */
export function computeProductionPerHc(
  productionValue: number | null,
  productionUnit: string | null,
  headcount: number | null
): { value: number | null; unit: string | null; formatted: string } {
  if (
    productionValue === null ||
    headcount === null ||
    !productionUnit ||
    !Number.isFinite(productionValue) ||
    !Number.isFinite(headcount) ||
    headcount <= 0
  ) {
    return { value: null, unit: null, formatted: "Data tidak tersedia" };
  }

  const normalizedUnit = productionUnit.trim();
  const lower = normalizedUnit.toLowerCase();

  if (lower === "mmt") {
    const ribuTonPerHc = (productionValue * 1000) / headcount;
    const rounded = roundTo(ribuTonPerHc, 2)!;
    return {
      value: rounded,
      unit: "Ribu ton/HC",
      formatted: `${idDec2.format(rounded)} ribu ton/HC`,
    };
  }

  if (lower === "rp triliun") {
    const miliarPerHc = (productionValue * 1000) / headcount;
    const rounded = roundTo(miliarPerHc, 2)!;
    return {
      value: rounded,
      unit: "Rp miliar/HC",
      formatted: `Rp${idDec2.format(rounded)} M/HC`,
    };
  }

  if (lower.startsWith("ribu ton")) {
    const suffix = normalizedUnit.replace(/^ribu\s+/i, "");
    const perHc = (productionValue * 1000) / headcount;
    const rounded = roundTo(perHc, 2)!;
    return {
      value: rounded,
      unit: `${suffix}/HC`,
      formatted: `${idDec2.format(rounded)} ${suffix}/HC`,
    };
  }

  const rawPerHc = productionValue / headcount;
  const rounded = roundTo(rawPerHc, 2)!;
  return {
    value: rounded,
    unit: `${normalizedUnit}/HC`,
    formatted: `${idDec2.format(rounded)} ${normalizedUnit}/HC`,
  };
}

function formatProductionValue(val: number | null, unit: string | null): string {
  if (val === null || !Number.isFinite(val)) return "Data tidak tersedia";
  const u = unit ?? "Unit";
  if (u.toLowerCase() === "rp triliun") {
    return `Rp${idDec2.format(val)} T`;
  }
  return `${idDec2.format(val)} ${u}`;
}

function computeRank(
  targetValue: number | null,
  allValues: Array<number | null>
): string | null {
  if (targetValue === null) return null;
  const valid = allValues.filter((v): v is number => v !== null && Number.isFinite(v));
  if (valid.length === 0) return null;
  const sortedDesc = [...valid].sort((a, b) => b - a);
  const idx = sortedDesc.findIndex((v) => Math.abs(v - targetValue) < 1e-6);
  if (idx === -1) return null;
  return `#${idx + 1} dari ${valid.length}`;
}

function buildYearMetricsFromInternal(row: {
  fiscalYear: number;
  revenueIdr: string | null;
  headcount: number | null;
  businessTargetValue: string | null;
  businessTargetUnit: string | null;
  dataStatus: string;
  isTargetSimulation: boolean;
  sourceSheet: string;
}): CompetitorYearMetrics {
  const revIdr = row.revenueIdr !== null ? Number(row.revenueIdr) : null;
  const revT = revIdr !== null ? roundTo(revIdr / 1_000_000_000_000, 2) : null;
  const prodVal = row.businessTargetValue !== null ? roundTo(Number(row.businessTargetValue), 2) : null;
  const revPerHc = roundTo(computeProductivityMiliar(revIdr, row.headcount), 2);
  const prodPerHc = computeProductionPerHc(prodVal, row.businessTargetUnit, row.headcount);

  return {
    fiscalYear: row.fiscalYear,
    revenueIdr: revIdr,
    revenueTriliun: revT,
    revenueFormatted: formatRevenueIdr(revIdr),
    revenueOriginalText: `${formatRevenueIdr(revIdr)} (Internal DATA DUMMY)`,
    productionValue: prodVal,
    productionUnit: row.businessTargetUnit,
    productionFormatted: formatProductionValue(prodVal, row.businessTargetUnit),
    headcount: row.headcount,
    headcountFormatted: formatHeadcount(row.headcount),
    revenuePerHcMiliar: revPerHc,
    revenuePerHcFormatted: formatProductivityMiliar(revPerHc),
    productionPerHcValue: prodPerHc.value,
    productionPerHcUnit: prodPerHc.unit,
    productionPerHcFormatted: prodPerHc.formatted,
    sourceName: `${row.sourceSheet} (PostgreSQL SWP Master)`,
    sourceUrl: null,
    filingDate: null,
    dataStatus: row.isTargetSimulation ? "DATA DUMMY (Target Sim)" : "DATA DUMMY (Internal)",
  };
}

function buildYearMetricsFromCompetitor(row: typeof competitorBenchmarks.$inferSelect): CompetitorYearMetrics {
  const revIdr = row.revenueIdr !== null ? Number(row.revenueIdr) : null;
  const revT = revIdr !== null ? roundTo(revIdr / 1_000_000_000_000, 2) : null;
  const prodVal = row.productionValue !== null ? roundTo(Number(row.productionValue), 2) : null;
  const revPerHc = roundTo(computeProductivityMiliar(revIdr, row.headcount), 2);
  const prodPerHc = computeProductionPerHc(prodVal, row.productionUnit, row.headcount);

  return {
    fiscalYear: row.fiscalYear,
    revenueIdr: revIdr,
    revenueTriliun: revT,
    revenueFormatted: formatRevenueIdr(revIdr),
    revenueOriginalText: row.revenueOriginalText,
    productionValue: prodVal,
    productionUnit: row.productionUnit,
    productionFormatted: formatProductionValue(prodVal, row.productionUnit),
    headcount: row.headcount,
    headcountFormatted: formatHeadcount(row.headcount),
    revenuePerHcMiliar: revPerHc,
    revenuePerHcFormatted: formatProductivityMiliar(revPerHc),
    productionPerHcValue: prodPerHc.value,
    productionPerHcUnit: prodPerHc.unit,
    productionPerHcFormatted: prodPerHc.formatted,
    sourceName: row.sourceName,
    sourceUrl: row.sourceUrl,
    filingDate: row.filingDate,
    dataStatus: "VERIFIED PUBLIC FILING (IDX/Annual Report)",
  };
}

/**
 * Main Deterministic Competitor Benchmarking Engine.
 * Enforces Rule 3 (strictly same-industry peers), Rule 1 (no invented figures),
 * and full source + fiscal year attribution for 3-year historical comparisons.
 */
export async function benchmarkWithCompetitors(
  db: AppDatabase,
  params: {
    buQuery: string;
    competitorQueries?: string[];
    peerCount?: number;
    years?: number[];
    includeInternalPeers?: boolean;
  }
): Promise<{
  found: boolean;
  error?: string;
  availableBusinessUnits?: string[];
  benchmark?: CompetitorBenchmarkSpec;
  chart?: SwpChartSpec;
  suggestedQuestions?: SuggestedQuestion[];
}> {
  const resolved = await resolveBusinessUnit(db, params.buQuery);
  if (!resolved.match) {
    return {
      found: false,
      error: `Business Unit "${params.buQuery}" tidak ditemukan secara spesifik.`,
      availableBusinessUnits: resolved.candidates.map(
        (c) => `${c.displayName} (${c.buCode} - ${c.outlookIndustry})`
      ),
    };
  }

  const targetBu = resolved.match;
  const targetIndustry = targetBu.outlookIndustry;

  // Query all verified external competitors strictly in the SAME outlookIndustry (Rule 3!)
  const allPeerRows = await db
    .select()
    .from(competitorBenchmarks)
    .where(
      and(
        eq(competitorBenchmarks.outlookIndustry, targetIndustry),
        eq(competitorBenchmarks.verificationStatus, "VERIFIED_PUBLIC_FILING")
      )
    )
    .orderBy(asc(competitorBenchmarks.id), asc(competitorBenchmarks.fiscalYear));

  // Group external peer rows by companyCode
  const peerByCode = new Map<string, Array<typeof competitorBenchmarks.$inferSelect>>();
  for (const row of allPeerRows) {
    const list = peerByCode.get(row.companyCode) ?? [];
    list.push(row);
    peerByCode.set(row.companyCode, list);
  }

  // Filter requested specific competitors if provided, else take top `peerCount` (default 3)
  let selectedCodes = Array.from(peerByCode.keys());
  if (params.competitorQueries && params.competitorQueries.length > 0) {
    const matched: string[] = [];
    for (const q of params.competitorQueries) {
      const ql = q.trim().toLowerCase();
      for (const [code, rows] of peerByCode.entries()) {
        const hay = `${code} ${rows[0].companyName} ${rows[0].ticker}`.toLowerCase();
        if (hay.includes(ql) && !matched.includes(code)) {
          matched.push(code);
        }
      }
    }
    if (matched.length > 0) {
      selectedCodes = matched;
    }
  } else {
    const desiredCount = Math.min(Math.max(params.peerCount ?? 3, 1), 6);
    selectedCodes = selectedCodes.slice(0, desiredCount);
  }

  // Determine comparison years: align to the latest 3 overlapping verified years (default: 2022, 2023, 2024)
  let comparisonYears: number[];
  if (params.years && params.years.length > 0) {
    comparisonYears = [...params.years].sort((a, b) => a - b);
  } else if (selectedCodes.length > 0) {
    const peerYearsSet = new Set<number>();
    for (const code of selectedCodes) {
      for (const r of peerByCode.get(code) ?? []) {
        peerYearsSet.add(r.fiscalYear);
      }
    }
    comparisonYears = Array.from(peerYearsSet)
      .sort((a, b) => a - b)
      .slice(-3);
  } else {
    comparisonYears = [2024, 2025, 2026];
  }

  const latestYear = comparisonYears[comparisonYears.length - 1] ?? 2024;

  // Fetch target BU annual rows (comparisonYears + FY2026 reference)
  const targetYearsToFetch = Array.from(new Set([...comparisonYears, 2026]));
  const targetInternalRows = await db
    .select()
    .from(swpAnnualMetrics)
    .where(
      and(
        eq(swpAnnualMetrics.businessUnitId, targetBu.id),
        inArray(swpAnnualMetrics.fiscalYear, targetYearsToFetch)
      )
    )
    .orderBy(asc(swpAnnualMetrics.fiscalYear));

  const targetHistory = targetInternalRows
    .filter((r) => comparisonYears.includes(r.fiscalYear))
    .map(buildYearMetricsFromInternal);

  if (targetHistory.length === 0) {
    return {
      found: false,
      error: `Data historis ${targetBu.displayName} untuk periode ${comparisonYears.join(", ")} tidak ditemukan.`,
    };
  }

  const target2026Row = targetInternalRows.find((r) => r.fiscalYear === 2026);
  const targetLatestInternal2026Note =
    target2026Row && latestYear < 2026
      ? `Catatan Internal Terbaru (FY2026* Simulasi Target — DATA DUMMY): ${targetBu.displayName} diproyeksikan Revenue ${formatRevenueIdr(target2026Row.revenueIdr ? Number(target2026Row.revenueIdr) : null)}, Production ${formatProductionValue(target2026Row.businessTargetValue ? Number(target2026Row.businessTargetValue) : null, target2026Row.businessTargetUnit)}, ${formatHeadcount(target2026Row.headcount)}, dan Revenue/HC ${formatProductivityMiliar(computeProductivityMiliar(target2026Row.revenueIdr ? Number(target2026Row.revenueIdr) : null, target2026Row.headcount))}. Perbandingan utama menggunakan FY${comparisonYears[0]}–FY${latestYear} agar selaras tahun buku dengan laporan tahunan teraudit kompetitor.`
      : undefined;

  const buildThreeYrChanges = (history: CompetitorYearMetrics[]) => {
    const first = history[0];
    const last = history[history.length - 1];
    return {
      revenuePct: formatPercentChange(first?.revenueIdr ?? null, last?.revenueIdr ?? null),
      productionPct: formatPercentChange(first?.productionValue ?? null, last?.productionValue ?? null),
      headcountPct: formatPercentChange(first?.headcount ?? null, last?.headcount ?? null),
      revenuePerHcPct: formatPercentChange(
        first?.revenuePerHcMiliar ?? null,
        last?.revenuePerHcMiliar ?? null
      ),
      productionPerHcPct: formatPercentChange(
        first?.productionPerHcValue ?? null,
        last?.productionPerHcValue ?? null
      ),
    };
  };

  const targetEntity: CompetitorEntityBenchmark = {
    code: targetBu.buCode,
    name: targetBu.displayName,
    ticker: `INTERNAL: ${targetBu.buCode}`,
    isTargetBu: true,
    isInternalPeer: false,
    outlookIndustry: targetIndustry,
    headcountScope: "HC Annual Snapshot (Internal Master)",
    latestYear: targetHistory[targetHistory.length - 1].fiscalYear,
    latest: targetHistory[targetHistory.length - 1],
    history: targetHistory,
    threeYearChanges: buildThreeYrChanges(targetHistory),
    notes: "Data internal BU bersifat DATA DUMMY / simulasi korporasi.",
  };

  const entities: CompetitorEntityBenchmark[] = [targetEntity];

  // Add selected verified external competitors
  for (const code of selectedCodes) {
    const rows = (peerByCode.get(code) ?? []).filter((r) =>
      comparisonYears.includes(r.fiscalYear)
    );
    if (rows.length === 0) continue;
    const history = rows.map(buildYearMetricsFromCompetitor);
    const latestRow = rows[rows.length - 1];
    entities.push({
      code: latestRow.companyCode,
      name: latestRow.companyName,
      ticker: latestRow.ticker,
      isTargetBu: false,
      isInternalPeer: false,
      outlookIndustry: latestRow.outlookIndustry,
      headcountScope: latestRow.headcountScope,
      latestYear: latestRow.fiscalYear,
      latest: history[history.length - 1],
      history,
      threeYearChanges: buildThreeYrChanges(history),
      notes: latestRow.notes,
    });
  }

  // Optional: include same-industry internal sibling BU (or automatic fallback when no external peers exist)
  const mode: CompetitorBenchmarkSpec["mode"] =
    entities.length > 1 ? "VERIFIED_EXTERNAL_PEERS" : "NO_PEERS_AVAILABLE";

  let resolvedMode: CompetitorBenchmarkSpec["mode"] = mode;
  if (params.includeInternalPeers || entities.length === 1) {
    const siblingBus = await db
      .select()
      .from(businessUnits)
      .where(eq(businessUnits.outlookIndustry, targetIndustry))
      .orderBy(asc(businessUnits.id));

    for (const sib of siblingBus) {
      if (sib.id === targetBu.id) continue;
      const sibRows = await db
        .select()
        .from(swpAnnualMetrics)
        .where(
          and(
            eq(swpAnnualMetrics.businessUnitId, sib.id),
            inArray(swpAnnualMetrics.fiscalYear, comparisonYears)
          )
        )
        .orderBy(asc(swpAnnualMetrics.fiscalYear));
      if (sibRows.length === 0) continue;
      const sibHist = sibRows.map(buildYearMetricsFromInternal);
      entities.push({
        code: sib.buCode,
        name: sib.displayName,
        ticker: `INTERNAL: ${sib.buCode}`,
        isTargetBu: false,
        isInternalPeer: true,
        outlookIndustry: sib.outlookIndustry,
        headcountScope: "HC Annual Snapshot (Internal Master)",
        latestYear: sibHist[sibHist.length - 1].fiscalYear,
        latest: sibHist[sibHist.length - 1],
        history: sibHist,
        threeYearChanges: buildThreeYrChanges(sibHist),
        notes: "Sibling BU internal pada industri yang sama (DATA DUMMY).",
      });
    }

    if (mode === "NO_PEERS_AVAILABLE" && entities.length > 1) {
      resolvedMode = "INTERNAL_PEERS_ONLY";
    }
  }

  // Check production unit homogeneity across entities
  const distinctProdUnits = Array.from(
    new Set(
      entities
        .map((e) => e.latest.productionUnit)
        .filter((u): u is string => Boolean(u && u.trim()))
    )
  );
  const hasHomogeneousProductionUnit = distinctProdUnits.length === 1;
  const productionUnit = hasHomogeneousProductionUnit
    ? distinctProdUnits[0]
    : targetEntity.latest.productionUnit;
  const productionPerHcUnit = hasHomogeneousProductionUnit
    ? targetEntity.latest.productionPerHcUnit
    : targetEntity.latest.productionPerHcUnit;

  // Peer stats (computed over non-target peers only!)
  const peersOnly = entities.filter((e) => !e.isTargetBu);
  const peerRevVals = peersOnly
    .map((p) => p.latest.revenueTriliun)
    .filter((v): v is number => v !== null);
  const peerProdVals = hasHomogeneousProductionUnit
    ? peersOnly.map((p) => p.latest.productionValue).filter((v): v is number => v !== null)
    : [];
  const peerHcVals = peersOnly
    .map((p) => p.latest.headcount)
    .filter((v): v is number => v !== null);
  const peerRevHcVals = peersOnly
    .map((p) => p.latest.revenuePerHcMiliar)
    .filter((v): v is number => v !== null);
  const peerProdHcVals = hasHomogeneousProductionUnit
    ? peersOnly.map((p) => p.latest.productionPerHcValue).filter((v): v is number => v !== null)
    : [];

  const medRev = roundTo(median(peerRevVals), 2);
  const medProd = roundTo(median(peerProdVals), 2);
  const medHc = median(peerHcVals) !== null ? Math.round(median(peerHcVals)!) : null;
  const medRevHc = roundTo(median(peerRevHcVals), 2);
  const medProdHc = roundTo(median(peerProdHcVals), 2);

  const peerStats: CompetitorPeerStats = {
    latestYear,
    peerCount: peersOnly.length,
    medianRevenueTriliun: medRev,
    medianProductionValue: medProd,
    medianHeadcount: medHc,
    medianRevenuePerHcMiliar: medRevHc,
    medianProductionPerHcValue: medProdHc,
    targetRanks: {
      revenue: computeRank(
        targetEntity.latest.revenueTriliun,
        entities.map((e) => e.latest.revenueTriliun)
      ),
      production: hasHomogeneousProductionUnit
        ? computeRank(
            targetEntity.latest.productionValue,
            entities.map((e) => e.latest.productionValue)
          )
        : null,
      headcount: computeRank(
        targetEntity.latest.headcount,
        entities.map((e) => e.latest.headcount)
      ),
      revenuePerHc: computeRank(
        targetEntity.latest.revenuePerHcMiliar,
        entities.map((e) => e.latest.revenuePerHcMiliar)
      ),
      productionPerHc: hasHomogeneousProductionUnit
        ? computeRank(
            targetEntity.latest.productionPerHcValue,
            entities.map((e) => e.latest.productionPerHcValue)
          )
        : null,
    },
    targetVsMedianPct: {
      revenue: formatPercentChange(medRev, targetEntity.latest.revenueTriliun),
      production: formatPercentChange(medProd, targetEntity.latest.productionValue),
      headcount: formatPercentChange(medHc, targetEntity.latest.headcount),
      revenuePerHc: formatPercentChange(medRevHc, targetEntity.latest.revenuePerHcMiliar),
      productionPerHc: formatPercentChange(medProdHc, targetEntity.latest.productionPerHcValue),
    },
  };

  // Build deterministic Key Insights (zero AI guessing!)
  const keyInsights: string[] = [];
  if (resolvedMode === "VERIFIED_EXTERNAL_PEERS") {
    if (medRevHc !== null && targetEntity.latest.revenuePerHcMiliar !== null) {
      const gapPct = peerStats.targetVsMedianPct.revenuePerHc ?? "0%";
      const posWord = targetEntity.latest.revenuePerHcMiliar >= medRevHc ? "di atas" : "di bawah";
      keyInsights.push(
        `Produktivitas Revenue/HC (FY${latestYear}): ${targetBu.displayName} mencatat ${targetEntity.latest.revenuePerHcFormatted} (peringkat ${peerStats.targetRanks.revenuePerHc}), ${gapPct} ${posWord} median kompetitor ${targetIndustry} (${formatProductivityMiliar(medRevHc)}).`
      );
    }

    if (
      hasHomogeneousProductionUnit &&
      medProdHc !== null &&
      targetEntity.latest.productionPerHcValue !== null &&
      productionPerHcUnit
    ) {
      const gapPct = peerStats.targetVsMedianPct.productionPerHc ?? "0%";
      keyInsights.push(
        `Efisiensi Output Operasional (Production/HC FY${latestYear}): ${targetBu.displayName} sebesar ${targetEntity.latest.productionPerHcFormatted} (peringkat ${peerStats.targetRanks.productionPerHc}, ${gapPct} vs median peer ${idDec2.format(medProdHc)} ${productionPerHcUnit}). Perbedaan tajam antar-perusahaan sangat dipengaruhi porsi tenaga kerja kontraktor vs in-house.`
      );
    } else if (!hasHomogeneousProductionUnit) {
      keyInsights.push(
        `Catatan Satuan Produksi: Satuan output fisik antar-perusahaan berbeda atau multi-produk (${distinctProdUnits.join(", ") || "tidak seragam"}), sehingga pembandingan langsung difokuskan pada Revenue, Headcount, dan Revenue/HC.`
      );
    }

    if (medRev !== null && medHc !== null && targetEntity.latest.revenueTriliun !== null) {
      keyInsights.push(
        `Skala Bisnis & Organisasi (FY${latestYear}): Revenue ${targetBu.displayName} ${targetEntity.latest.revenueFormatted} (${peerStats.targetVsMedianPct.revenue ?? "-"} vs median peer Rp${idDec2.format(medRev)} T) dengan skala ${targetEntity.latest.headcountFormatted} (${peerStats.targetVsMedianPct.headcount ?? "-"} vs median peer ${formatHeadcount(medHc)}).`
      );
    }

    if (comparisonYears.length >= 2) {
      const revDelta = targetEntity.threeYearChanges.revenuePct ?? "-";
      const prodDelta = targetEntity.threeYearChanges.productionPct ?? "-";
      const hcDelta = targetEntity.threeYearChanges.headcountPct ?? "-";
      keyInsights.push(
        `Tren 3 Tahun (FY${comparisonYears[0]}–FY${latestYear}): ${targetBu.displayName} mencatat perubahan Revenue ${revDelta}, Production ${prodDelta}, dan Headcount ${hcDelta}. Seluruh tren kompetitor berasal dari Laporan Tahunan teraudit (IDX).`
      );
    }
  } else if (resolvedMode === "INTERNAL_PEERS_ONLY") {
    keyInsights.push(
      `Belum terdapat data kompetitor eksternal terverifikasi untuk industri ${targetIndustry} di tabel competitor_benchmarks. Sesuai aturan anti-halusinasi, LANTIP tidak membuat angka asumsi dan menampilkan perbandingan internal antar-BU pada industri ${targetIndustry}.`
    );
  } else {
    keyInsights.push(
      `Belum terdapat data kompetitor eksternal terverifikasi maupun sibling BU lain untuk industri ${targetIndustry}. SWP Sr Expert dapat menambahkan data laporan tahunan kompetitor terverifikasi melalui endpoint POST /api/swp/competitors.`
    );
  }

  // Verified Source & Year Attribution List
  const sources: CompetitorSourceCitation[] = entities.map((e) => ({
    companyCode: e.code,
    companyName: e.name,
    ticker: e.ticker,
    yearsCovered:
      e.history.length > 1
        ? `FY${e.history[0].fiscalYear}–FY${e.history[e.history.length - 1].fiscalYear}`
        : `FY${e.latestYear}`,
    sourceName: e.latest.sourceName,
    sourceUrl: e.latest.sourceUrl,
    filingDate: e.latest.filingDate,
    currencyAndScopeNote: `${e.latest.revenueOriginalText} • Scope HC: ${e.headcountScope}`,
    dataStatus:
      e.isTargetBu || e.isInternalPeer ? "INTERNAL_DUMMY" : "VERIFIED_PUBLIC_FILING",
  }));

  const governanceNotes: string[] = [
    `Rule 3 (Same-Industry Only): Seluruh benchmark dikunci khusus pada industri ${targetIndustry}.`,
    "Rule 4 Clarity: KPI produktivitas resmi SWP adalah Revenue per Headcount (Rp miliar/HC); metrik Production/HC ditampilkan sebagai referensi benchmark operasional semata.",
    `Status Data & Periode: Data ${targetBu.displayName} berstatus DATA DUMMY internal, sedangkan data kompetitor berasal dari Laporan Tahunan / IDX teraudit (FY${comparisonYears[0]}–FY${latestYear}). Kurs konversi USD/IDR (jika perusahaan melapor dalam USD) menggunakan rata-rata tahunan resmi Bank Indonesia / World Bank.`,
    "Cakupan Karyawan: Bandingkan Revenue/HC dan Production/HC secara hati-hati karena perbedaan struktur karyawan tetap vs tenaga kerja kontraktor (outsourcing) antar-perusahaan. Keputusan MPP memerlukan review SWP Sr Expert & persetujuan OE Division Head.",
  ];

  const externalPeersCount = entities.filter((e) => !e.isTargetBu && !e.isInternalPeer).length;
  const benchmark: CompetitorBenchmarkSpec = {
    id: `bench-${targetBu.buCode.toLowerCase()}-${Date.now()}`,
    title:
      externalPeersCount > 0
        ? `Competitor Benchmark (${targetIndustry}): ${targetBu.displayName} vs ${externalPeersCount} Perusahaan Pembanding`
        : `Industry Benchmark (${targetIndustry}): ${targetBu.displayName}`,
    subtitle: `Periode Historis FY${comparisonYears[0]}–FY${latestYear} • Revenue, Production, Headcount, Revenue/HC & Production/HC`,
    outlookIndustry: targetIndustry,
    comparisonYears,
    latestYear,
    productionUnit,
    productionPerHcUnit,
    hasHomogeneousProductionUnit,
    targetBuCode: targetBu.buCode,
    targetBuName: targetBu.displayName,
    targetLatestInternal2026Note,
    mode: resolvedMode,
    entities,
    peerStats,
    keyInsights,
    sources,
    governanceNotes,
  };

  const chart = buildBenchmarkExportChartSpec(benchmark, "revenue_per_hc");

  return {
    found: true,
    benchmark,
    chart,
    suggestedQuestions: [
      {
        label: `1-Slide Business Overview (${targetBu.displayName})`,
        prompt: `Buatkan dalam 1 slide PPT dengan Judul Business Overview 4 chart terpisah Production, Revenue, Headcount & Productivity ${targetBu.displayName} 2024–2026.`,
      },
      {
        label: `Prospek ${targetIndustry} 2027–2029`,
        prompt: `Lantip, prospek industri ${targetIndustry} 2027–2029 seperti apa untuk workforce kita?`,
      },
      {
        label: `AI Macro Forecast ${targetBu.displayName}`,
        prompt: `Prediksi Revenue per HC, Revenue, dan simulasi HC ${targetBu.displayName} 2027–2029 berdasarkan data ekonomi global IMF dan World Bank.`,
      },
    ],
  };
}

export async function listCompetitorBenchmarks(
  db: AppDatabase,
  filters?: { industry?: string; companyCode?: string }
) {
  const conditions = [];
  if (filters?.industry) {
    conditions.push(eq(competitorBenchmarks.outlookIndustry, filters.industry));
  }
  if (filters?.companyCode) {
    conditions.push(eq(competitorBenchmarks.companyCode, filters.companyCode.toUpperCase()));
  }

  const rows = await db
    .select()
    .from(competitorBenchmarks)
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(
      asc(competitorBenchmarks.outlookIndustry),
      asc(competitorBenchmarks.companyCode),
      asc(competitorBenchmarks.fiscalYear)
    );

  return {
    totalRecords: rows.length,
    industriesCovered: Array.from(new Set(rows.map((r) => r.outlookIndustry))),
    companies: Array.from(
      new Map(
        rows.map((r) => [
          r.companyCode,
          {
            companyCode: r.companyCode,
            companyName: r.companyName,
            ticker: r.ticker,
            outlookIndustry: r.outlookIndustry,
            sourceUrl: r.sourceUrl,
          },
        ])
      ).values()
    ),
    records: rows,
  };
}

export async function upsertCompetitorBenchmark(
  db: AppDatabase,
  payload: {
    companyCode: string;
    companyName: string;
    ticker: string;
    outlookIndustry: string;
    country?: string;
    fiscalYear: number;
    revenueIdr: number | null;
    revenueOriginalText: string;
    productionValue: number | null;
    productionUnit: string | null;
    productionMetricLabel?: string | null;
    headcount: number | null;
    headcountScope?: string;
    sourceName: string;
    sourceUrl: string;
    filingDate: string;
    notes?: string | null;
    verificationStatus?: string;
  }
) {
  const code = payload.companyCode.trim().toUpperCase();
  const [record] = await db
    .insert(competitorBenchmarks)
    .values({
      companyCode: code,
      companyName: payload.companyName.trim(),
      ticker: payload.ticker.trim(),
      outlookIndustry: payload.outlookIndustry.trim(),
      country: payload.country?.trim() || "Indonesia",
      fiscalYear: payload.fiscalYear,
      revenueIdr: payload.revenueIdr !== null ? payload.revenueIdr.toFixed(2) : null,
      revenueOriginalText: payload.revenueOriginalText.trim(),
      productionValue: payload.productionValue !== null ? payload.productionValue.toFixed(4) : null,
      productionUnit: payload.productionUnit?.trim() || null,
      productionMetricLabel: payload.productionMetricLabel?.trim() || null,
      headcount: payload.headcount,
      headcountScope: payload.headcountScope?.trim() || "Consolidated Employees",
      sourceName: payload.sourceName.trim(),
      sourceUrl: payload.sourceUrl.trim(),
      filingDate: payload.filingDate.trim(),
      notes: payload.notes?.trim() || null,
      verificationStatus: payload.verificationStatus?.trim() || "VERIFIED_PUBLIC_FILING",
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [competitorBenchmarks.companyCode, competitorBenchmarks.fiscalYear],
      set: {
        companyName: payload.companyName.trim(),
        ticker: payload.ticker.trim(),
        outlookIndustry: payload.outlookIndustry.trim(),
        revenueIdr: payload.revenueIdr !== null ? payload.revenueIdr.toFixed(2) : null,
        revenueOriginalText: payload.revenueOriginalText.trim(),
        productionValue: payload.productionValue !== null ? payload.productionValue.toFixed(4) : null,
        productionUnit: payload.productionUnit?.trim() || null,
        productionMetricLabel: payload.productionMetricLabel?.trim() || null,
        headcount: payload.headcount,
        headcountScope: payload.headcountScope?.trim() || "Consolidated Employees",
        sourceName: payload.sourceName.trim(),
        sourceUrl: payload.sourceUrl.trim(),
        filingDate: payload.filingDate.trim(),
        notes: payload.notes?.trim() || null,
        verificationStatus: payload.verificationStatus?.trim() || "VERIFIED_PUBLIC_FILING",
        updatedAt: new Date(),
      },
    })
    .returning();

  return record;
}
