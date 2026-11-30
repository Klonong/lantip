"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts";
import {
  Award,
  BarChart3,
  Building2,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Info,
  Lightbulb,
  LineChart,
  Loader2,
  Presentation,
  ShieldCheck,
} from "lucide-react";
import type {
  BenchmarkMetricKey,
  CompetitorBenchmarkSpec,
  CompetitorYearMetrics,
  SwpDeckMode,
} from "@/lib/types";
import { buildBenchmarkExportChartSpec, SWP_COLORS } from "@/lib/chart-specs";

interface CompetitorBenchmarkCardProps {
  spec: CompetitorBenchmarkSpec;
}

const METRIC_OPTIONS: Array<{ key: BenchmarkMetricKey; label: string }> = [
  { key: "revenue", label: "Revenue" },
  { key: "production", label: "Production" },
  { key: "headcount", label: "Headcount" },
  { key: "revenue_per_hc", label: "Revenue/HC" },
  { key: "production_per_hc", label: "Production/HC" },
];

const PEER_PALETTE = [
  "#0D9488", // Teal
  "#EA580C", // Orange
  "#7C3AED", // Violet
  "#CA8A04", // Ochre
  "#0284C7", // Sky
  "#BE185D", // Rose
];

function extractMetricValue(m: CompetitorYearMetrics | undefined, metric: BenchmarkMetricKey): number | null {
  if (!m) return null;
  if (metric === "revenue") return m.revenueTriliun;
  if (metric === "production") return m.productionValue;
  if (metric === "headcount") return m.headcount;
  if (metric === "revenue_per_hc") return m.revenuePerHcMiliar;
  return m.productionPerHcValue;
}

function formatMetricShort(val: number | null, metric: BenchmarkMetricKey, unit: string): string {
  if (val === null || !Number.isFinite(val)) return "-";
  if (metric === "headcount") {
    return new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 }).format(Math.round(val));
  }
  const num = new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(val);
  if (metric === "revenue") return `Rp${num}T`;
  if (metric === "revenue_per_hc") return `Rp${num}M`;
  if (unit.toLowerCase() === "mmt") return `${num} MMT`;
  return num;
}

export function CompetitorBenchmarkCard({ spec }: CompetitorBenchmarkCardProps) {
  const chartRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<echarts.ECharts | null>(null);

  const [activeMetric, setActiveMetric] = useState<BenchmarkMetricKey>("revenue_per_hc");
  const [chartMode, setChartMode] = useState<"snapshot" | "trend3y">("snapshot");
  const [tableTab, setTableTab] = useState<"latest" | "history">("latest");
  const [exportingKey, setExportingKey] = useState<
    "pptx-single" | "pdf-single" | "pptx-deck" | "pdf-deck" | null
  >(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const activeUnit = useMemo(() => {
    if (activeMetric === "revenue") return "Rp triliun";
    if (activeMetric === "production") return spec.productionUnit ?? "Unit";
    if (activeMetric === "headcount") return "HC";
    if (activeMetric === "revenue_per_hc") return "Rp miliar/HC";
    return spec.productionPerHcUnit ?? "Output/HC";
  }, [activeMetric, spec.productionUnit, spec.productionPerHcUnit]);

  const activeMedian = useMemo(() => {
    if (activeMetric === "revenue") return spec.peerStats.medianRevenueTriliun;
    if (activeMetric === "production") return spec.peerStats.medianProductionValue;
    if (activeMetric === "headcount") return spec.peerStats.medianHeadcount;
    if (activeMetric === "revenue_per_hc") return spec.peerStats.medianRevenuePerHcMiliar;
    return spec.peerStats.medianProductionPerHcValue;
  }, [activeMetric, spec.peerStats]);

  const echartsOption = useMemo<echarts.EChartsOption>(() => {
    const esc = (s: unknown) =>
      String(s ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

    if (chartMode === "trend3y") {
      const years = spec.comparisonYears.map(String);
      return {
        animationDuration: 350,
        textStyle: {
          fontFamily: "var(--font-sans), ui-sans-serif, system-ui, sans-serif",
          color: "#334155",
        },
        legend: {
          top: 2,
          type: "scroll",
          textStyle: { fontSize: 11, color: "#334155" },
        },
        tooltip: {
          trigger: "axis",
          backgroundColor: "#ffffff",
          borderColor: "#cbd5e1",
          textStyle: { color: "#0f172a", fontSize: 12 },
          formatter: (params: unknown) => {
            const list = Array.isArray(params) ? params : [];
            if (list.length === 0) return "";
            const yr = esc((list[0] as { axisValue?: string }).axisValue ?? "");
            const lines = list.map((item: { marker: string; seriesName: string; value: number | null }) => {
              const formatted = formatMetricShort(
                typeof item.value === "number" ? item.value : null,
                activeMetric,
                activeUnit
              );
              return `<div>${item.marker} ${esc(item.seriesName)}: <b>${esc(formatted)}</b></div>`;
            });
            return `<div style="font-weight:700;margin-bottom:4px">FY${yr} (${esc(activeUnit)})</div>${lines.join("")}`;
          },
        },
        grid: { left: 16, right: 20, top: 44, bottom: 26, containLabel: true },
        xAxis: {
          type: "category",
          data: years,
          axisLine: { lineStyle: { color: "#cbd5e1" } },
          axisTick: { show: false },
          axisLabel: { color: "#334155", fontSize: 12, fontWeight: 600 },
        },
        yAxis: {
          type: "value",
          min: 0,
          name: activeUnit,
          nameTextStyle: { color: "#64748b", fontSize: 11 },
          splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
          axisLabel: { color: "#475569", fontSize: 11 },
        },
        series: spec.entities.map((entity, idx) => {
          const color = entity.isTargetBu
            ? SWP_COLORS.primaryBlue
            : PEER_PALETTE[(idx - 1) % PEER_PALETTE.length];
          const byYear = new Map(entity.history.map((h) => [h.fiscalYear, h]));
          return {
            name: entity.isTargetBu ? `${entity.name} (Internal)` : `${entity.code} (${entity.name.replace(/^PT\s+/i, "").replace(/\s+Tbk$/i, "")})`,
            type: "line" as const,
            symbol: entity.isTargetBu ? "circle" : "diamond",
            symbolSize: entity.isTargetBu ? 9 : 7,
            lineStyle: {
              width: entity.isTargetBu ? 3.2 : 2,
              color,
              type: entity.isTargetBu ? ("solid" as const) : ("dashed" as const),
            },
            itemStyle: { color },
            data: spec.comparisonYears.map((yr) => extractMetricValue(byYear.get(yr), activeMetric)),
          };
        }),
      };
    }

    // Snapshot FY2024 ranked bar comparison with Peer Median reference line
    const sortedEntities = [...spec.entities].sort((a, b) => {
      const va = extractMetricValue(a.latest, activeMetric) ?? -Infinity;
      const vb = extractMetricValue(b.latest, activeMetric) ?? -Infinity;
      return vb - va;
    });

    const labels = sortedEntities.map((e) =>
      e.isTargetBu ? `${e.name}\n(Internal)` : `${e.code}\n(${e.name.replace(/^PT\s+/i, "").replace(/\s+Tbk$/i, "").slice(0, 20)})`
    );

    return {
      animationDuration: 350,
      textStyle: {
        fontFamily: "var(--font-sans), ui-sans-serif, system-ui, sans-serif",
        color: "#334155",
      },
      tooltip: {
        trigger: "axis",
        axisPointer: { type: "shadow" },
        backgroundColor: "#ffffff",
        borderColor: "#cbd5e1",
        textStyle: { color: "#0f172a", fontSize: 12 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          if (list.length === 0) return "";
          const idx = (list[0] as { dataIndex?: number }).dataIndex ?? 0;
          const entity = sortedEntities[idx];
          if (!entity) return "";
          const val = extractMetricValue(entity.latest, activeMetric);
          return [
            `<div style="font-weight:700;margin-bottom:3px">${esc(entity.name)} (${esc(entity.ticker)})</div>`,
            `<div>FY${entity.latestYear} • <b>${esc(formatMetricShort(val, activeMetric, activeUnit))}</b> (${esc(activeUnit)})</div>`,
            `<div style="margin-top:4px;font-size:11px;color:#475569">Sumber: ${esc(entity.latest.sourceName)}</div>`,
            `<div style="font-size:10px;color:#64748b">${esc(entity.latest.dataStatus)}</div>`,
          ].join("");
        },
      },
      grid: { left: 16, right: 24, top: 38, bottom: 38, containLabel: true },
      xAxis: {
        type: "category",
        data: labels,
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisTick: { show: false },
        axisLabel: { color: "#1e293b", fontSize: 11, fontWeight: 500, interval: 0 },
      },
      yAxis: {
        type: "value",
        min: 0,
        name: activeUnit,
        nameTextStyle: { color: "#64748b", fontSize: 11 },
        splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
        axisLabel: { color: "#475569", fontSize: 11 },
      },
      series: [
        {
          name: `FY${spec.latestYear}`,
          type: "bar",
          barMaxWidth: 52,
          label: {
            show: true,
            position: "top",
            distance: 6,
            fontSize: 11,
            fontWeight: 700,
            color: "#0f172a",
            formatter: (p: { value: unknown }) =>
              typeof p.value === "number"
                ? formatMetricShort(p.value, activeMetric, activeUnit)
                : "N/A",
          },
          markLine:
            activeMedian !== null
              ? {
                  silent: true,
                  symbol: "none",
                  lineStyle: { type: "dashed", color: "#EA580C", width: 1.8 },
                  label: {
                    formatter: `Median Peer: ${formatMetricShort(activeMedian, activeMetric, activeUnit)}`,
                    position: "insideEndTop",
                    fontSize: 10,
                    fontWeight: 600,
                    color: "#C2410C",
                  },
                  data: [{ yAxis: activeMedian }],
                }
              : undefined,
          data: sortedEntities.map((entity) => ({
            value: extractMetricValue(entity.latest, activeMetric),
            itemStyle: {
              color: entity.isTargetBu ? SWP_COLORS.primaryBlue : "#64748B",
              borderRadius: [5, 5, 0, 0],
            },
          })),
        },
      ],
    };
  }, [spec, activeMetric, activeUnit, activeMedian, chartMode]);

  useEffect(() => {
    const el = chartRef.current;
    if (!el) return;
    const instance = echarts.init(el);
    chartInstanceRef.current = instance;
    instance.setOption(echartsOption, true);

    const observer = new ResizeObserver(() => instance.resize());
    observer.observe(el);

    return () => {
      observer.disconnect();
      instance.dispose();
      chartInstanceRef.current = null;
    };
  }, [echartsOption]);

  const handleExport = async (
    format: "pptx" | "pdf",
    deckMode: SwpDeckMode = "single_slide"
  ) => {
    if (exportingKey) return;
    const key = `${format}-${deckMode === "executive_deck" ? "deck" : "single"}` as const;
    setExportingKey(key);
    setExportError(null);
    try {
      const exportSpec = buildBenchmarkExportChartSpec(spec, activeMetric);
      const chartImages: Record<string, string> = {};
      if (chartInstanceRef.current && !chartInstanceRef.current.isDisposed()) {
        try {
          const dataUrl = chartInstanceRef.current.getDataURL({
            type: "png",
            pixelRatio: 2,
            backgroundColor: "#ffffff",
          });
          if (dataUrl && dataUrl.startsWith("data:image/png;base64,")) {
            chartImages.main = dataUrl;
          }
        } catch {
          // Fall back cleanly to server-side vector/native chart
        }
      }

      const postExport = (includeImages: boolean) =>
        fetch("/api/swp/export", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            includeImages && Object.keys(chartImages).length > 0
              ? { format, deckMode, spec: exportSpec, chartImages }
              : { format, deckMode, spec: exportSpec }
          ),
        });

      let res = await postExport(true);
      if (!res.ok && (res.status === 413 || res.status === 400) && Object.keys(chartImages).length > 0) {
        res = await postExport(false);
      }

      if (!res.ok) {
        let msg = `Gagal export benchmark ke ${format.toUpperCase()} (HTTP ${res.status}).`;
        try {
          const errJson = (await res.json()) as { error?: string; message?: string };
          msg = errJson.message || errJson.error || msg;
        } catch {
          // ignore JSON parse failure
        }
        throw new Error(msg);
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const deckSuffix = deckMode === "executive_deck" ? "-deck" : "";
      link.download = `lantip-benchmark-${spec.targetBuCode.toLowerCase()}-${activeMetric}${deckSuffix}.${format}`;
      link.style.display = "none";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : `Gagal export ${format.toUpperCase()}.`);
    } finally {
      setExportingKey(null);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      "Perusahaan",
      "Ticker",
      "Industri",
      "Tahun",
      "Revenue (Rp triliun)",
      "Production",
      "Satuan Produksi",
      "Headcount (HC)",
      "Revenue/HC (Rp miliar)",
      "Production/HC",
      "Satuan Prod/HC",
      "Sumber",
      "URL Sumber",
      "Status Data",
    ];
    const rows: string[][] = [];
    for (const entity of spec.entities) {
      for (const yr of entity.history) {
        rows.push([
          entity.name,
          entity.ticker,
          entity.outlookIndustry,
          String(yr.fiscalYear),
          yr.revenueTriliun !== null ? String(yr.revenueTriliun) : "",
          yr.productionValue !== null ? String(yr.productionValue) : "",
          yr.productionUnit ?? "",
          yr.headcount !== null ? String(yr.headcount) : "",
          yr.revenuePerHcMiliar !== null ? String(yr.revenuePerHcMiliar) : "",
          yr.productionPerHcValue !== null ? String(yr.productionPerHcValue) : "",
          yr.productionPerHcUnit ?? "",
          yr.sourceName,
          yr.sourceUrl ?? "",
          yr.dataStatus,
        ]);
      }
    }
    const csv =
      "\uFEFF" +
      [headers, ...rows]
        .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","))
        .join("\r\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `lantip-competitor-benchmark-${spec.targetBuCode.toLowerCase()}-3yr.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const targetEntity = spec.entities.find((e) => e.isTargetBu) ?? spec.entities[0];

  return (
    <section
      className="mt-3 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden"
      aria-label={spec.title}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 bg-slate-50/80 px-4 py-3">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-2 py-0.5 text-[10px] font-bold text-white">
              <Building2 className="h-3 w-3" aria-hidden="true" />
              COMPETITOR BENCHMARK
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800">
              <ShieldCheck className="h-3 w-3" aria-hidden="true" />
              Rule 3 • Same Industry: {spec.outlookIndustry}
            </span>
            <span className="inline-flex rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
              FY{spec.comparisonYears[0]}–FY{spec.latestYear}
            </span>
          </div>
          <h4 className="text-sm font-bold text-slate-900">{spec.title}</h4>
          <p className="text-[11px] text-slate-500">{spec.subtitle}</p>
        </div>

        {/* Export Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleExport("pptx", "single_slide")}
            disabled={exportingKey !== null}
            className="inline-flex items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-800 hover:bg-blue-100 transition disabled:opacity-50"
            title="Unduh chart benchmark sebagai 1-Slide PowerPoint (.pptx)"
          >
            {exportingKey === "pptx-single" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Presentation className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            PPT
          </button>
          <button
            type="button"
            onClick={() => void handleExport("pdf", "single_slide")}
            disabled={exportingKey !== null}
            className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-[11px] font-semibold text-rose-800 hover:bg-rose-100 transition disabled:opacity-50"
            title="Unduh chart benchmark sebagai 1-Slide PDF (.pdf)"
          >
            {exportingKey === "pdf-single" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            PDF
          </button>
          <button
            type="button"
            onClick={() => void handleExport("pptx", "executive_deck")}
            disabled={exportingKey !== null}
            className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 transition disabled:opacity-50"
            title="Unduh Executive Deck 4-Slide PowerPoint (.pptx): Cover, Visual Benchmark, Tabel Perbandingan, Provenance & Governance"
          >
            {exportingKey === "pptx-deck" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Presentation className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            4-Slide PPT
          </button>
          <button
            type="button"
            onClick={() => void handleExport("pdf", "executive_deck")}
            disabled={exportingKey !== null}
            className="inline-flex items-center gap-1 rounded-lg border border-purple-200 bg-purple-50 px-2 py-1 text-[11px] font-semibold text-purple-800 hover:bg-purple-100 transition disabled:opacity-50"
            title="Unduh Executive Deck 4-Slide PDF (.pdf): Cover, Visual Benchmark, Tabel Perbandingan, Provenance & Governance"
          >
            {exportingKey === "pdf-deck" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            4-Slide PDF
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 transition"
            title="Unduh data benchmark historis 3 tahun (CSV)"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            CSV 3 Thn
          </button>
        </div>
      </div>

      {exportError && (
        <div className="border-b border-rose-200 bg-rose-50 px-4 py-1.5 text-[11px] text-rose-800">
          {exportError}
        </div>
      )}

      {/* Executive KPI Position Strip for Target BU */}
      {targetEntity && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2 border-b border-slate-100 bg-white px-4 py-3">
          {[
            {
              label: `Revenue (FY${spec.latestYear})`,
              val: targetEntity.latest.revenueFormatted,
              rank: spec.peerStats.targetRanks.revenue,
              vsMed: spec.peerStats.targetVsMedianPct.revenue,
            },
            {
              label: `Production (FY${spec.latestYear})`,
              val: targetEntity.latest.productionFormatted,
              rank: spec.peerStats.targetRanks.production,
              vsMed: spec.peerStats.targetVsMedianPct.production,
            },
            {
              label: `Headcount (FY${spec.latestYear})`,
              val: targetEntity.latest.headcountFormatted,
              rank: spec.peerStats.targetRanks.headcount,
              vsMed: spec.peerStats.targetVsMedianPct.headcount,
            },
            {
              label: "Revenue / HC (SWP KPI)",
              val: targetEntity.latest.revenuePerHcFormatted,
              rank: spec.peerStats.targetRanks.revenuePerHc,
              vsMed: spec.peerStats.targetVsMedianPct.revenuePerHc,
            },
            {
              label: "Production / HC (Ref)",
              val: targetEntity.latest.productionPerHcFormatted,
              rank: spec.peerStats.targetRanks.productionPerHc,
              vsMed: spec.peerStats.targetVsMedianPct.productionPerHc,
            },
          ].map((kpi) => (
            <div
              key={kpi.label}
              className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-2 tabular-nums"
            >
              <div className="text-[10px] font-medium text-slate-500">{kpi.label}</div>
              <div className="mt-0.5 text-xs font-bold text-slate-900">{kpi.val}</div>
              <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px]">
                {kpi.rank && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-blue-50 border border-blue-100 px-1 py-0.2 font-semibold text-blue-700">
                    <Award className="h-2.5 w-2.5" aria-hidden="true" />
                    {kpi.rank}
                  </span>
                )}
                {kpi.vsMed && (
                  <span className="text-slate-500">{kpi.vsMed} vs med</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Interactive Chart Controls & ECharts Visual */}
      <div className="px-4 pt-3 pb-2 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {METRIC_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setActiveMetric(opt.key)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                  activeMetric === opt.key
                    ? "bg-blue-600 text-white shadow-2xs"
                    : "text-slate-600 hover:bg-white hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            <button
              type="button"
              onClick={() => setChartMode("snapshot")}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                chartMode === "snapshot"
                  ? "bg-slate-800 text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <BarChart3 className="h-3 w-3" aria-hidden="true" />
              FY{spec.latestYear}
            </button>
            <button
              type="button"
              onClick={() => setChartMode("trend3y")}
              className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                chartMode === "trend3y"
                  ? "bg-slate-800 text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <LineChart className="h-3 w-3" aria-hidden="true" />
              Tren 3 Thn ({spec.comparisonYears[0]}–{spec.latestYear})
            </button>
          </div>
        </div>

        <div
          ref={chartRef}
          className="w-full h-64"
          role="img"
          aria-label={`Grafik benchmark ${activeMetric} sektor ${spec.outlookIndustry}`}
        />
      </div>

      {/* Comparison Table Section (FY2024 Snapshot vs 3-Year Historical Matrix) */}
      <div className="border-t border-slate-100 px-4 py-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="text-xs font-bold uppercase tracking-wider text-slate-600">
            Comparison Table ({spec.outlookIndustry})
          </h5>
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setTableTab("latest")}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                tableTab === "latest"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Ringkasan FY{spec.latestYear}
            </button>
            <button
              type="button"
              onClick={() => setTableTab("history")}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                tableTab === "history"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Historis 3 Tahun ({spec.comparisonYears[0]}–{spec.latestYear})
            </button>
          </div>
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200">
          {tableTab === "latest" ? (
            <table className="w-full text-xs text-left border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                  <th className="px-3 py-2 font-semibold">Perusahaan</th>
                  <th className="px-2.5 py-2 font-semibold">Tahun</th>
                  <th className="px-2.5 py-2 font-semibold text-right">Revenue</th>
                  <th className="px-2.5 py-2 font-semibold text-right">Production</th>
                  <th className="px-2.5 py-2 font-semibold text-right">Headcount</th>
                  <th className="px-2.5 py-2 font-semibold text-right">Revenue/HC</th>
                  <th className="px-2.5 py-2 font-semibold text-right">Production/HC</th>
                  <th className="px-2.5 py-2 font-semibold">Sumber</th>
                </tr>
              </thead>
              <tbody>
                {spec.entities.map((e) => (
                  <tr
                    key={e.code}
                    className={`border-b border-slate-100 ${
                      e.isTargetBu ? "bg-blue-50/70 font-medium" : "hover:bg-slate-50/60"
                    }`}
                  >
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-slate-900">{e.name}</span>
                        {e.isTargetBu && (
                          <span className="rounded bg-blue-600 px-1.5 py-0.2 text-[9px] font-bold text-white">
                            TARGET
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-500">{e.ticker}</div>
                    </td>
                    <td className="px-2.5 py-2 text-slate-700">FY{e.latestYear}</td>
                    <td className="px-2.5 py-2 text-right text-slate-900">
                      {e.latest.revenueFormatted}
                    </td>
                    <td className="px-2.5 py-2 text-right text-slate-900">
                      {e.latest.productionFormatted}
                    </td>
                    <td className="px-2.5 py-2 text-right text-slate-900">
                      {e.latest.headcountFormatted}
                    </td>
                    <td className="px-2.5 py-2 text-right font-semibold text-blue-900">
                      {e.latest.revenuePerHcFormatted}
                    </td>
                    <td className="px-2.5 py-2 text-right text-slate-800">
                      {e.latest.productionPerHcFormatted}
                    </td>
                    <td className="px-2.5 py-2 text-[10px]">
                      {e.latest.sourceUrl ? (
                        <a
                          href={e.latest.sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-blue-700 hover:underline"
                        >
                          IDX / AR {e.latestYear}
                          <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                        </a>
                      ) : (
                        <span className="rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 font-semibold text-amber-800">
                          DATA DUMMY
                        </span>
                      )}
                    </td>
                  </tr>
                ))}

                {/* Peer Median Row */}
                {spec.peerStats.peerCount > 0 && (
                  <tr className="bg-slate-100/80 font-semibold text-slate-800">
                    <td className="px-3 py-2">
                      Median Kompetitor ({spec.peerStats.peerCount} Peer)
                    </td>
                    <td className="px-2.5 py-2">FY{spec.latestYear}</td>
                    <td className="px-2.5 py-2 text-right">
                      {spec.peerStats.medianRevenueTriliun !== null
                        ? `Rp${new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(spec.peerStats.medianRevenueTriliun)} triliun`
                        : "-"}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {spec.peerStats.medianProductionValue !== null && spec.productionUnit
                        ? `${new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(spec.peerStats.medianProductionValue)} ${spec.productionUnit}`
                        : "-"}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {spec.peerStats.medianHeadcount !== null
                        ? `${spec.peerStats.medianHeadcount.toLocaleString("id-ID")} HC`
                        : "-"}
                    </td>
                    <td className="px-2.5 py-2 text-right text-orange-800">
                      {spec.peerStats.medianRevenuePerHcMiliar !== null
                        ? `Rp${new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(spec.peerStats.medianRevenuePerHcMiliar)} miliar/HC`
                        : "-"}
                    </td>
                    <td className="px-2.5 py-2 text-right">
                      {spec.peerStats.medianProductionPerHcValue !== null && spec.productionPerHcUnit
                        ? `${new Intl.NumberFormat("id-ID", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(spec.peerStats.medianProductionPerHcValue)} ${spec.productionPerHcUnit}`
                        : "-"}
                    </td>
                    <td className="px-2.5 py-2 text-[10px] text-slate-500">Benchmark Tengah</td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs text-left border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                  <th className="px-3 py-2 font-semibold">Perusahaan</th>
                  <th className="px-2 py-2 font-semibold">Tahun</th>
                  <th className="px-2.5 py-2 font-semibold text-right">Revenue</th>
                  <th className="px-2.5 py-2 font-semibold text-right">Production</th>
                  <th className="px-2.5 py-2 font-semibold text-right">Headcount</th>
                  <th className="px-2.5 py-2 font-semibold text-right">Revenue/HC</th>
                  <th className="px-2.5 py-2 font-semibold text-right">Production/HC</th>
                  <th className="px-2.5 py-2 font-semibold">Sumber &amp; Basis</th>
                </tr>
              </thead>
              <tbody>
                {spec.entities.flatMap((e) =>
                  e.history.map((yr) => (
                    <tr
                      key={`${e.code}-${yr.fiscalYear}`}
                      className={`border-b border-slate-100 ${
                        e.isTargetBu ? "bg-blue-50/45" : "hover:bg-slate-50/60"
                      }`}
                    >
                      <td className="px-3 py-1.5 font-medium text-slate-900">
                        {e.name}{" "}
                        <span className="text-[10px] text-slate-400">({e.code})</span>
                      </td>
                      <td className="px-2 py-1.5 font-semibold text-slate-700">
                        FY{yr.fiscalYear}
                      </td>
                      <td className="px-2.5 py-1.5 text-right">{yr.revenueFormatted}</td>
                      <td className="px-2.5 py-1.5 text-right">{yr.productionFormatted}</td>
                      <td className="px-2.5 py-1.5 text-right">{yr.headcountFormatted}</td>
                      <td className="px-2.5 py-1.5 text-right font-semibold text-blue-900">
                        {yr.revenuePerHcFormatted}
                      </td>
                      <td className="px-2.5 py-1.5 text-right">{yr.productionPerHcFormatted}</td>
                      <td className="px-2.5 py-1.5 text-[10px] text-slate-500 max-w-[210px] truncate" title={yr.revenueOriginalText}>
                        {yr.sourceName}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Key Insights Section */}
      {spec.keyInsights.length > 0 && (
        <div className="border-t border-slate-100 bg-blue-50/35 px-4 py-3 space-y-1.5">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900">
            <Lightbulb className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
            Key Benchmark Insights (Kalkulasi Deterministik)
          </div>
          <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4 leading-relaxed">
            {spec.keyInsights.map((insight, idx) => (
              <li key={idx}>{insight}</li>
            ))}
          </ul>
          {spec.targetLatestInternal2026Note && (
            <p className="mt-1.5 rounded-lg border border-amber-200/80 bg-amber-50/80 px-2.5 py-1.5 text-[11px] text-amber-950">
              {spec.targetLatestInternal2026Note}
            </p>
          )}
        </div>
      )}

      {/* Mandatory Verified Sources & Year Attribution Footer */}
      <div className="border-t border-slate-200 bg-slate-50/80 px-4 py-3 space-y-2 text-[11px]">
        <div className="font-bold uppercase tracking-wider text-[10px] text-slate-500">
          Sumber Data &amp; Tahun Buku Terverifikasi (Bukan Angka Asumsi AI)
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5">
          {spec.sources.map((src) => (
            <div
              key={src.companyCode}
              className="rounded-lg border border-slate-200/80 bg-white px-2.5 py-1.5 space-y-0.5"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="font-semibold text-slate-900 truncate">
                  {src.companyName} ({src.ticker})
                </span>
                <span
                  className={`shrink-0 rounded px-1.5 py-0.2 text-[9px] font-bold ${
                    src.dataStatus === "VERIFIED_PUBLIC_FILING"
                      ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                      : "bg-amber-50 text-amber-800 border border-amber-200"
                  }`}
                >
                  {src.yearsCovered}
                </span>
              </div>
              <div className="text-[10px] text-slate-600">
                {src.sourceUrl ? (
                  <a
                    href={src.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-blue-700 hover:underline font-medium"
                  >
                    {src.sourceName}
                    <ExternalLink className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                  </a>
                ) : (
                  <span className="font-medium text-slate-700">{src.sourceName}</span>
                )}
              </div>
              <div className="text-[10px] text-slate-500">{src.currencyAndScopeNote}</div>
            </div>
          ))}
        </div>

        <div className="flex items-start gap-1.5 pt-1 text-[10px] text-slate-500">
          <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" aria-hidden="true" />
          <span>{spec.governanceNotes.join(" • ")}</span>
        </div>
      </div>
    </section>
  );
}
