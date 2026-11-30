"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as echarts from "echarts";
import {
  BarChart3,
  Download,
  Eye,
  FileSpreadsheet,
  Info,
  LayoutGrid,
  LineChart,
  Scale,
  Table as TableIcon,
} from "lucide-react";
import type { SmallMultiplePanel, SwpChartSpec } from "@/lib/types";
import { INDUSTRY_VISUAL_ENCODING, SWP_COLORS } from "@/lib/chart-specs";

interface SwpChartCardProps {
  spec: SwpChartSpec;
  compact?: boolean;
}

function formatChartValue(value: number | null | undefined, unit: string): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "-";
  const idInt = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
  const idDec = new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  if (unit === "HC") return `${idInt.format(Math.round(value))} HC`;
  if (unit === "Index") return `${idDec.format(value)}`;
  if (unit.includes("Rp miliar")) return `Rp${idDec.format(value)} M`;
  if (unit.includes("Rp triliun")) return `Rp${idDec.format(value)} T`;
  return idDec.format(value);
}

function formatShortLabel(value: number | null | undefined, unit: string): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "";
  const idInt = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 0 });
  const idDec = new Intl.NumberFormat("id-ID", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (unit === "HC") return `${idInt.format(Math.round(value))}`;
  if (unit === "Index") return `${Math.round(value)}`;
  if (unit.includes("Rp miliar")) return `Rp${idDec.format(value)}`;
  if (unit.includes("Rp triliun")) return `Rp${idDec.format(value)}T`;
  return idDec.format(value);
}

const TARGET_SIM_DECAL = {
  symbol: "rect",
  dashArrayX: [1, 0],
  dashArrayY: [3, 4],
  rotation: Math.PI / 4,
  color: "rgba(255, 255, 255, 0.45)",
};

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Lightweight accessible SVG spark-panel for 10-BU Small Multiples grid.
 * Guarantees crisp 60fps rendering, zero-baseline honesty, and FY2026 dashed simulation encoding.
 */
function SmallMultipleTile({
  panel,
  sharedMax,
  useSharedScale,
  unit,
}: {
  panel: SmallMultiplePanel;
  sharedMax: number;
  useSharedScale: boolean;
  unit: string;
}) {
  const validVals = panel.values.filter((v): v is number => v !== null && Number.isFinite(v));
  const localMax = validVals.length > 0 ? Math.max(...validVals) : 1;
  const maxY = Math.max(0.01, (useSharedScale ? sharedMax : localMax) * 1.12);

  const w = 220;
  const h = 84;
  const padX = 12;
  const padTop = 10;
  const padBottom = 18;
  const innerW = w - padX * 2;
  const innerH = h - padTop - padBottom;

  const points = panel.values.map((v, i) => {
    const x =
      panel.values.length > 1
        ? padX + (i / (panel.values.length - 1)) * innerW
        : padX + innerW / 2;
    const y = v !== null ? padTop + innerH - (Math.max(0, v) / maxY) * innerH : null;
    return { x, y, v, year: panel.years[i], isTarget: panel.targetSimulationFlags[i] };
  });

  const histPoints = points.filter((p, idx) => {
    if (p.y === null) return false;
    // Include up to the last non-target point in solid polyline
    return !p.isTarget || idx === 0;
  });

  const solidPath = histPoints
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y!.toFixed(1)}`)
    .join(" ");

  const lastHist = histPoints[histPoints.length - 1];
  const targetPoint = points.find((p) => p.isTarget && p.y !== null);
  const dashedSegment =
    lastHist && targetPoint && lastHist !== targetPoint
      ? `M${lastHist.x.toFixed(1)},${lastHist.y!.toFixed(1)} L${targetPoint.x.toFixed(1)},${targetPoint.y!.toFixed(1)}`
      : "";

  const enc = INDUSTRY_VISUAL_ENCODING[panel.industry] ?? { color: SWP_COLORS.primaryBlue };
  const isPositive = panel.changePct?.startsWith("+");

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/40 p-2.5 flex flex-col justify-between">
      <div className="flex items-start justify-between gap-1.5">
        <div className="min-w-0">
          <div className="truncate text-xs font-bold text-slate-900" title={panel.displayName}>
            {panel.displayName}
          </div>
          <div className="text-[10px] text-slate-500">{panel.industry}</div>
        </div>
        {panel.changePct && (
          <span
            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
              isPositive
                ? "bg-blue-50 text-blue-700 border border-blue-100"
                : "bg-orange-50 text-orange-800 border border-orange-200"
            }`}
          >
            {panel.changePct}
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="mt-1.5 w-full h-20 overflow-visible"
        role="img"
        aria-label={`${panel.displayName} tren ${unit}: terbaru ${panel.latestFormatted}`}
      >
        {/* Zero baseline */}
        <line
          x1={padX}
          y1={padTop + innerH}
          x2={w - padX}
          y2={padTop + innerH}
          stroke="#cbd5e1"
          strokeWidth={1}
        />
        {/* Mid horizontal guide */}
        <line
          x1={padX}
          y1={padTop + innerH / 2}
          x2={w - padX}
          y2={padTop + innerH / 2}
          stroke="#e2e8f0"
          strokeDasharray="2 3"
          strokeWidth={1}
        />

        {solidPath && (
          <path d={solidPath} fill="none" stroke={enc.color} strokeWidth={2.2} strokeLinejoin="round" />
        )}
        {dashedSegment && (
          <path
            d={dashedSegment}
            fill="none"
            stroke={enc.color}
            strokeWidth={2.2}
            strokeDasharray="4 3"
          />
        )}

        {points.map((p, idx) =>
          p.y !== null ? (
            <circle
              key={idx}
              cx={p.x}
              cy={p.y}
              r={p.isTarget ? 3.8 : 2.5}
              fill={p.isTarget ? "#ffffff" : enc.color}
              stroke={enc.color}
              strokeWidth={p.isTarget ? 2 : 1}
            >
              <title>
                {`${panel.displayName} FY${p.year}${p.isTarget ? " (Sim Target)" : ""}: ${formatChartValue(p.v, unit)}`}
              </title>
            </circle>
          ) : null
        )}

        {/* First and Last Year Axis Labels */}
        <text x={padX} y={h - 3} fontSize={9} fill="#64748b">
          {panel.years[0]}
        </text>
        <text x={w - padX} y={h - 3} fontSize={9} fill="#334155" fontWeight={600} textAnchor="end">
          {panel.years[panel.years.length - 1]}*
        </text>
      </svg>

      <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums border-t border-slate-100 pt-1">
        <span className="text-slate-500">FY{panel.years[panel.years.length - 1]}*</span>
        <span className="font-bold text-slate-900">{panel.latestFormatted}</span>
      </div>
    </div>
  );
}

export function SwpChartCard({ spec, compact = false }: SwpChartCardProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartInstanceRef = useRef<echarts.ECharts | null>(null);

  const [viewMode, setViewMode] = useState<"chart" | "table">("chart");
  const [chartOverride, setChartOverride] = useState<"column" | "line">(
    spec.kind === "line" ? "line" : "column"
  );
  // Per agency-data-visualization-engineer Rule 4: default Revenue vs HC to Honest 2-Panel Stacked view (not dual-axis!)
  const [comboMode, setComboMode] = useState<"stacked" | "indexed" | "dual">("stacked");
  const [useSharedScale, setUseSharedScale] = useState(true);
  const [cvdPatternMode, setCvdPatternMode] = useState(false);

  useEffect(() => {
    setChartOverride(spec.kind === "line" ? "line" : "column");
    setComboMode("stacked");
    setUseSharedScale(true);
    setViewMode("chart");
  }, [spec.id, spec.kind]);

  const hasTargetSimPoint = Boolean(spec.targetSimulationFlags?.some(Boolean));
  const isSmallMultiplesGrid =
    spec.kind === "small_multiples" &&
    Array.isArray(spec.smallMultiples) &&
    spec.smallMultiples.length > 0;

  const sharedSmallMultiplesMax = useMemo(() => {
    if (!spec.smallMultiples) return 1;
    let max = 0;
    for (const p of spec.smallMultiples) {
      for (const v of p.values) {
        if (v !== null && v > max) max = v;
      }
    }
    return max || 1;
  }, [spec.smallMultiples]);

  const echartsOption = useMemo<echarts.EChartsOption | null>(() => {
    if (isSmallMultiplesGrid) return null;

    const baseTextStyle = {
      fontFamily: "var(--font-sans), ui-sans-serif, system-ui, sans-serif",
      color: "#334155",
    };

    const ariaConfig = {
      enabled: true,
      decal: { show: cvdPatternMode },
    };

    const formatXAxisLabel = (val: string, idx: number) =>
      spec.targetSimulationFlags?.[idx] && !val.endsWith("F") ? `${val}*` : val;

    // 0. AI Macro Scenario Forecast Fan Chart (Historical + 2027F–2029F Base / Upside / Downside Band)
    if (spec.kind === "forecast_fan" && spec.forecastFan) {
      const fan = spec.forecastFan;
      const xLabels = fan.years.map((lbl, idx) => formatXAxisLabel(lbl, idx));
      const bandDelta = fan.upsideValues.map((up, idx) => {
        const down = fan.downsideValues[idx];
        if (up === null || down === null) return null;
        return Math.max(0, Math.round((up - down) * 100) / 100);
      });

      const esc = (s: unknown) =>
        String(s ?? "")
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");

      return {
        aria: ariaConfig,
        animationDuration: 400,
        textStyle: baseTextStyle,
        legend: {
          top: 2,
          data: [
            "Historis (Dummy)",
            "Forecast Base (IMF/WB)",
            "Upside",
            "Downside",
          ],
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
            const idx = (list[0] as { dataIndex?: number }).dataIndex ?? 0;
            const yrLabel = esc(xLabels[idx] ?? "");
            const hVal = fan.historicalValues[idx];
            const bVal = fan.baseValues[idx];
            const uVal = fan.upsideValues[idx];
            const dVal = fan.downsideValues[idx];

            if (idx < fan.splitIndex) {
              return `<div style="font-weight:700;margin-bottom:3px">FY${yrLabel}</div><div>Historis (Dummy): <b>${esc(formatChartValue(hVal, spec.unit))}</b></div>`;
            }
            if (idx === fan.splitIndex) {
              return `<div style="font-weight:700;margin-bottom:3px">FY${yrLabel} (Baseline Simulasi)</div><div>Anchor 2026*: <b>${esc(formatChartValue(hVal, spec.unit))}</b></div>`;
            }
            return [
              `<div style="font-weight:700;margin-bottom:4px">FY${yrLabel} — Skenario Makro</div>`,
              `<div style="color:#059669">▲ Upside: <b>${esc(formatChartValue(uVal, spec.unit))}</b></div>`,
              `<div style="color:#4f46e5">● Base (IMF/WB): <b>${esc(formatChartValue(bVal, spec.unit))}</b></div>`,
              `<div style="color:#d97706">▼ Downside: <b>${esc(formatChartValue(dVal, spec.unit))}</b></div>`,
            ].join("");
          },
        },
        grid: { left: 26, right: 28, top: 60, bottom: 32, containLabel: true },
        xAxis: {
          type: "category",
          data: xLabels,
          axisLine: { lineStyle: { color: "#cbd5e1" } },
          axisTick: { show: false },
          axisLabel: { color: "#334155", fontSize: 11, fontWeight: 500 },
        },
        yAxis: {
          type: "value",
          min: 0,
          name: spec.yAxisLabel,
          nameGap: 14,
          nameTextStyle: { color: "#475569", fontSize: 11, fontWeight: 600, align: "left" },
          splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
          axisLabel: { color: "#475569", fontSize: 11 },
        },
        series: [
          {
            name: "_band_floor",
            type: "line",
            stack: "forecast_band",
            symbol: "none",
            silent: true,
            lineStyle: { opacity: 0 },
            areaStyle: { opacity: 0 },
            data: fan.downsideValues,
          },
          {
            name: "_band_span",
            type: "line",
            stack: "forecast_band",
            symbol: "none",
            silent: true,
            lineStyle: { opacity: 0 },
            areaStyle: { color: "rgba(79, 70, 229, 0.14)" },
            data: bandDelta,
          },
          {
            name: "Historis (Dummy)",
            type: "line",
            symbol: "circle",
            symbolSize: 7,
            lineStyle: { width: 2.8, color: SWP_COLORS.primaryBlue },
            itemStyle: { color: SWP_COLORS.primaryBlue },
            markLine: {
              silent: true,
              symbol: "none",
              lineStyle: { type: "dashed", color: "#94a3b8", width: 1.2 },
              label: {
                formatter: "Mulai Proyeksi",
                position: "insideEndTop",
                fontSize: 10,
                color: "#64748b",
              },
              data: [{ xAxis: xLabels[fan.splitIndex] }],
            },
            data: fan.historicalValues.map((v, idx) =>
              idx === fan.splitIndex
                ? {
                    value: v,
                    symbol: "emptyCircle",
                    symbolSize: 9,
                    itemStyle: { color: "#ffffff", borderColor: SWP_COLORS.primaryBlue, borderWidth: 2.5 },
                  }
                : v
            ),
          },
          {
            name: "Upside",
            type: "line",
            symbol: "triangle",
            symbolSize: 6,
            lineStyle: { width: 1.5, type: "dotted", color: "#059669" },
            itemStyle: { color: "#059669" },
            data: fan.upsideValues,
          },
          {
            name: "Forecast Base (IMF/WB)",
            type: "line",
            symbol: "diamond",
            symbolSize: 8,
            lineStyle: { width: 2.8, type: "dashed", color: "#4f46e5" },
            itemStyle: { color: "#4f46e5" },
            label: {
              show: true,
              position: "top",
              fontSize: 10,
              fontWeight: 600,
              color: "#3730a3",
              formatter: (p: { dataIndex: number; value: unknown }) =>
                p.dataIndex > fan.splitIndex && typeof p.value === "number"
                  ? formatShortLabel(p.value, spec.unit)
                  : "",
            },
            data: fan.baseValues,
          },
          {
            name: "Downside",
            type: "line",
            symbol: "circle",
            symbolSize: 5,
            lineStyle: { width: 1.5, type: "dotted", color: "#d97706" },
            itemStyle: { color: "#d97706" },
            data: fan.downsideValues,
          },
        ],
      };
    }

    // 1. Portfolio Positioning Scatter (Headcount vs Revenue/HC, colored & shaped by Industry)
    if (spec.kind === "portfolio_scatter" && spec.scatterPoints && spec.scatterPoints.length > 0) {
      const byIndustry = new Map<string, typeof spec.scatterPoints>();
      for (const pt of spec.scatterPoints) {
        const list = byIndustry.get(pt.outlookIndustry) ?? [];
        list.push(pt);
        byIndustry.set(pt.outlookIndustry, list);
      }

      const medianHc = spec.scatterMedians?.headcount ?? 0;
      const medianProd = spec.scatterMedians?.productivityMiliar ?? 0;

      const scatterSeries = Array.from(byIndustry.entries()).map(([ind, pts], idx) => {
        const enc = INDUSTRY_VISUAL_ENCODING[ind] ?? {
          color: SWP_COLORS.categoricalCvdSafe[idx % SWP_COLORS.categoricalCvdSafe.length],
          symbol: "circle" as const,
        };

        return {
          name: ind,
          type: "scatter" as const,
          symbol: enc.symbol,
          symbolSize: 14,
          itemStyle: {
            color: enc.color,
            borderColor: "#ffffff",
            borderWidth: 1.5,
          },
          label: {
            show: true,
            position: "right" as const,
            distance: 6,
            fontSize: 10,
            fontWeight: 600,
            color: "#1e293b",
            formatter: (p: unknown) =>
              (p as { data?: { buCode?: string } })?.data?.buCode ?? "",
          },
          markLine:
            idx === 0
              ? {
                  silent: true,
                  symbol: "none",
                  lineStyle: { type: "dashed" as const, color: "#94a3b8", width: 1 },
                  label: { fontSize: 10, color: "#64748b" },
                  data: [
                    {
                      xAxis: medianHc,
                      name: `Median HC (${medianHc})`,
                      label: {
                        formatter: `Median HC: ${medianHc}`,
                        position: "insideEndTop" as const,
                        distance: 6,
                      },
                    },
                    {
                      yAxis: medianProd,
                      name: `Median Rev/HC`,
                      label: {
                        formatter: `Median: Rp${medianProd}M`,
                        position: "insideEndTop" as const,
                        distance: 4,
                      },
                    },
                  ],
                }
              : undefined,
          data: pts.map((p) => ({
            value: [p.headcount, p.productivityMiliar],
            buCode: p.buCode,
            displayName: p.displayName,
            outlookIndustry: p.outlookIndustry,
            revenueTriliun: p.revenueTriliun,
            headcount: p.headcount,
            productivityMiliar: p.productivityMiliar,
          })),
        };
      });

      return {
        aria: ariaConfig,
        animationDuration: 350,
        textStyle: baseTextStyle,
        legend: {
          top: 2,
          type: "scroll",
          textStyle: { fontSize: 11, color: "#334155" },
        },
        tooltip: {
          trigger: "item",
          backgroundColor: "#ffffff",
          borderColor: "#cbd5e1",
          textStyle: { color: "#0f172a", fontSize: 12 },
          formatter: (p: unknown) => {
            const item = p as {
              data?: {
                displayName: string;
                buCode: string;
                outlookIndustry: string;
                headcount: number;
                revenueTriliun: number;
                productivityMiliar: number;
              };
            };
            const d = item.data;
            if (!d) return "";
            return [
              `<div style="font-weight:700;margin-bottom:3px">${d.displayName} (${d.buCode})</div>`,
              `<div style="color:#475569;margin-bottom:4px">Industri: ${d.outlookIndustry}</div>`,
              `<div>Headcount: <b>${d.headcount.toLocaleString("id-ID")} HC</b></div>`,
              `<div>Revenue: <b>Rp${d.revenueTriliun.toLocaleString("id-ID")} triliun</b></div>`,
              `<div>Revenue / HC: <b>Rp${d.productivityMiliar.toLocaleString("id-ID")} miliar/HC</b></div>`,
            ].join("");
          },
        },
        grid: { left: 24, right: 28, top: 72, bottom: 46, containLabel: true },
        xAxis: {
          type: "value",
          name: "Headcount (HC)",
          nameLocation: "middle",
          nameGap: 28,
          min: 0,
          nameTextStyle: { color: "#475569", fontSize: 11, fontWeight: 600 },
          splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
          axisLabel: { color: "#475569", fontSize: 11 },
        },
        yAxis: {
          type: "value",
          name: "Revenue / HC (Rp miliar)",
          nameGap: 14,
          min: 0,
          nameTextStyle: { color: "#475569", fontSize: 11, fontWeight: 600, align: "left" },
          splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
          axisLabel: { color: "#475569", fontSize: 11 },
        },
        series: scatterSeries,
      };
    }

    // 2. Waterfall chart (Slide 4 IN–OUT Bridge)
    if (spec.kind === "waterfall" && spec.waterfallSteps && spec.waterfallSteps.length > 0) {
      const steps = spec.waterfallSteps;
      const colorForKind = (kind: string) => {
        if (kind === "opening" || kind === "closing") return SWP_COLORS.navyTotal;
        if (kind === "in") return SWP_COLORS.waterfallIn;
        if (kind === "out") return SWP_COLORS.waterfallOut;
        return SWP_COLORS.waterfallVariance;
      };

      return {
        aria: ariaConfig,
        animationDuration: 400,
        textStyle: baseTextStyle,
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          backgroundColor: "#ffffff",
          borderColor: "#cbd5e1",
          textStyle: { color: "#0f172a", fontSize: 12 },
          formatter: (params: unknown) => {
            const list = Array.isArray(params) ? params : [];
            const idx = list[0]?.dataIndex ?? 0;
            const step = steps[idx];
            if (!step) return "";
            const title = step.label.replace(/\n/g, " ");
            let html = `<div style="font-weight:600;margin-bottom:4px">${title}</div>`;
            html += `<div>Dampak / Snapshot: <b>${step.displayLabel} HC</b></div>`;
            if (step.categoryBreakdown && step.categoryBreakdown.length > 0) {
              html += `<div style="margin-top:6px;padding-top:4px;border-top:1px solid #e2e8f0;font-size:11px;color:#475569">`;
              for (const b of step.categoryBreakdown) {
                html += `<div>• ${b.category}: ${step.kind === "out" ? "-" : "+"}${b.count} HC</div>`;
              }
              html += `</div>`;
            }
            return html;
          },
        },
        grid: { left: 48, right: 20, top: 38, bottom: 52, containLabel: true },
        xAxis: {
          type: "category",
          data: steps.map((s) => s.label),
          axisLine: { lineStyle: { color: "#cbd5e1" } },
          axisTick: { show: false },
          axisLabel: { color: "#334155", fontSize: 11, interval: 0 },
        },
        yAxis: {
          type: "value",
          name: "Headcount (HC)",
          nameTextStyle: { color: "#64748b", fontSize: 11 },
          min: 0,
          splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
          axisLabel: { color: "#475569", fontSize: 11 },
        },
        series: [
          {
            name: "Base",
            type: "bar",
            stack: "waterfall",
            silent: true,
            itemStyle: { color: "transparent" },
            emphasis: { itemStyle: { color: "transparent" } },
            data: steps.map((s) => s.base),
          },
          {
            name: "Movement",
            type: "bar",
            stack: "waterfall",
            barMaxWidth: 44,
            label: {
              show: true,
              position: "top",
              color: "#0f172a",
              fontWeight: 600,
              fontSize: 11,
              formatter: (p: { dataIndex: number }) => steps[p.dataIndex]?.displayLabel ?? "",
            },
            data: steps.map((s) => ({
              value: s.barHeight,
              itemStyle: {
                color: colorForKind(s.kind),
                borderRadius: [4, 4, 0, 0],
                decal:
                  s.kind === "variance"
                    ? TARGET_SIM_DECAL
                    : cvdPatternMode && s.kind === "out"
                      ? TARGET_SIM_DECAL
                      : undefined,
              },
            })),
          },
        ],
      };
    }

    // 3. Revenue vs HC Combo (3 Perceptual-Honesty Modes: Stacked 2-Panel | Index = 100 | Dual Axis)
    if (spec.kind === "combo" && spec.series.length >= 2) {
      const revSeries = spec.series[0];
      const hcSeries = spec.series[1];
      const xLabels = spec.xAxisLabels.map((lbl, idx) => formatXAxisLabel(lbl, idx));

      if (comboMode === "stacked") {
        // Two synchronized zero-baseline panels — ZERO dual-axis distortion!
        return {
          aria: ariaConfig,
          animationDuration: 350,
          textStyle: baseTextStyle,
          axisPointer: { link: [{ xAxisIndex: "all" }] },
          tooltip: {
            trigger: "axis",
            backgroundColor: "#ffffff",
            borderColor: "#cbd5e1",
            textStyle: { color: "#0f172a", fontSize: 12 },
          },
          grid: [
            { left: 56, right: 24, top: 28, height: "34%", containLabel: false },
            { left: 56, right: 24, top: "58%", height: "30%", containLabel: false },
          ],
          xAxis: [
            {
              type: "category",
              gridIndex: 0,
              data: xLabels,
              axisTick: { show: false },
              axisLine: { lineStyle: { color: "#cbd5e1" } },
              axisLabel: { show: false },
            },
            {
              type: "category",
              gridIndex: 1,
              data: xLabels,
              axisTick: { show: false },
              axisLine: { lineStyle: { color: "#cbd5e1" } },
              axisLabel: { color: "#334155", fontSize: 11, fontWeight: 500 },
            },
          ],
          yAxis: [
            {
              type: "value",
              gridIndex: 0,
              min: 0,
              name: "Revenue (Rp triliun)",
              nameTextStyle: { color: SWP_COLORS.primaryBlue, fontSize: 11, fontWeight: 600 },
              splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
              axisLabel: { color: "#475569", fontSize: 10 },
            },
            {
              type: "value",
              gridIndex: 1,
              min: 0,
              name: "Headcount (HC)",
              nameTextStyle: { color: SWP_COLORS.contrastOrange, fontSize: 11, fontWeight: 600 },
              splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
              axisLabel: { color: "#475569", fontSize: 10 },
            },
          ],
          series: [
            {
              name: revSeries.name,
              type: "bar",
              xAxisIndex: 0,
              yAxisIndex: 0,
              barMaxWidth: 34,
              label: {
                show: true,
                position: "top",
                fontSize: 10,
                fontWeight: 600,
                color: "#1e3a8a",
                formatter: (p: { value: unknown }) =>
                  typeof p.value === "number" ? formatShortLabel(p.value, revSeries.unit) : "",
              },
              data: revSeries.values.map((val, idx) => ({
                value: val,
                itemStyle: {
                  color: SWP_COLORS.primaryBlue,
                  borderRadius: [4, 4, 0, 0],
                  ...(spec.targetSimulationFlags?.[idx]
                    ? { decal: TARGET_SIM_DECAL, borderColor: "#1e3a8a", borderType: "dashed" as const, borderWidth: 1.5 }
                    : {}),
                },
              })),
            },
            {
              name: hcSeries.name,
              type: "line",
              xAxisIndex: 1,
              yAxisIndex: 1,
              symbol: "diamond",
              symbolSize: 8,
              lineStyle: { width: 2.5, color: SWP_COLORS.contrastOrange },
              itemStyle: { color: SWP_COLORS.contrastOrange },
              label: {
                show: true,
                position: "top",
                fontSize: 10,
                fontWeight: 600,
                color: SWP_COLORS.contrastOrange,
                formatter: (p: { value: unknown }) =>
                  typeof p.value === "number" ? formatShortLabel(p.value, hcSeries.unit) : "",
              },
              data: hcSeries.values.map((val, idx) => ({
                value: val,
                symbol: spec.targetSimulationFlags?.[idx] ? "emptyDiamond" : "diamond",
              })),
            },
          ],
        };
      }

      if (comboMode === "indexed") {
        const indexedSeries = spec.series.map((s, sIdx) => {
          const firstValid = s.values.find((v) => v !== null && v > 0) ?? 1;
          return {
            name: `${s.name} (Index)`,
            type: "line" as const,
            smooth: false,
            symbol: sIdx === 0 ? "circle" : "diamond",
            symbolSize: 8,
            lineStyle: { width: 2.5, color: s.color, type: sIdx === 1 ? ("dashed" as const) : ("solid" as const) },
            itemStyle: { color: s.color },
            label: {
              show: true,
              position: sIdx === 0 ? ("top" as const) : ("bottom" as const),
              fontSize: 10,
              fontWeight: 600,
              color: s.color,
              formatter: (p: { value: unknown }) =>
                typeof p.value === "number" ? `${Math.round(p.value)}` : "",
            },
            markLine:
              sIdx === 0
                ? {
                    silent: true,
                    symbol: "none",
                    lineStyle: { type: "dashed" as const, color: "#94a3b8" },
                    label: { formatter: "Baseline = 100", fontSize: 10, color: "#64748b" },
                    data: [{ yAxis: 100 }],
                  }
                : undefined,
            data: s.values.map((v) =>
              v !== null ? Math.round((v / firstValid) * 1000) / 10 : null
            ),
          };
        });

        return {
          aria: ariaConfig,
          animationDuration: 350,
          textStyle: baseTextStyle,
          tooltip: {
            trigger: "axis",
            backgroundColor: "#ffffff",
            borderColor: "#cbd5e1",
            textStyle: { color: "#0f172a", fontSize: 12 },
          },
          legend: { top: 4, textStyle: { color: "#334155", fontSize: 11 } },
          grid: { left: 48, right: 24, top: 44, bottom: 28, containLabel: true },
          xAxis: {
            type: "category",
            data: xLabels,
            axisLine: { lineStyle: { color: "#cbd5e1" } },
            axisTick: { show: false },
          },
          yAxis: {
            type: "value",
            name: `Index (${spec.xAxisLabels[0] ?? "Base"} = 100)`,
            nameTextStyle: { color: "#64748b", fontSize: 11 },
            splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
          },
          series: indexedSeries,
        };
      }

      // Signposted Dual Axis (explicit opt-in)
      return {
        aria: ariaConfig,
        animationDuration: 350,
        textStyle: baseTextStyle,
        tooltip: {
          trigger: "axis",
          backgroundColor: "#ffffff",
          borderColor: "#cbd5e1",
          textStyle: { color: "#0f172a", fontSize: 12 },
        },
        legend: { top: 4, textStyle: { color: "#334155", fontSize: 11 } },
        grid: { left: 48, right: 48, top: 46, bottom: 28, containLabel: true },
        xAxis: {
          type: "category",
          data: xLabels,
          axisLine: { lineStyle: { color: "#cbd5e1" } },
          axisTick: { show: false },
        },
        yAxis: [
          {
            type: "value",
            name: spec.yAxisLabel,
            min: 0,
            nameTextStyle: { color: SWP_COLORS.primaryBlue, fontSize: 11, fontWeight: 600 },
            axisLabel: { color: SWP_COLORS.primaryBlue, fontSize: 11 },
            splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
          },
          {
            type: "value",
            name: spec.secondaryYAxisLabel ?? "HC",
            min: 0,
            nameTextStyle: { color: SWP_COLORS.contrastOrange, fontSize: 11, fontWeight: 600 },
            axisLabel: { color: SWP_COLORS.contrastOrange, fontSize: 11 },
            splitLine: { show: false },
          },
        ],
        series: spec.series.map((s) => ({
          name: s.name,
          type: s.type,
          yAxisIndex: s.yAxisIndex ?? 0,
          barMaxWidth: 36,
          symbol: s.type === "line" ? "diamond" : "circle",
          symbolSize: 8,
          itemStyle: {
            color: s.color,
            borderRadius: s.type === "bar" ? [4, 4, 0, 0] : undefined,
          },
          lineStyle: s.type === "line" ? { width: 2.5, color: s.color } : undefined,
          label: {
            show: true,
            position: "top",
            fontSize: 10,
            fontWeight: 600,
            color: s.type === "bar" ? "#1e3a8a" : SWP_COLORS.contrastOrange,
            formatter: (p: { value: unknown }) =>
              typeof p.value === "number" ? formatShortLabel(p.value, s.unit) : "",
          },
          data: s.values.map((val, idx) =>
            s.type === "bar" && spec.targetSimulationFlags?.[idx]
              ? {
                  value: val,
                  itemStyle: {
                    color: s.color,
                    borderRadius: [4, 4, 0, 0],
                    decal: TARGET_SIM_DECAL,
                    borderColor: "#1e3a8a",
                    borderType: "dashed" as const,
                    borderWidth: 1.5,
                  },
                }
              : val
          ),
        })),
      };
    }

    // 4. Horizontal Bar chart (Multi-BU ranked comparison)
    if (spec.kind === "bar") {
      return {
        aria: ariaConfig,
        animationDuration: 350,
        textStyle: baseTextStyle,
        tooltip: {
          trigger: "axis",
          axisPointer: { type: "shadow" },
          backgroundColor: "#ffffff",
          borderColor: "#cbd5e1",
          textStyle: { color: "#0f172a", fontSize: 12 },
          formatter: (params: unknown) => {
            const list = Array.isArray(params) ? params : [];
            if (list.length === 0) return "";
            const header = `<div style="font-weight:600;margin-bottom:4px">${list[0].axisValue}</div>`;
            const lines = list
              .map(
                (item: { marker: string; seriesName: string; value: number }) =>
                  `<div>${item.marker} ${item.seriesName}: <b>${formatChartValue(item.value, spec.unit)}</b></div>`
              )
              .join("");
            return header + lines;
          },
        },
        legend:
          spec.series.length > 1
            ? { top: 4, textStyle: { color: "#334155", fontSize: 11 } }
            : undefined,
        grid: {
          left: 16,
          right: 72,
          top: spec.series.length > 1 ? 36 : 16,
          bottom: 24,
          containLabel: true,
        },
        xAxis: {
          type: "value",
          min: 0,
          name: spec.yAxisLabel,
          nameLocation: "middle",
          nameGap: 26,
          nameTextStyle: { color: "#64748b", fontSize: 11 },
          splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
          axisLabel: { color: "#475569", fontSize: 11 },
        },
        yAxis: {
          type: "category",
          inverse: true,
          data: spec.xAxisLabels,
          axisLine: { lineStyle: { color: "#cbd5e1" } },
          axisTick: { show: false },
          axisLabel: { color: "#1e293b", fontSize: 11, fontWeight: 500 },
        },
        series: spec.series.map((s) => ({
          name: s.name,
          type: "bar",
          barMaxWidth: 22,
          itemStyle: { color: s.color, borderRadius: [0, 4, 4, 0] },
          label: {
            show: true,
            position: "right",
            color: "#0f172a",
            fontWeight: 600,
            fontSize: 11,
            formatter: (p: { value: unknown }) =>
              typeof p.value === "number" ? formatShortLabel(p.value, s.unit) : "",
          },
          data: s.values,
        })),
      };
    }

    // 5. Standard SWP Column or Line Chart (Slide 3A / 3B) with FY2026 Simulation Hatch/Hollow Marker
    const activeType = spec.supportsChartTypeToggle ? chartOverride : spec.kind;
    const isLine = activeType === "line";
    const xLabels = spec.xAxisLabels.map((lbl, idx) => formatXAxisLabel(lbl, idx));

    return {
      aria: ariaConfig,
      animationDuration: 350,
      textStyle: baseTextStyle,
      tooltip: {
        trigger: "axis",
        axisPointer: { type: isLine ? "line" : "shadow" },
        backgroundColor: "#ffffff",
        borderColor: "#cbd5e1",
        textStyle: { color: "#0f172a", fontSize: 12 },
        formatter: (params: unknown) => {
          const list = Array.isArray(params) ? params : [];
          if (list.length === 0) return "";
          const idx = list[0].dataIndex ?? 0;
          const simBadge = spec.targetSimulationFlags?.[idx]
            ? ` <span style="color:#b45309;font-weight:600">(Simulasi Target)</span>`
            : "";
          const header = `<div style="font-weight:600;margin-bottom:4px">FY${spec.xAxisLabels[idx] ?? list[0].axisValue}${simBadge}</div>`;
          const lines = list
            .map(
              (item: { marker: string; seriesName: string; value: number }) =>
                `<div>${item.marker} ${item.seriesName}: <b>${formatChartValue(item.value, spec.unit)}</b></div>`
            )
            .join("");
          return header + lines;
        },
      },
      legend:
        spec.series.length > 1
          ? { top: 4, textStyle: { color: "#334155", fontSize: 11 } }
          : undefined,
      grid: {
        left: 44,
        right: 20,
        top: spec.series.length > 1 ? 42 : 34,
        bottom: 28,
        containLabel: true,
      },
      xAxis: {
        type: "category",
        data: xLabels,
        axisLine: { lineStyle: { color: "#cbd5e1" } },
        axisTick: { show: false },
        axisLabel: { color: "#334155", fontSize: 12, fontWeight: 500 },
      },
      yAxis: {
        type: "value",
        min: 0, // Perceptual honesty: bars & standard SWP columns ALWAYS start at zero
        name: spec.yAxisLabel,
        nameTextStyle: { color: "#64748b", fontSize: 11 },
        splitLine: { lineStyle: { color: "#e2e8f0", type: "dashed" } },
        axisLabel: { color: "#475569", fontSize: 11 },
      },
      series: spec.series.map((s) => ({
        name: s.name,
        type: isLine ? "line" : "bar",
        barMaxWidth: 46,
        symbol: "circle",
        symbolSize: 8,
        itemStyle: {
          color: s.color,
          borderRadius: isLine ? undefined : [5, 5, 0, 0],
        },
        lineStyle: isLine ? { width: 2.8, color: s.color } : undefined,
        areaStyle: isLine
          ? {
              color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: "rgba(29, 78, 216, 0.14)" },
                { offset: 1, color: "rgba(29, 78, 216, 0.01)" },
              ]),
            }
          : undefined,
        label: {
          show: true,
          position: "top",
          distance: 6,
          color: "#0f172a",
          fontWeight: 650,
          fontSize: 11,
          formatter: (p: { value: unknown }) =>
            typeof p.value === "number" ? formatShortLabel(p.value, s.unit) : "",
        },
        data: s.values.map((val, idx) => {
          const isSim = Boolean(spec.targetSimulationFlags?.[idx]);
          if (!isSim) return val;
          if (isLine) {
            return {
              value: val,
              symbol: "emptyCircle",
              symbolSize: 10,
              itemStyle: { color: "#ffffff", borderColor: s.color, borderWidth: 2.5 },
            };
          }
          return {
            value: val,
            itemStyle: {
              color: s.color,
              borderRadius: [5, 5, 0, 0],
              decal: TARGET_SIM_DECAL,
              borderColor: "#1e3a8a",
              borderType: "dashed" as const,
              borderWidth: 1.5,
            },
          };
        }),
      })),
    };
  }, [spec, chartOverride, comboMode, cvdPatternMode, isSmallMultiplesGrid]);

  useEffect(() => {
    if (viewMode !== "chart" || isSmallMultiplesGrid || !echartsOption || !containerRef.current) {
      return;
    }

    const instance = echarts.init(containerRef.current);
    chartInstanceRef.current = instance;
    instance.setOption(echartsOption, true);

    const observer = new ResizeObserver(() => {
      instance.resize();
    });
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      instance.dispose();
      chartInstanceRef.current = null;
    };
  }, [echartsOption, viewMode, isSmallMultiplesGrid]);

  /**
   * Executive Slide-Ready PNG Export:
   * Composites chart title, takeaway, high-DPI chart image, AND mandatory Rule 2 provenance footer
   * so source/dummy labels never get stripped when pasted into HR PowerPoint decks.
   */
  const handleExportSlidePng = async () => {
    const padX = 48;
    const headerH = spec.takeaway ? 132 : 96;
    const footerH = 74;

    let bodyHeight = 0;
    let width = 1200;
    let chartImg: HTMLImageElement | null = null;

    if (isSmallMultiplesGrid && spec.smallMultiples) {
      const cols = 3;
      const rowsCount = Math.ceil(spec.smallMultiples.length / cols);
      bodyHeight = rowsCount * 164 + 28;
    } else {
      const instance = chartInstanceRef.current;
      if (!instance) return;
      const rawChartDataUrl = instance.getDataURL({
        type: "png",
        pixelRatio: 2,
        backgroundColor: "#ffffff",
      });
      chartImg = new Image();
      chartImg.src = rawChartDataUrl;
      await new Promise<void>((resolve, reject) => {
        chartImg!.onload = () => resolve();
        chartImg!.onerror = () => reject(new Error("Failed to load chart image"));
      });
      width = Math.max(1120, chartImg.width + padX * 2);
      bodyHeight = chartImg.height;
    }

    const height = headerH + bodyHeight + footerH;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Background & Top SWP Accent
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#1d4ed8";
    ctx.fillRect(0, 0, width, 8);

    // Header Title & Takeaway
    ctx.fillStyle = "#64748b";
    ctx.font = "600 18px Segoe UI, Inter, sans-serif";
    ctx.fillText("LANTIP  •  STRATEGIC WORKFORCE PLANNING VISUAL", padX, 40);

    ctx.fillStyle = "#0f172a";
    ctx.font = "700 28px Segoe UI, Inter, sans-serif";
    ctx.fillText(spec.title, padX, 76);

    if (spec.takeaway) {
      ctx.fillStyle = "#334155";
      ctx.font = "400 19px Segoe UI, Inter, sans-serif";
      const lines = wrapCanvasText(ctx, spec.takeaway, width - padX * 2).slice(0, 2);
      lines.forEach((line, i) => ctx.fillText(line, padX, 106 + i * 24));
    }

    // Body: either ECharts image or Small Multiples 10-BU Canvas grid
    if (isSmallMultiplesGrid && spec.smallMultiples) {
      const cols = 3;
      const gap = 18;
      const tileW = Math.floor((width - padX * 2 - gap * (cols - 1)) / cols);
      const tileH = 148;
      spec.smallMultiples.forEach((panel, idx) => {
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const x0 = padX + col * (tileW + gap);
        const y0 = headerH + 8 + row * (tileH + 16);

        ctx.fillStyle = "#f8fafc";
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1.5;
        ctx.fillRect(x0, y0, tileW, tileH);
        ctx.strokeRect(x0, y0, tileW, tileH);

        ctx.fillStyle = "#0f172a";
        ctx.font = "700 15px Segoe UI, Inter, sans-serif";
        ctx.fillText(panel.displayName.slice(0, 28), x0 + 12, y0 + 24);
        ctx.fillStyle = "#64748b";
        ctx.font = "400 12px Segoe UI, Inter, sans-serif";
        ctx.fillText(panel.industry, x0 + 12, y0 + 42);
        ctx.fillStyle = "#1d4ed8";
        ctx.font = "700 13px Segoe UI, Inter, sans-serif";
        ctx.fillText(panel.latestFormatted, x0 + 12, y0 + tileH - 12);
        if (panel.changePct) {
          ctx.fillStyle = "#334155";
          ctx.fillText(panel.changePct, x0 + tileW - 64, y0 + 24);
        }

        const validVals = panel.values.filter((v): v is number => v !== null);
        const maxY = Math.max(
          0.01,
          (useSharedScale ? sharedSmallMultiplesMax : Math.max(...validVals, 1)) * 1.12
        );
        const px = x0 + 14;
        const py = y0 + 54;
        const pw = tileW - 28;
        const ph = 56;
        ctx.strokeStyle = "#cbd5e1";
        ctx.beginPath();
        ctx.moveTo(px, py + ph);
        ctx.lineTo(px + pw, py + ph);
        ctx.stroke();

        const enc = INDUSTRY_VISUAL_ENCODING[panel.industry] ?? { color: SWP_COLORS.primaryBlue };
        ctx.strokeStyle = enc.color;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        panel.values.forEach((v, i) => {
          if (v === null) return;
          const cx = px + (i / Math.max(1, panel.values.length - 1)) * pw;
          const cy = py + ph - (Math.max(0, v) / maxY) * ph;
          if (i === 0) ctx.moveTo(cx, cy);
          else ctx.lineTo(cx, cy);
        });
        ctx.stroke();
      });
    } else if (chartImg) {
      const chartX = Math.round((width - chartImg.width) / 2);
      ctx.drawImage(chartImg, chartX, headerH);
    }

    // Mandatory Provenance Footer
    const footerY = headerH + bodyHeight;
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, footerY, width, footerH);
    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, footerY);
    ctx.lineTo(width, footerY);
    ctx.stroke();

    ctx.fillStyle = "#334155";
    ctx.font = "600 17px Segoe UI, Inter, sans-serif";
    ctx.fillText(
      `${spec.provenance.period}  •  Satuan: ${spec.unit}  •  Sumber: ${spec.provenance.source}  •  Status: ${spec.provenance.datasetStatus}`,
      padX,
      footerY + 32
    );

    ctx.fillStyle = "#64748b";
    ctx.font = "400 15px Segoe UI, Inter, sans-serif";
    ctx.fillText(
      "Human-owned SWP decision support (Owner: SWP Sr Expert • Approver: OE Division Head). *FY2026 = simulasi target.",
      padX,
      footerY + 56
    );

    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    const safeName = spec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60);
    link.download = `lantip-slide-${safeName}.png`;
    link.click();
  };

  const handleExportCsv = () => {
    const headers = spec.tableColumns.map((c) => `"${c.label.replace(/"/g, '""')}"`).join(",");
    const rows = spec.tableRows.map((r) =>
      spec.tableColumns
        .map((c) => {
          const val = r[c.key] ?? "";
          return `"${String(val).replace(/"/g, '""')}"`;
        })
        .join(",")
    );
    const csvContent = "\uFEFF" + [headers, ...rows].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    const safeName = spec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60);
    link.download = `lantip-${safeName}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const chartHeight =
    spec.kind === "bar"
      ? Math.max(260, spec.xAxisLabels.length * 34 + 64)
      : spec.kind === "combo" && comboMode === "stacked"
        ? 360
        : spec.kind === "portfolio_scatter"
          ? 350
          : spec.kind === "forecast_fan"
            ? 340
            : compact
              ? 250
              : 295;

  return (
    <section
      className="mt-3 rounded-xl border border-slate-200 bg-white shadow-xs overflow-hidden"
      aria-label={spec.title}
    >
      {spec.ariaSummary && <p className="sr-only">{spec.ariaSummary}</p>}

      {/* Header & Controls */}
      <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2 w-2 rounded-full bg-blue-600 shrink-0" />
            <h4 className="text-sm font-bold text-slate-900 leading-snug">{spec.title}</h4>
          </div>
          {spec.takeaway && (
            <p className="mt-1 text-xs font-medium text-slate-700 leading-relaxed">
              {spec.takeaway}
            </p>
          )}
          <p className="mt-0.5 text-[11px] text-slate-500">{spec.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {spec.supportsChartTypeToggle && viewMode === "chart" && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setChartOverride("column")}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  chartOverride === "column"
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
                title="Tampilan Column Chart (Standar SWP)"
              >
                <BarChart3 className="h-3.5 w-3.5" />
                Bar
              </button>
              <button
                type="button"
                onClick={() => setChartOverride("line")}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  chartOverride === "line"
                    ? "bg-blue-600 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
                title="Tampilan Line Chart"
              >
                <LineChart className="h-3.5 w-3.5" />
                Line
              </button>
            </div>
          )}

          {/* Perceptual Honesty Switcher for Combo (2 Panel | Index = 100 | Dual Axis) */}
          {spec.kind === "combo" && viewMode === "chart" && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              {[
                { id: "stacked", label: "2 Panel", icon: LayoutGrid },
                { id: "indexed", label: "Index=100", icon: Scale },
                { id: "dual", label: "Dual Axis", icon: LineChart },
              ].map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setComboMode(m.id as typeof comboMode)}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                      comboMode === m.id
                        ? "bg-blue-600 text-white"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                    {m.label}
                  </button>
                );
              })}
            </div>
          )}

          {/* Shared Axis vs Own Axis toggle for 10-BU Small Multiples */}
          {spec.supportsSharedAxisToggle && isSmallMultiplesGrid && viewMode === "chart" && (
            <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setUseSharedScale(true)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  useSharedScale ? "bg-blue-600 text-white" : "text-slate-600 hover:bg-slate-100"
                }`}
                title="Skala Y sama di semua BU (jujur secara besaran)"
              >
                Skala Seragam
              </button>
              <button
                type="button"
                onClick={() => setUseSharedScale(false)}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition ${
                  !useSharedScale ? "bg-amber-600 text-white" : "text-slate-600 hover:bg-slate-100"
                }`}
                title="Skala Y mandiri tiap BU untuk melihat bentuk tren BU kecil"
              >
                Skala Mandiri
              </button>
            </div>
          )}

          {!isSmallMultiplesGrid && viewMode === "chart" && (
            <button
              type="button"
              onClick={() => setCvdPatternMode((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
                cvdPatternMode
                  ? "border-blue-600 bg-blue-50 text-blue-700"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
              }`}
              title="Aktifkan pola tekstur CVD / ramah cetak hitam-putih"
            >
              <Eye className="h-3.5 w-3.5" />
              CVD
            </button>
          )}

          <button
            type="button"
            onClick={() => setViewMode((m) => (m === "chart" ? "table" : "chart"))}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-100 transition"
            title="Toggle tampilan tabel data aksesibel"
          >
            <TableIcon className="h-3.5 w-3.5" />
            {viewMode === "chart" ? "Tabel" : "Grafik"}
          </button>

          {viewMode === "chart" && (
            <button
              type="button"
              onClick={handleExportSlidePng}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 transition"
              title="Export Slide-Ready PNG (lengkap judul, takeaway, sumber & status data)"
            >
              <Download className="h-3.5 w-3.5" />
              Slide PNG
            </button>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 transition"
            title="Export data CSV"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            CSV
          </button>
        </div>
      </div>

      {/* Simulation Visual Legend Strip when FY2026 target simulation is present */}
      {viewMode === "chart" && (hasTargetSimPoint || isSmallMultiplesGrid) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white px-4 py-1.5 text-[11px] text-slate-500">
          <div className="flex items-center gap-4">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-blue-700" />
              Historis (Dummy)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-2.5 w-2.5 rounded-xs border border-dashed border-blue-800"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(45deg, #1d4ed8, #1d4ed8 2px, #ffffff 2px, #ffffff 4px)",
                }}
              />
              <span>
                <strong>*FY2026</strong> = Simulasi Target (arsir / titik berongga)
              </span>
            </span>
          </div>
          {isSmallMultiplesGrid && !useSharedScale && (
            <span className="rounded bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
              Peringatan Skala: sumbu Y mandiri per panel (bukan untuk membandingkan tinggi absolut)
            </span>
          )}
        </div>
      )}

      {/* Chart / Small Multiples Grid / Accessible Table */}
      <div className="px-3 py-3">
        {viewMode === "table" ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse tabular-nums">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  {spec.tableColumns.map((col) => (
                    <th key={col.key} className="px-3 py-2 font-semibold">
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {spec.tableRows.map((row, idx) => (
                  <tr key={idx} className="border-b border-slate-100 hover:bg-slate-50/70">
                    {spec.tableColumns.map((col) => (
                      <td key={col.key} className="px-3 py-2 text-slate-800">
                        {row[col.key] !== null && row[col.key] !== undefined
                          ? String(row[col.key])
                          : "-"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : isSmallMultiplesGrid ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 p-1">
            {spec.smallMultiples!.map((panel) => (
              <SmallMultipleTile
                key={panel.buCode}
                panel={panel}
                sharedMax={sharedSmallMultiplesMax}
                useSharedScale={useSharedScale}
                unit={spec.unit}
              />
            ))}
          </div>
        ) : (
          <div
            ref={containerRef}
            style={{ width: "100%", height: `${chartHeight}px` }}
            role="img"
            aria-label={spec.ariaSummary ?? spec.title}
          />
        )}
      </div>

      {/* Provenance & Governance Notes Footer */}
      <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-2.5 text-[11px] text-slate-600 space-y-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium text-slate-700">
          <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-700 border border-blue-100">
            {spec.provenance.period}
          </span>
          <span>•</span>
          <span>Satuan: {spec.unit}</span>
          <span>•</span>
          <span>Sumber: {spec.provenance.source}</span>
          <span>•</span>
          <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800 border border-amber-200 font-semibold">
            {spec.provenance.datasetStatus}
          </span>
        </div>
        {spec.notes.length > 0 && (
          <div className="flex items-start gap-1.5 text-[11px] text-slate-500">
            <Info className="h-3.5 w-3.5 shrink-0 mt-0.5 text-slate-400" />
            <span>{spec.notes[0]}</span>
          </div>
        )}
      </div>
    </section>
  );
}
