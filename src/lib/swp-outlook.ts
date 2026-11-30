import { and, asc, eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import {
  businessUnits,
  industryOutlookSources,
  swpAnnualMetrics,
  type OutlookMacroSignals,
  type OutlookWorkforceImplications,
} from "@/db/schema";
import {
  APPROVED_OUTLOOK_INDUSTRIES,
  APPROVED_PUBLISHER_DOMAINS,
  VERIFIED_OUTLOOK_SEEDS,
  type ApprovedOutlookIndustry,
} from "./outlook-seed";
import {
  computeProductivityMiliar,
  formatPercentChange,
  formatProductivityMiliar,
  formatRevenueIdr,
} from "./format";
import type { IndustryOutlookSpec, OutlookScenario, SuggestedQuestion } from "./types";

const INDUSTRY_ALIASES: Record<string, ApprovedOutlookIndustry> = {
  mining: "Coal Mining",
  "coal mining": "Coal Mining",
  coal: "Coal Mining",
  "batu bara": "Coal Mining",
  batubara: "Coal Mining",
  pertambangan: "Coal Mining",
  nickel: "Nickel",
  nikel: "Nickel",
  banking: "Banking",
  bank: "Banking",
  perbankan: "Banking",
  "financial services": "Banking",
  insurance: "Insurance",
  asuransi: "Insurance",
  petrochemical: "Petrochemical",
  petrokimia: "Petrochemical",
  "renewable energy": "Renewable Energy",
  renewable: "Renewable Energy",
  renewables: "Renewable Energy",
  ebt: "Renewable Energy",
  "energi terbarukan": "Renewable Energy",
  solar: "Renewable Energy",
  trading: "Trading",
  perdagangan: "Trading",
  education: "Education",
  pendidikan: "Education",
  politeknik: "Education",
  kampus: "Education",
};

export function resolveOutlookIndustryName(input: string): ApprovedOutlookIndustry | null {
  const q = input.trim().toLowerCase();
  if (!q) return null;
  if (INDUSTRY_ALIASES[q]) return INDUSTRY_ALIASES[q];
  for (const ind of APPROVED_OUTLOOK_INDUSTRIES) {
    if (ind.toLowerCase() === q || ind.toLowerCase().includes(q) || q.includes(ind.toLowerCase())) {
      return ind;
    }
  }
  for (const [alias, target] of Object.entries(INDUSTRY_ALIASES)) {
    if (q.includes(alias)) return target;
  }
  return null;
}

export function validateApprovedSourceUrl(url: string): { valid: boolean; reason?: string; host?: string } {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") {
      return { valid: false, reason: "Source URL harus menggunakan HTTPS." };
    }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const allowed = APPROVED_PUBLISHER_DOMAINS.some(
      (domain) => host === domain || host.endsWith(`.${domain}`)
    );
    if (!allowed) {
      return {
        valid: false,
        host,
        reason: `Domain "${host}" belum termasuk daftar domain resmi yang disetujui (${APPROVED_PUBLISHER_DOMAINS.slice(0, 6).join(", ")}, dll.).`,
      };
    }
    return { valid: true, host };
  } catch {
    return { valid: false, reason: "Format URL tidak valid." };
  }
}

let outlookSeedPromise: Promise<void> | null = null;

export async function ensureOutlookSourcesSeeded(db: AppDatabase): Promise<void> {
  if (outlookSeedPromise) return outlookSeedPromise;
  outlookSeedPromise = (async () => {
    const existing = await db
      .select({ id: industryOutlookSources.id })
      .from(industryOutlookSources)
      .limit(1);
    if (existing.length === 0) {
      await seedVerifiedOutlookSources(db);
    }
  })().catch((err) => {
    outlookSeedPromise = null;
    throw err;
  });
  return outlookSeedPromise;
}

export async function seedVerifiedOutlookSources(db: AppDatabase): Promise<number> {
  let count = 0;
  for (const seed of VERIFIED_OUTLOOK_SEEDS) {
    await db
      .insert(industryOutlookSources)
      .values({
        sourceCode: seed.sourceCode,
        outlookIndustry: seed.outlookIndustry,
        publisher: seed.publisher,
        publisherCategory: seed.publisherCategory,
        reportTitle: seed.reportTitle,
        publicationDate: seed.publicationDate,
        sourceUrl: seed.sourceUrl,
        outlookHorizon: seed.outlookHorizon,
        verificationStatus: "VERIFIED_APPROVED",
        macroSignals: seed.macroSignals,
        workforceImplications: seed.workforceImplications,
        uncertaintyNotes: seed.uncertaintyNotes,
      })
      .onConflictDoUpdate({
        target: industryOutlookSources.sourceCode,
        set: {
          outlookIndustry: seed.outlookIndustry,
          publisher: seed.publisher,
          publisherCategory: seed.publisherCategory,
          reportTitle: seed.reportTitle,
          publicationDate: seed.publicationDate,
          sourceUrl: seed.sourceUrl,
          outlookHorizon: seed.outlookHorizon,
          macroSignals: seed.macroSignals,
          workforceImplications: seed.workforceImplications,
          uncertaintyNotes: seed.uncertaintyNotes,
          updatedAt: new Date(),
        },
      });
    count++;
  }
  return count;
}

function buildFallbackScenarios(industry: string): OutlookScenario[] {
  return [
    {
      name: "Base",
      macroAssumption: `Pertumbuhan permintaan dan kondisi regulasi sektor ${industry} berjalan stabil mengikuti tren historis tanpa kejutan struktural besar.`,
      workforceImplication:
        "Pertahankan disiplin kapasitas inti dan fokus pada peningkatan produktivitas melalui proses kerja & digitalisasi bertahap.",
      capabilityFocus: "Upskilling kapabilitas inti digital, analitik operasional, dan manajemen kinerja.",
    },
    {
      name: "Upside",
      macroAssumption: `Permintaan pasar atau harga/volume sektor ${industry} tumbuh lebih cepat dari ekspektasi dengan dukungan investasi/ekspansi kapasitas.`,
      workforceImplication:
        "Gunakan porsi tenaga kerja variabel/proyek untuk menyerap lonjakan permintaan awal sebelum mengunci komitmen fixed HC jangka panjang.",
      capabilityFocus: "Kesiapan talent pipeline untuk peran spesialis kritis, manajemen proyek, dan skalabilitas operasi.",
    },
    {
      name: "Downside",
      macroAssumption: `Terjadi moderasi permintaan, tekanan margin, atau pengetatan regulasi/biaya di sektor ${industry}.`,
      workforceImplication:
        "Prioritaskan efisiensi non-HC, redeployment/reskilling internal, serta evaluasi natural attrition sebelum opsi struktural dibahas bersama SWP Sr Expert.",
      capabilityFocus: "Multi-skilling, efisiensi biaya operasional, manajemen risiko, dan kepatuhan regulasi.",
    },
  ];
}

function buildOutlookSuggestedQuestions(primaryBuDisplayName: string, industry: string): SuggestedQuestion[] {
  // Directly aligned with Slide 5: "SUGGESTED NEXT QUESTIONS • TAMPIL OTOMATIS DI CHAT"
  return [
    {
      label: `Lihat tren HC 3 tahun (${primaryBuDisplayName})`,
      prompt: `Tampilkan chart HC ${primaryBuDisplayName} 3 tahun terakhir.`,
    },
    {
      label: `Chart Revenue/HC`,
      prompt: `Bandingkan Revenue per HC ${primaryBuDisplayName} 2024 sampai 2026.`,
    },
    {
      label: `Tren Revenue vs HC`,
      prompt: `Tampilkan tren Revenue vs HC ${primaryBuDisplayName} dari 2020 sampai 2026.`,
    },
    {
      label: `Waterfall (jika data)`,
      prompt: `Tampilkan HC waterfall IN-OUT ${primaryBuDisplayName} periode 2024 sampai 2026.`,
    },
    {
      label: `Apa risiko capability?`,
      prompt: `Apa saja risiko capability dan prioritas upskilling utama untuk industri ${industry} (${primaryBuDisplayName}) pada 2027–2029?`,
    },
  ];
}

export async function getIndustryOutlookData(
  db: AppDatabase,
  params: {
    industryQuery?: string;
    buQuery?: string;
    horizon?: string;
  }
): Promise<{
  found: boolean;
  error?: string;
  availableIndustries?: readonly string[];
  outlook?: IndustryOutlookSpec;
  suggestedQuestions?: SuggestedQuestion[];
}> {
  const horizon = params.horizon?.trim() || "2027–2029";
  let resolvedIndustry: ApprovedOutlookIndustry | null = null;

  // 1. Resolve via industryQuery or buQuery
  if (params.industryQuery) {
    resolvedIndustry = resolveOutlookIndustryName(params.industryQuery);
  }

  const allBus = await db.select().from(businessUnits).orderBy(asc(businessUnits.id));

  if (!resolvedIndustry && params.buQuery) {
    const q = params.buQuery.trim().toLowerCase();
    const matchedBu = allBus.find((bu) => {
      const aliases = Array.isArray(bu.aliases) ? bu.aliases : [];
      return (
        bu.buCode.toLowerCase() === q ||
        bu.name.toLowerCase() === q ||
        bu.displayName.toLowerCase() === q ||
        aliases.some((a) => a.toLowerCase() === q) ||
        bu.displayName.toLowerCase().includes(q)
      );
    });
    if (matchedBu) {
      resolvedIndustry = resolveOutlookIndustryName(matchedBu.outlookIndustry);
    }
  }

  if (!resolvedIndustry) {
    return {
      found: false,
      error: `Industri atau Business Unit "${params.industryQuery ?? params.buQuery ?? ""}" belum dikenali dalam 8 pemetaan industri SWP.`,
      availableIndustries: APPROVED_OUTLOOK_INDUSTRIES,
    };
  }

  // 2. Fetch mapped Business Units + their actual FY2024–FY2026 internal metrics from PostgreSQL
  const mappedBus = allBus.filter(
    (b) => b.outlookIndustry.toLowerCase() === resolvedIndustry!.toLowerCase()
  );
  const allMetrics = await db.select().from(swpAnnualMetrics).orderBy(asc(swpAnnualMetrics.fiscalYear));

  const mappedBuSummaries = mappedBus.map((bu) => {
    const buMetrics = allMetrics.filter((m) => m.businessUnitId === bu.id);
    const m2024 = buMetrics.find((m) => m.fiscalYear === 2024);
    const m2026 = buMetrics.find((m) => m.fiscalYear === 2026);
    const rev2026 = m2026?.revenueIdr ? Number(m2026.revenueIdr) : null;
    const rev2024 = m2024?.revenueIdr ? Number(m2024.revenueIdr) : null;
    const prod2026 = computeProductivityMiliar(rev2026, m2026?.headcount ?? null);
    const prod2024 = computeProductivityMiliar(rev2024, m2024?.headcount ?? null);

    return {
      buCode: bu.buCode,
      displayName: bu.displayName,
      industry: bu.industry,
      hc2026: m2026?.headcount ?? null,
      revenue2026Formatted: formatRevenueIdr(rev2026),
      productivity2026Formatted: formatProductivityMiliar(prod2026),
      hc3YrDelta:
        m2024?.headcount !== null &&
        m2024?.headcount !== undefined &&
        m2026?.headcount !== null &&
        m2026?.headcount !== undefined
          ? m2026.headcount - m2024.headcount
          : null,
      prod3YrPctChange: formatPercentChange(prod2024, prod2026),
    };
  });

  // 3. Query VERIFIED_APPROVED sources in PostgreSQL for this industry
  const verifiedRows = await db
    .select()
    .from(industryOutlookSources)
    .where(
      and(
        eq(industryOutlookSources.outlookIndustry, resolvedIndustry),
        eq(industryOutlookSources.verificationStatus, "VERIFIED_APPROVED")
      )
    )
    .orderBy(asc(industryOutlookSources.id));

  const primaryBuName = mappedBuSummaries[0]?.displayName ?? "Bunga Batu Bara";
  const governanceDisclaimer =
    "Industry outlook merupakan lapisan diskusi berbasis bukti. Tren makro saja TIDAK dapat mengkuantifikasi target rekrutmen, pengurangan HC, atau target produktivitas secara otomatis — seluruh keputusan SWP memerlukan review SWP Sr Expert dan persetujuan OE Division Head.";

  // Case B: NO verified approved sources currently active -> Slide 5 honest fallback!
  if (verifiedRows.length === 0) {
    const spec: IndustryOutlookSpec = {
      outlookIndustry: resolvedIndustry,
      requestedHorizon: horizon,
      mode: "SCENARIO_ONLY_NO_VERIFIED_SOURCE",
      mappedBusinessUnits: mappedBuSummaries,
      citations: [],
      swpWorkforceLens: {
        capacity:
          "Karena belum ada sumber eksternal terverifikasi yang aktif, perencanaan kapasitas harus disusun berbasis skenario (Base/Upside/Downside) dikaitkan dengan tren baseline internal BU.",
        fixedVsVariable:
          "Pertahankan fleksibilitas komposisi fixed vs. variable workforce hingga asumsi makro diverifikasi oleh sumber resmi.",
        productivityLens:
          "Gunakan tren Revenue/HC historis internal BU (2020–2026) sebagai jangkar diskusi, tanpa menetapkan target kuantitatif dari asumsi makro yang belum terverifikasi.",
        capabilityRisks: [
          "Risiko keterlambatan antisipasi perubahan regulasi/teknologi jika pemantauan sumber resmi belum diperbarui",
          "Prioritaskan kapabilitas adaptif (analitik data, efisiensi proses, kepatuhan) lintas skenario",
        ],
      },
      scenarios: buildFallbackScenarios(resolvedIndustry),
      sourceLimitationNotice: `Belum terdapat sumber eksternal terkini yang terverifikasi (VERIFIED_APPROVED) di database untuk industri ${resolvedIndustry} pada horizon ${horizon}. Sesuai tata kelola LANTIP (Slide 5), LANTIP tidak mengarang forecast atau URL — berikut adalah skenario diskusi kualitatif berbasis baseline BU.`,
      uncertaintyStatement:
        "Tingkat ketidakpastian tinggi karena ketiadaan publikasi eksternal terverifikasi di repositori saat ini. Tambahkan laporan resmi IMF/World Bank/OECD/IEA/regulator melalui panel Data & Charts → Industry Outlook.",
      governanceDisclaimer,
    };

    return {
      found: true,
      outlook: spec,
      suggestedQuestions: buildOutlookSuggestedQuestions(primaryBuName, resolvedIndustry),
    };
  }

  // Case A: Verified approved sources exist -> synthesize strictly from verified DB rows
  const primary = verifiedRows[0];
  const combinedRisks = Array.from(
    new Set(verifiedRows.flatMap((r) => r.macroSignals.keyRisks ?? []))
  );
  const combinedCapRisks = Array.from(
    new Set(verifiedRows.flatMap((r) => r.workforceImplications.capabilityRisks ?? []))
  );
  const combinedUncertainty = verifiedRows
    .map((r) => `[${r.publisher}, ${r.publicationDate}]: ${r.uncertaintyNotes}`)
    .join(" ");

  const spec: IndustryOutlookSpec = {
    outlookIndustry: resolvedIndustry,
    requestedHorizon: horizon,
    mode: "VERIFIED_CITED",
    mappedBusinessUnits: mappedBuSummaries,
    citations: verifiedRows.map((r) => ({
      sourceCode: r.sourceCode,
      publisher: r.publisher,
      publisherCategory: r.publisherCategory,
      reportTitle: r.reportTitle,
      publicationDate: r.publicationDate,
      sourceUrl: r.sourceUrl,
      outlookHorizon: r.outlookHorizon,
      uncertaintyNotes: r.uncertaintyNotes,
    })),
    macroDrivers: {
      demand: primary.macroSignals.demand,
      pricingOrCommodity: primary.macroSignals.pricingOrCommodity,
      regulation: primary.macroSignals.regulation,
      technology: primary.macroSignals.technology,
      keyRisks: combinedRisks,
    },
    swpWorkforceLens: {
      capacity: primary.workforceImplications.capacity,
      fixedVsVariable: primary.workforceImplications.fixedVsVariable,
      productivityLens: primary.workforceImplications.productivityLens,
      capabilityRisks: combinedCapRisks,
    },
    uncertaintyStatement: combinedUncertainty,
    governanceDisclaimer,
  };

  return {
    found: true,
    outlook: spec,
    suggestedQuestions: buildOutlookSuggestedQuestions(primaryBuName, resolvedIndustry),
  };
}

export async function listAllOutlookSources(db: AppDatabase) {
  const rows = await db
    .select()
    .from(industryOutlookSources)
    .orderBy(asc(industryOutlookSources.outlookIndustry), asc(industryOutlookSources.id));

  return {
    industries: APPROVED_OUTLOOK_INDUSTRIES,
    approvedDomains: APPROVED_PUBLISHER_DOMAINS,
    sources: rows,
  };
}

export async function createOrUpdateOutlookSource(
  db: AppDatabase,
  input: {
    sourceCode: string;
    outlookIndustry: string;
    publisher: string;
    publisherCategory: "MULTILATERAL" | "ENERGY_AGENCY" | "REGULATOR" | "INDUSTRY_RESEARCH";
    reportTitle: string;
    publicationDate: string;
    sourceUrl: string;
    outlookHorizon: string;
    verificationStatus?: "VERIFIED_APPROVED" | "PENDING_REVIEW" | "ARCHIVED";
    macroSignals: OutlookMacroSignals;
    workforceImplications: OutlookWorkforceImplications;
    uncertaintyNotes: string;
  }
) {
  const resolved = resolveOutlookIndustryName(input.outlookIndustry);
  if (!resolved) {
    throw new Error(
      `outlookIndustry "${input.outlookIndustry}" tidak valid. Pilih salah satu dari 8 industri SWP.`
    );
  }

  const urlCheck = validateApprovedSourceUrl(input.sourceUrl);
  if (!urlCheck.valid) {
    throw new Error(urlCheck.reason ?? "Source URL tidak disetujui.");
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.publicationDate)) {
    throw new Error("publicationDate wajib berformat YYYY-MM-DD.");
  }

  const [saved] = await db
    .insert(industryOutlookSources)
    .values({
      sourceCode: input.sourceCode.trim().toUpperCase(),
      outlookIndustry: resolved,
      publisher: input.publisher.trim(),
      publisherCategory: input.publisherCategory,
      reportTitle: input.reportTitle.trim(),
      publicationDate: input.publicationDate,
      sourceUrl: input.sourceUrl.trim(),
      outlookHorizon: input.outlookHorizon.trim(),
      verificationStatus: input.verificationStatus ?? "VERIFIED_APPROVED",
      macroSignals: input.macroSignals,
      workforceImplications: input.workforceImplications,
      uncertaintyNotes: input.uncertaintyNotes.trim(),
    })
    .onConflictDoUpdate({
      target: industryOutlookSources.sourceCode,
      set: {
        outlookIndustry: resolved,
        publisher: input.publisher.trim(),
        publisherCategory: input.publisherCategory,
        reportTitle: input.reportTitle.trim(),
        publicationDate: input.publicationDate,
        sourceUrl: input.sourceUrl.trim(),
        outlookHorizon: input.outlookHorizon.trim(),
        verificationStatus: input.verificationStatus ?? "VERIFIED_APPROVED",
        macroSignals: input.macroSignals,
        workforceImplications: input.workforceImplications,
        uncertaintyNotes: input.uncertaintyNotes.trim(),
        updatedAt: new Date(),
      },
    })
    .returning();

  return saved;
}

export async function setOutlookSourceStatus(
  db: AppDatabase,
  sourceCode: string,
  status: "VERIFIED_APPROVED" | "PENDING_REVIEW" | "ARCHIVED"
) {
  const [updated] = await db
    .update(industryOutlookSources)
    .set({ verificationStatus: status, updatedAt: new Date() })
    .where(eq(industryOutlookSources.sourceCode, sourceCode))
    .returning();
  return updated ?? null;
}
