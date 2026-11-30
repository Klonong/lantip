"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  Archive,
  Building2,
  CheckCircle2,
  Database,
  ExternalLink,
  Filter,
  Globe2,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  X,
} from "lucide-react";
import { SwpChartCardLazy } from "./SwpChartCardLazy";
import { IndustryOutlookCard } from "./IndustryOutlookCard";
import type { BusinessUnitInfo, IndustryOutlookSpec, SwpChartSpec } from "@/lib/types";
import type { SwpMacroForecastResult } from "@/lib/swp-forecast";
import type { GlobalEconomicSourceCatalogItem } from "@/lib/global-economy";

interface EconomyDashboardData {
  totalRecords: number;
  lastSyncedAt: string;
  highlights: {
    indonesiaGdp2027_2029Avg: number | null;
    worldGdp2027_2029Avg: number | null;
    chinaGdp2027_2029Avg: number | null;
    indiaGdp2027_2029Avg: number | null;
    indonesiaCpi2027_2029Avg: number | null;
    worldCpi2027_2029Avg: number | null;
    indonesiaUnemployment2027_2029Avg: number | null;
    latestUsdIdr: { fiscalYear: number; value: number } | null;
    latestLendingRate: { fiscalYear: number; value: number } | null;
  };
  imfForecastMatrix: Array<{
    year: number;
    isForecast: boolean;
    idnGdp: number | null;
    worldGdp: number | null;
    chnGdp: number | null;
    indGdp: number | null;
    idnCpi: number | null;
    worldCpi: number | null;
  }>;
  sources: GlobalEconomicSourceCatalogItem[];
}

interface OverviewData {
  businessUnits: BusinessUnitInfo[];
  availableYears: number[];
  latestSummary2026: {
    fiscalYear: number;
    totalHeadcount: number;
    totalHeadcountFormatted: string;
    totalRevenueFormatted: string;
    groupProductivityFormatted: string;
    datasetStatus: string;
  };
  hcMovementsCount: number;
  hcWaterfallReady: boolean;
  activeBatch: {
    batchCode: string;
    sourceName: string;
    dataStatus: string;
    cutOffLabel: string;
    importedAt: string;
  } | null;
  metricRules: Array<{
    ruleCode: string;
    category: string;
    title: string;
    description: string;
  }>;
  buSnapshot2026: Array<{
    buCode: string;
    displayName: string;
    industry: string;
    outlookIndustry: string;
    headcount: number | null;
    revenueFormatted: string;
    productivityFormatted: string;
  }>;
}

interface HealthData {
  database?: {
    driver: string;
    label: string;
    businessUnitsCount: number;
    hcMovementsCount: number;
    hcWaterfallReady: boolean;
  };
  llm?: {
    provider: string;
    model: string;
    configured: boolean;
    promptVersion: string;
  };
  security?: {
    adminAuthMode: "enforced" | "dev-open";
    chatRateLimitPerMin: number;
  };
}

interface SwpDataDrawerProps {
  open: boolean;
  onClose: () => void;
  onAskPrompt: (prompt: string) => void;
  health: HealthData | null;
  onDataUpdated: () => void;
}

export function SwpDataDrawer({
  open,
  onClose,
  onAskPrompt,
  health,
  onDataUpdated,
}: SwpDataDrawerProps) {
  const [tab, setTab] = useState<"portfolio" | "explorer" | "outlook" | "economy" | "database">("portfolio");
  const [overview, setOverview] = useState<OverviewData | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);

  // Global Economy & AI Macro Forecast state
  const [economyDashboard, setEconomyDashboard] = useState<EconomyDashboardData | null>(null);
  const [forecastBu, setForecastBu] = useState("BUNGA BATU BARA");
  const [forecastMetric, setForecastMetric] = useState<"productivity" | "revenue" | "headcount">(
    "productivity"
  );
  const [forecastResult, setForecastResult] = useState<SwpMacroForecastResult | null>(null);
  const [loadingEconomy, setLoadingEconomy] = useState(false);
  const [syncingEconomy, setSyncingEconomy] = useState(false);
  const [economySyncNote, setEconomySyncNote] = useState<{ ok: boolean; text: string } | null>(null);

  // P2 Industry Outlook Manager state
  const [outlookIndustries, setOutlookIndustries] = useState<string[]>([]);
  const [selectedOutlookIndustry, setSelectedOutlookIndustry] = useState("Coal Mining");
  const [outlookSpec, setOutlookSpec] = useState<IndustryOutlookSpec | null>(null);
  const [outlookSources, setOutlookSources] = useState<
    Array<{
      sourceCode: string;
      outlookIndustry: string;
      publisher: string;
      reportTitle: string;
      publicationDate: string;
      sourceUrl: string;
      outlookHorizon: string;
      verificationStatus: "VERIFIED_APPROVED" | "PENDING_REVIEW" | "ARCHIVED";
    }>
  >([]);
  const [loadingOutlook, setLoadingOutlook] = useState(false);
  const [outlookActionError, setOutlookActionError] = useState<string | null>(null);
  // Held strictly in React memory (never persisted to storage) when ADMIN_API_KEY is enforced
  const [sessionAdminKey, setSessionAdminKey] = useState("");

  // Interactive P1 + Phase 4 Explorer state
  const [explorerMode, setExplorerMode] = useState<
    "trend" | "compare" | "small_multiples" | "portfolio_scatter" | "waterfall"
  >("trend");
  const [selectedBu, setSelectedBu] = useState("BUNGA BATU BARA");
  const [selectedMetric, setSelectedMetric] = useState<
    "headcount" | "revenue" | "productivity" | "revenue_vs_hc"
  >("productivity");
  const [startYear, setStartYear] = useState(2024);
  const [endYear, setEndYear] = useState(2026);
  const [waterfallBreakdown, setWaterfallBreakdown] = useState(false);
  const [explorerChart, setExplorerChart] = useState<SwpChartSpec | null>(null);
  const [explorerNotice, setExplorerNotice] = useState<string | null>(null);
  const [loadingChart, setLoadingChart] = useState(false);

  const loadOverview = async () => {
    setLoadingOverview(true);
    try {
      const res = await fetch("/api/swp/overview");
      if (res.ok) {
        const data = (await res.json()) as OverviewData;
        setOverview(data);
      }
    } finally {
      setLoadingOverview(false);
    }
  };

  useEffect(() => {
    if (open && !overview) {
      loadOverview();
    }
  }, [open, overview]);

  const loadExplorerChart = async () => {
    setLoadingChart(true);
    setExplorerNotice(null);
    try {
      let url = "";
      if (explorerMode === "trend") {
        url = `/api/swp/overview?mode=trend&bu=${encodeURIComponent(selectedBu)}&metric=${selectedMetric}&startYear=${startYear}&endYear=${endYear}`;
      } else if (explorerMode === "compare") {
        const cmpMetric = selectedMetric === "revenue_vs_hc" ? "productivity" : selectedMetric;
        url = `/api/swp/overview?mode=compare&metric=${cmpMetric}&years=${endYear}`;
      } else if (explorerMode === "small_multiples") {
        const smMetric = selectedMetric === "revenue_vs_hc" ? "productivity" : selectedMetric;
        url = `/api/swp/overview?mode=small_multiples&metric=${smMetric}&startYear=${Math.min(startYear, endYear)}&endYear=${endYear}`;
      } else if (explorerMode === "portfolio_scatter") {
        url = `/api/swp/overview?mode=portfolio_scatter&year=${endYear}`;
      } else {
        url = `/api/swp/overview?mode=waterfall&bu=${encodeURIComponent(selectedBu)}&startYear=${Math.max(2021, startYear)}&endYear=${endYear}&breakdown=${waterfallBreakdown}`;
      }
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        setExplorerChart(data.chart ?? null);
        if (data.governanceNotice) {
          setExplorerNotice(data.governanceNotice);
        } else if (data.crossIndustryMppWarning) {
          setExplorerNotice(
            "Rule 3 (Cross-Industry Guard): Perbandingan Revenue/HC lintas industri bersifat deskriptif saja dan tidak boleh digunakan langsung untuk menjustifikasi MPP."
          );
        }
      }
    } finally {
      setLoadingChart(false);
    }
  };

  useEffect(() => {
    if (open && tab === "explorer") {
      loadExplorerChart();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, tab, explorerMode, selectedBu, selectedMetric, startYear, endYear, waterfallBreakdown]);

  const loadOutlookTab = async (industryName: string) => {
    setLoadingOutlook(true);
    try {
      const [listRes, indRes] = await Promise.all([
        fetch("/api/swp/outlook"),
        fetch(`/api/swp/outlook?industry=${encodeURIComponent(industryName)}`),
      ]);
      if (listRes.ok) {
        const listData = await listRes.json();
        setOutlookIndustries(listData.industries ?? []);
        setOutlookSources(listData.sources ?? []);
      }
      if (indRes.ok) {
        const indData = await indRes.json();
        setOutlookSpec(indData.outlook ?? null);
      }
    } finally {
      setLoadingOutlook(false);
    }
  };

  useEffect(() => {
    if (open && tab === "outlook") {
      loadOutlookTab(selectedOutlookIndustry);
    }
  }, [open, tab, selectedOutlookIndustry]);

  const loadEconomyTab = async (buName: string, metricName: "productivity" | "revenue" | "headcount") => {
    setLoadingEconomy(true);
    try {
      const [dashRes, fcRes] = await Promise.all([
        fetch("/api/swp/economy"),
        fetch(`/api/swp/economy?bu=${encodeURIComponent(buName)}&metric=${metricName}&horizon=3`),
      ]);
      if (dashRes.ok) {
        setEconomyDashboard((await dashRes.json()) as EconomyDashboardData);
      }
      if (fcRes.ok) {
        setForecastResult((await fcRes.json()) as SwpMacroForecastResult);
      }
    } finally {
      setLoadingEconomy(false);
    }
  };

  useEffect(() => {
    if (open && tab === "economy") {
      loadEconomyTab(forecastBu, forecastMetric);
    }
  }, [open, tab, forecastBu, forecastMetric]);

  const handleLiveEconomySync = async () => {
    setSyncingEconomy(true);
    setEconomySyncNote(null);
    try {
      const res = await fetch("/api/swp/economy", {
        method: "POST",
        headers: buildAdminHeaders(),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        if (data.dashboard) setEconomyDashboard(data.dashboard as EconomyDashboardData);
        setEconomySyncNote({
          ok: Boolean(data.sync?.liveFetchSucceeded),
          text: data.sync?.liveFetchSucceeded
            ? `Sync live berhasil: ${data.sync.imfRowsSynced} titik IMF WEO + ${data.sync.worldBankRowsSynced} titik World Bank WDI diperbarui di PostgreSQL.`
            : `API upstream tidak terjangkau saat ini; menggunakan snapshot resmi tersimpan (${data.sync?.warnings?.[0] ?? "offline"}).`,
        });
        await loadEconomyTab(forecastBu, forecastMetric);
      } else {
        setEconomySyncNote({
          ok: false,
          text: data.error || `Gagal sinkronisasi data ekonomi global (HTTP ${res.status}).`,
        });
      }
    } catch (err) {
      setEconomySyncNote({
        ok: false,
        text: err instanceof Error ? err.message : "Gagal menghubungi endpoint sinkronisasi.",
      });
    } finally {
      setSyncingEconomy(false);
    }
  };

  const buildAdminHeaders = (extra: Record<string, string> = {}): Record<string, string> => {
    const headers: Record<string, string> = { ...extra };
    if (sessionAdminKey.trim()) {
      headers["X-Admin-Api-Key"] = sessionAdminKey.trim();
    }
    return headers;
  };

  const handleToggleOutlookStatus = async (
    sourceCode: string,
    currentStatus: "VERIFIED_APPROVED" | "PENDING_REVIEW" | "ARCHIVED"
  ) => {
    setOutlookActionError(null);
    const nextStatus = currentStatus === "VERIFIED_APPROVED" ? "ARCHIVED" : "VERIFIED_APPROVED";
    try {
      const res = await fetch("/api/swp/outlook", {
        method: "PATCH",
        headers: buildAdminHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ sourceCode, verificationStatus: nextStatus }),
      });
      if (res.ok) {
        await loadOutlookTab(selectedOutlookIndustry);
        onDataUpdated();
      } else {
        const errData = (await res.json().catch(() => ({}))) as { error?: string };
        setOutlookActionError(
          errData.error || `Gagal memperbarui status sumber (HTTP ${res.status}).`
        );
      }
    } catch (err) {
      setOutlookActionError(
        err instanceof Error ? err.message : "Gagal menghubungi server saat mengubah status."
      );
    }
  };

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="swp-drawer-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex h-full w-full max-w-3xl flex-col bg-white shadow-2xl border-l border-slate-200">
        {/* Drawer Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 bg-slate-50/80">
          <div>
            <h2 id="swp-drawer-title" className="text-base font-bold text-slate-900">
              SWP Master Data &amp; Visual Explorer
            </h2>
            <p className="text-xs text-slate-500">
              PostgreSQL Master Store • 10 Business Units • FY2020–FY2026 (DATA DUMMY)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 transition"
            aria-label="Tutup panel SWP Master Data"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        {/* Tabs */}
        <div
          role="tablist"
          aria-label="Navigasi SWP Data Explorer"
          className="flex overflow-x-auto border-b border-slate-200 px-5 bg-white"
        >
          {[
            { id: "portfolio", label: "Portfolio 10 BU", icon: Building2 },
            { id: "explorer", label: "Charts (P1)", icon: Filter },
            { id: "outlook", label: "Industry Outlook (P2)", icon: Globe2 },
            { id: "economy", label: "AI Forecast (IMF/WB)", icon: TrendingUp },
            { id: "database", label: "PostgreSQL & Sync", icon: Database },
          ].map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                id={`swp-tab-${item.id}`}
                aria-selected={active}
                aria-controls={`swp-panel-${item.id}`}
                onClick={() => setTab(item.id as typeof tab)}
                className={`inline-flex shrink-0 items-center gap-1.5 border-b-2 px-4 py-3 text-xs font-semibold focus-visible:outline-2 focus-visible:outline-blue-600 transition ${
                  active
                    ? "border-blue-600 text-blue-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loadingOverview && !overview && (
            <div className="text-sm text-slate-500 py-8 text-center">
              Memuat data dari PostgreSQL...
            </div>
          )}

          {/* TAB 1: PORTFOLIO SNAPSHOT */}
          {tab === "portfolio" && overview && (
            <div
              role="tabpanel"
              id="swp-panel-portfolio"
              aria-labelledby="swp-tab-portfolio"
              className="space-y-5"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wide">
                    Total Headcount FY2026
                  </div>
                  <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                    {overview.latestSummary2026.totalHeadcountFormatted}
                  </div>
                  <div className="mt-1 text-[11px] text-amber-700 font-medium">
                    10 BU • Simulasi Target
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wide">
                    Total Revenue FY2026
                  </div>
                  <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                    {overview.latestSummary2026.totalRevenueFormatted}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">Full IDR Master</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-blue-50/60 p-3.5">
                  <div className="text-[11px] font-medium text-blue-700 uppercase tracking-wide">
                    Group Weighted Rev/HC
                  </div>
                  <div className="mt-1 text-xl font-bold text-blue-900 tabular-nums">
                    {overview.latestSummary2026.groupProductivityFormatted}
                  </div>
                  <div className="mt-1 text-[11px] text-blue-700/80">
                    Total Rev ÷ Total HC
                  </div>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Snapshot FY2026 per Business Unit (Klik untuk tanya LANTIP)
                  </h3>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-xs text-left border-collapse tabular-nums">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <th className="px-3 py-2.5 font-semibold">Business Unit</th>
                        <th className="px-3 py-2.5 font-semibold">Industri (Outlook)</th>
                        <th className="px-3 py-2.5 font-semibold text-right">HC 2026</th>
                        <th className="px-3 py-2.5 font-semibold text-right">Revenue 2026</th>
                        <th className="px-3 py-2.5 font-semibold text-right">Rev / HC</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.buSnapshot2026.map((row) => (
                        <tr
                          key={row.buCode}
                          className="border-b border-slate-100 hover:bg-blue-50/40 transition"
                        >
                          <td className="px-3 py-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                onAskPrompt(
                                  `Berapa productivity ${row.displayName} 2026 dan tampilkan tren Revenue per HC 3 tahun terakhir?`
                                );
                                onClose();
                              }}
                              aria-label={`Tanyakan LANTIP tentang ${row.displayName}`}
                              className="text-left group focus-visible:outline-2 focus-visible:outline-blue-600 rounded"
                            >
                              <div className="font-semibold text-slate-900 group-hover:text-blue-700 group-hover:underline">
                                {row.displayName}
                              </div>
                              <div className="text-[10px] text-slate-400">{row.buCode}</div>
                            </button>
                          </td>
                          <td className="px-3 py-2.5">
                            <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">
                              {row.outlookIndustry}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-right font-medium text-slate-800">
                            {row.headcount?.toLocaleString("id-ID")}
                          </td>
                          <td className="px-3 py-2.5 text-right text-slate-700">
                            {row.revenueFormatted}
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold text-blue-700">
                            {row.productivityFormatted}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: INTERACTIVE P1 CHART EXPLORER */}
          {tab === "explorer" && overview && (
            <div
              role="tabpanel"
              id="swp-panel-explorer"
              aria-labelledby="swp-tab-explorer"
              className="space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Mode Visual
                  </label>
                  <select
                    value={explorerMode}
                    onChange={(e) => {
                      const next = e.target.value as typeof explorerMode;
                      setExplorerMode(next);
                      if (next === "small_multiples") {
                        setStartYear(2020);
                        setEndYear(2026);
                      }
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                  >
                    <option value="trend">Tren 1 BU</option>
                    <option value="compare">Bandingkan 10 BU (Bar)</option>
                    <option value="small_multiples">Small Multiples 10 BU</option>
                    <option value="portfolio_scatter">Peta Posisi (HC vs Rev/HC)</option>
                    <option value="waterfall">HC Waterfall (IN–OUT)</option>
                  </select>
                </div>

                {(explorerMode === "trend" || explorerMode === "waterfall") && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Business Unit
                    </label>
                    <select
                      value={selectedBu}
                      onChange={(e) => setSelectedBu(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                    >
                      {overview.businessUnits.map((bu) => (
                        <option key={bu.buCode} value={bu.name}>
                          {bu.displayName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {explorerMode !== "waterfall" && explorerMode !== "portfolio_scatter" && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Metrik SWP
                    </label>
                    <select
                      value={selectedMetric}
                      onChange={(e) => setSelectedMetric(e.target.value as typeof selectedMetric)}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                    >
                      <option value="productivity">Revenue per HC</option>
                      <option value="headcount">Headcount (HC)</option>
                      <option value="revenue">Revenue (Rp triliun)</option>
                      {explorerMode === "trend" && (
                        <option value="revenue_vs_hc">Revenue vs HC (2-Panel / Index)</option>
                      )}
                    </select>
                  </div>
                )}

                {explorerMode === "waterfall" && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Detail Waterfall
                    </label>
                    <select
                      value={waterfallBreakdown ? "category" : "yearly"}
                      onChange={(e) => setWaterfallBreakdown(e.target.value === "category")}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-800"
                    >
                      <option value="yearly">Ringkasan IN / OUT Tahunan</option>
                      <option value="category">Drill-down Kategori Movement</option>
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    Periode Tahun
                  </label>
                  <div className="flex items-center gap-1.5">
                    {explorerMode !== "compare" && explorerMode !== "portfolio_scatter" && (
                      <select
                        value={startYear}
                        onChange={(e) => setStartYear(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800"
                      >
                        {overview.availableYears.map((y) => (
                          <option key={y} value={y}>
                            {y}
                          </option>
                        ))}
                      </select>
                    )}
                    <select
                      value={endYear}
                      onChange={(e) => setEndYear(Number(e.target.value))}
                      className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800"
                    >
                      {overview.availableYears.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {explorerNotice && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" />
                  <span>{explorerNotice}</span>
                </div>
              )}

              {loadingChart ? (
                <div className="rounded-xl border border-slate-200 p-10 text-center text-xs text-slate-500">
                  Menyiapkan chart dari PostgreSQL...
                </div>
              ) : (
                explorerChart && <SwpChartCardLazy spec={explorerChart} />
              )}
            </div>
          )}

          {/* TAB 3: P2 INDUSTRY OUTLOOK & SOURCE GOVERNANCE */}
          {tab === "outlook" && (
            <div
              role="tabpanel"
              id="swp-panel-outlook"
              aria-labelledby="swp-tab-outlook"
              className="space-y-4"
            >
              {health?.security?.adminAuthMode === "enforced" && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                  <label htmlFor="outlook-admin-key" className="font-semibold text-slate-700">
                    Admin API Key (Sesi Ini):
                  </label>
                  <input
                    id="outlook-admin-key"
                    type="password"
                    value={sessionAdminKey}
                    onChange={(e) => setSessionAdminKey(e.target.value)}
                    placeholder="Diperlukan untuk arsipkan/aktifkan sumber"
                    className="flex-1 min-w-[200px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800"
                  />
                </div>
              )}

              {outlookActionError && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" aria-hidden="true" />
                  <span>{outlookActionError}</span>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    8-Industry Outlook Mapping (2027–2029)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Pilih industri untuk meninjau sumber terverifikasi atau uji mode fallback skenario dengan mengarsipkan sumber.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onAskPrompt(
                      `Lantip, prospek industri ${selectedOutlookIndustry} 2027–2029 seperti apa untuk workforce dan risiko capability kita?`
                    );
                    onClose();
                  }}
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 transition"
                >
                  Tanya LANTIP tentang {selectedOutlookIndustry}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {outlookIndustries.map((ind) => (
                  <button
                    key={ind}
                    type="button"
                    onClick={() => setSelectedOutlookIndustry(ind)}
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      selectedOutlookIndustry === ind
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {ind}
                  </button>
                ))}
              </div>

              {loadingOutlook ? (
                <div className="rounded-xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                  Memuat sumber outlook dari PostgreSQL...
                </div>
              ) : (
                outlookSpec && <IndustryOutlookCard spec={outlookSpec} />
              )}

              {/* Source Governance Table */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Repositori Sumber Eksternal di PostgreSQL ({outlookSources.length} publikasi)
                  </h4>
                </div>
                <div className="space-y-2">
                  {outlookSources
                    .filter((s) => s.outlookIndustry === selectedOutlookIndustry)
                    .map((src) => {
                      const active = src.verificationStatus === "VERIFIED_APPROVED";
                      return (
                        <div
                          key={src.sourceCode}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900">
                              {src.publisher} — {src.reportTitle}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {src.publicationDate} • Horizon: {src.outlookHorizon} •{" "}
                              <a
                                href={src.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-blue-700 hover:underline"
                              >
                                Link <ExternalLink className="h-3 w-3" />
                              </a>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              handleToggleOutlookStatus(src.sourceCode, src.verificationStatus)
                            }
                            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[11px] font-semibold transition ${
                              active
                                ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                                : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"
                            }`}
                          >
                            <Archive className="h-3 w-3" />
                            {active ? "Arsipkan (Uji Fallback)" : "Aktifkan Kembali"}
                          </button>
                        </div>
                      );
                    })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: GLOBAL ECONOMY & AI MACRO FORECAST (IMF WEO + WORLD BANK) */}
          {tab === "economy" && (
            <div
              role="tabpanel"
              id="swp-panel-economy"
              aria-labelledby="swp-tab-economy"
              className="space-y-4"
            >
              {health?.security?.adminAuthMode === "enforced" && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                  <label htmlFor="econ-admin-key" className="font-semibold text-slate-700">
                    Admin API Key (Sesi Ini):
                  </label>
                  <input
                    id="econ-admin-key"
                    type="password"
                    value={sessionAdminKey}
                    onChange={(e) => setSessionAdminKey(e.target.value)}
                    placeholder="Diperlukan untuk Sync Live IMF/World Bank"
                    className="flex-1 min-w-[200px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800"
                  />
                </div>
              )}

              {/* Header + Live Sync Trigger */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-indigo-900">
                    Global Economic Data Feed (IMF WEO + World Bank WDI)
                  </h3>
                  <p className="text-[11px] text-slate-600 mt-0.5">
                    {economyDashboard
                      ? `${economyDashboard.totalRecords} indikator tersimpan di PostgreSQL • Terakhir disinkronkan: ${new Date(economyDashboard.lastSyncedAt).toLocaleString("id-ID")}`
                      : "Memuat indikator ekonomi global..."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleLiveEconomySync}
                  disabled={syncingEconomy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 transition"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncingEconomy ? "animate-spin" : ""}`} />
                  {syncingEconomy ? "Menyinkronkan..." : "Sync Live IMF & World Bank"}
                </button>
              </div>

              {economySyncNote && (
                <div
                  role="status"
                  className={`rounded-lg border px-3 py-2 text-xs ${
                    economySyncNote.ok
                      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                      : "border-amber-200 bg-amber-50 text-amber-900"
                  }`}
                >
                  {economySyncNote.text}
                </div>
              )}

              {/* Macro KPI Strip */}
              {economyDashboard && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-xl border border-slate-200 bg-white p-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      GDP IDN (2027–2029)
                    </div>
                    <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                      {economyDashboard.highlights.indonesiaGdp2027_2029Avg?.toLocaleString("id-ID") ?? "-"}%
                    </div>
                    <div className="text-[10px] text-indigo-700 font-medium">IMF WEO Avg Forecast</div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      GDP Global (2027–2029)
                    </div>
                    <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                      {economyDashboard.highlights.worldGdp2027_2029Avg?.toLocaleString("id-ID") ?? "-"}%
                    </div>
                    <div className="text-[10px] text-slate-500">
                      CHN {economyDashboard.highlights.chinaGdp2027_2029Avg}% • IND {economyDashboard.highlights.indiaGdp2027_2029Avg}%
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      Inflasi CPI IDN
                    </div>
                    <div className="mt-1 text-lg font-bold text-slate-900 tabular-nums">
                      {economyDashboard.highlights.indonesiaCpi2027_2029Avg?.toLocaleString("id-ID") ?? "-"}%
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Global: {economyDashboard.highlights.worldCpi2027_2029Avg}% (IMF WEO)
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-white p-3">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                      USD/IDR &amp; Suku Bunga
                    </div>
                    <div className="mt-1 text-sm font-bold text-slate-900 tabular-nums">
                      Rp{economyDashboard.highlights.latestUsdIdr
                        ? Math.round(economyDashboard.highlights.latestUsdIdr.value).toLocaleString("id-ID")
                        : "-"}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Lending: {economyDashboard.highlights.latestLendingRate?.value ?? "-"}% (World Bank)
                    </div>
                  </div>
                </div>
              )}

              {/* Forecast Simulator Controls */}
              <div className="flex flex-wrap items-end justify-between gap-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex flex-wrap items-end gap-2.5">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Business Unit
                    </label>
                    <select
                      value={forecastBu}
                      onChange={(e) => setForecastBu(e.target.value)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                    >
                      {(overview?.businessUnits ?? []).map((b) => (
                        <option key={b.buCode} value={b.name}>
                          {b.displayName} ({b.outlookIndustry})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-600 mb-1">
                      Metrik Prediksi (2027–2029)
                    </label>
                    <select
                      value={forecastMetric}
                      onChange={(e) =>
                        setForecastMetric(e.target.value as "productivity" | "revenue" | "headcount")
                      }
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800"
                    >
                      <option value="productivity">Revenue per HC (Rp miliar/HC)</option>
                      <option value="revenue">Revenue (Rp triliun)</option>
                      <option value="headcount">Indicative Headcount (HC)</option>
                    </select>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    onAskPrompt(
                      `Prediksi Revenue per HC, Revenue, dan simulasi HC ${forecastBu} 2027–2029 berdasarkan data ekonomi global IMF dan World Bank.`
                    );
                    onClose();
                  }}
                  className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 transition"
                >
                  Analisis di Chat AI
                </button>
              </div>

              {/* Interactive Forecast Fan Chart + Model Transparency Card */}
              {loadingEconomy ? (
                <div className="rounded-xl border border-slate-200 p-8 text-center text-xs text-slate-500">
                  Menjalankan model proyeksi makro deterministik...
                </div>
              ) : (
                forecastResult?.found && (
                  <>
                    {forecastResult.chart && <SwpChartCardLazy spec={forecastResult.chart} />}

                    {forecastResult.modelMetadata && (
                      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">
                            Transparansi Model &amp; Akurasi Backtest
                          </span>
                          <span className="rounded-full bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-800">
                            {forecastResult.modelMetadata.confidenceLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 leading-relaxed">
                          {forecastResult.modelMetadata.profile.rationale}
                        </p>
                        <div className="rounded-lg bg-slate-50 border border-slate-100 p-2.5 font-mono text-[10px] text-slate-700 break-words">
                          {forecastResult.modelMetadata.formulaSummary}
                        </div>
                        {forecastResult.governanceNotice && (
                          <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-950">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-600" />
                            <span>{forecastResult.governanceNotice}</span>
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )
              )}

              {/* Official Global Economic Data Sources Directory */}
              {economyDashboard && (
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Sumber Data Ekonomi Global Resmi (API &amp; Portal)
                  </h4>
                  <div className="space-y-2">
                    {economyDashboard.sources.map((src) => (
                      <div
                        key={src.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs space-y-1"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-bold text-slate-900">
                            {src.provider} — {src.name}
                          </span>
                          <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
                            {src.authRequired}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600">{src.coverage}</p>
                        <div className="text-[11px] text-slate-500">
                          <strong>Indikator:</strong> {src.indicators.join(" • ")}
                        </div>
                        <div className="flex flex-wrap gap-3 pt-1 text-[11px]">
                          <a
                            href={src.portalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold text-blue-700 hover:underline"
                          >
                            Portal Resmi <ExternalLink className="h-3 w-3" />
                          </a>
                          <a
                            href={src.apiEndpoint}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-[10px] text-slate-600 hover:text-blue-700 hover:underline"
                          >
                            API Endpoint <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 5: POSTGRESQL MASTER & ENTERPRISE HRIS/ERP SYNC */}
          {tab === "database" && overview && (
            <div
              role="tabpanel"
              id="swp-panel-database"
              aria-labelledby="swp-tab-database"
              className="space-y-4"
            >
              {health?.security?.adminAuthMode === "enforced" && (
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                  <label htmlFor="db-admin-key" className="font-semibold text-slate-700">
                    Admin API Key (Sesi Ini):
                  </label>
                  <input
                    id="db-admin-key"
                    type="password"
                    value={sessionAdminKey}
                    onChange={(e) => setSessionAdminKey(e.target.value)}
                    placeholder="Diperlukan untuk mutasi governance / HRIS sync"
                    className="flex-1 min-w-[200px] rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-800"
                  />
                </div>
              )}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Database className="h-4 w-4 text-blue-600" />
                    <span className="text-sm font-semibold text-slate-900">
                      Koneksi Database PostgreSQL
                    </span>
                  </div>
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    {health?.database?.label ?? "Connected"}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 pt-1">
                  <div>
                    Active Batch:{" "}
                    <strong className="text-slate-900">
                      {overview.activeBatch?.batchCode ?? "-"}
                    </strong>
                  </div>
                  <div>
                    Sumber:{" "}
                    <strong className="text-slate-900">
                      {overview.activeBatch?.sourceName ?? "-"}
                    </strong>
                  </div>
                  <div>
                    Master Records:{" "}
                    <strong className="text-slate-900">
                      {overview.businessUnits.length} BU × {overview.availableYears.length} Tahun
                    </strong>
                  </div>
                  <div>
                    HC Movement Rows (Waterfall):{" "}
                    <strong className="text-slate-900">
                      {overview.hcMovementsCount} rows{" "}
                      {overview.hcWaterfallReady ? "(Ready)" : "(Belum ada data — tidak dikarang)"}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Enterprise HRIS / ERP PostgreSQL Sync */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    PostgreSQL Master Store &amp; Integrasi HRIS/ERP
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      void loadOverview();
                      onDataUpdated();
                    }}
                    disabled={loadingOverview}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingOverview ? "animate-spin" : ""}`} />
                    Muat Ulang Snapshot DB
                  </button>
                </div>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Seluruh metrik SWP kini berjalan 100% langsung dari PostgreSQL (tabel{" "}
                  <code className="bg-slate-100 px-1 rounded">business_units</code>,{" "}
                  <code className="bg-slate-100 px-1 rounded">swp_annual_metrics</code>,{" "}
                  <code className="bg-slate-100 px-1 rounded">hc_movements</code>,{" "}
                  <code className="bg-slate-100 px-1 rounded">industry_outlook_sources</code>, dan{" "}
                  <code className="bg-slate-100 px-1 rounded">global_economic_indicators</code>).
                  Untuk memperbarui data aktual atau transaksi HC Movement IN–OUT dari HRIS/ERP klien,
                  kirim payload agregat (tanpa PII) melalui{" "}
                  <code className="bg-slate-100 px-1 rounded">POST /api/swp/sync</code> dengan header{" "}
                  <code className="bg-slate-100 px-1 rounded">Idempotency-Key</code>.
                </p>
              </div>

              {/* Governance Rules from DB */}
              <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-blue-600" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    SWP Metric Guide &amp; Governance Rules (dari PostgreSQL)
                  </h3>
                </div>
                <div className="space-y-2">
                  {overview.metricRules
                    .filter((r) => r.category === "RULE" || r.ruleCode === "PRIMARY_KPI" || r.ruleCode === "FORMULA")
                    .map((rule) => (
                      <div
                        key={rule.ruleCode}
                        className="rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 text-xs"
                      >
                        <span className="font-semibold text-slate-900">{rule.title}: </span>
                        <span className="text-slate-600">{rule.description}</span>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
