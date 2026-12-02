"use client";

import React, { memo, useRef, useState } from "react";
import Image from "next/image";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { SwpChartCardLazy } from "./SwpChartCardLazy";
import { CompetitorBenchmarkCardLazy } from "./CompetitorBenchmarkCardLazy";
import { IndustryOutlookCard } from "./IndustryOutlookCard";
import type {
  CompetitorBenchmarkSpec,
  IndustryOutlookSpec,
  SuggestedQuestion,
  SwpChartSpec,
} from "@/lib/types";
import type { Presentation } from "@/lib/presentation";
import { completeAnswerSections } from "@/lib/answer-sections";

export interface DisplayChatMessage {
  id: string;
  role: "user" | "assistant" | string;
  content: string;
  parts?: Array<{
    type: string;
    toolInvocation?: {
      toolName: string;
      state: string;
      result?: Record<string, unknown>;
    };
  }>;
  storedToolPayloads?: Array<{
    toolName: string;
    result?: Record<string, unknown>;
  }> | null;
}

function friendlyToolLabel(toolName: string): string {
  switch (toolName) {
    case "preparePowerPoint":
      return "Menyusun slide PowerPoint...";
    case "getSwpMetrics":
      return "Mengambil metrik SWP dari PostgreSQL...";
    case "generateSwpChart":
      return "Menyusun chart standar SWP (siap export PDF/PPT)...";
    case "generateBusinessOverviewSlide":
      return "Menyusun 1-Slide Business Overview (4 chart + kalkulasi % forecast)...";
    case "compareBusinessUnits":
      return "Membandingkan Business Unit & memeriksa Rule 3...";
    case "generatePortfolioVisual":
      return "Menyusun visualisasi portofolio 10 BU (Small Multiples / Scatter)...";
    case "getHcWaterfall":
      return "Memeriksa data transaksi HC Movement (Waterfall)...";
    case "getIndustryOutlook":
      return "Mengambil prospek industri terverifikasi (2027–2029)...";
    case "getPortfolioOverview":
      return "Membaca daftar BU & SWP Metric Guide...";
    case "forecastSwpWithGlobalEconomy":
      return "Menjalankan prediksi SWP 2027–2029 berbasis data ekonomi global (IMF & World Bank)...";
    case "getGlobalEconomicIndicators":
      return "Membaca indikator ekonomi global IMF WEO & World Bank dari PostgreSQL...";
    case "benchmarkCompetitors":
      return "Menarik data terverifikasi kompetitor (IDX / Annual Report 3 tahun)...";
    default:
      return "Memproses data SWP...";
  }
}

function extractToolOutputs(message: DisplayChatMessage) {
  const charts: SwpChartSpec[] = [];
  const benchmarks: CompetitorBenchmarkSpec[] = [];
  const outlooks: IndustryOutlookSpec[] = [];
  const governanceAlerts: string[] = [];
  let suggestedQuestions: SuggestedQuestion[] = [];
  const runningTools: string[] = [];
  let presentation: Presentation | undefined;

  const collectResult = (res: Record<string, unknown> | undefined) => {
    if (!res || typeof res !== "object") return;
    if (res.presentation && typeof res.presentation === "object") {
      presentation = res.presentation as Presentation;
    }
    if (res.benchmark && typeof res.benchmark === "object") {
      benchmarks.push(res.benchmark as CompetitorBenchmarkSpec);
    } else if (res.chart && typeof res.chart === "object") {
      charts.push(res.chart as SwpChartSpec);
    }
    if (res.outlook && typeof res.outlook === "object") {
      outlooks.push(res.outlook as IndustryOutlookSpec);
    }
    if (res.crossIndustryMppWarning === true) {
      governanceAlerts.push(
        "Rule 3 (Cross-Industry Guard): Perbandingan Revenue/HC lintas industri bersifat deskriptif saja dan tidak boleh digunakan langsung untuk menjustifikasi MPP."
      );
    }
    if (res.status === "MOVEMENT_DATA_UNAVAILABLE" && typeof res.governanceNotice === "string") {
      governanceAlerts.push(res.governanceNotice);
    }
    if (Array.isArray(res.suggestedQuestions) && res.suggestedQuestions.length > 0) {
      suggestedQuestions = res.suggestedQuestions as SuggestedQuestion[];
    }
  };

  if (Array.isArray(message.parts)) {
    for (const part of message.parts) {
      if (part.type !== "tool-invocation" || !part.toolInvocation) continue;
      if (part.toolInvocation.state !== "result") {
        runningTools.push(part.toolInvocation.toolName);
        continue;
      }
      collectResult(part.toolInvocation.result);
    }
  }

  // Fallback for messages restored from PostgreSQL chat_messages.tool_payloads
  if (
    charts.length === 0 &&
    benchmarks.length === 0 &&
    outlooks.length === 0 &&
    !presentation &&
    Array.isArray(message.storedToolPayloads)
  ) {
    for (const item of message.storedToolPayloads) {
      collectResult(item.result);
    }
  }

  for (const slide of presentation?.slides ?? []) {
    if (slide.chart && !charts.some(chart => chart.id === slide.chart?.id)) {
      charts.push(slide.chart);
    }
  }

  return { charts, benchmarks, outlooks, governanceAlerts, suggestedQuestions, runningTools, presentation };
}

interface ChatMessageBubbleProps {
  message: DisplayChatMessage;
  question?: string;
  isLastMessage: boolean;
  isBusy: boolean;
  onSendPrompt: (prompt: string) => void;
  onRegenerate?: () => void;
}

export const ChatMessageBubble = memo(function ChatMessageBubble({
  message,
  question,
  isLastMessage,
  isBusy,
  onSendPrompt,
  onRegenerate,
}: ChatMessageBubbleProps) {
  const [copied, setCopied] = useState(false);
  const [downloading, setDownloading] = useState<"pptx" | "pdf" | null>(null);
  const previews = useRef(new Map<string, () => Promise<string | undefined>>());
  const benchmarkCharts = useRef(new Map<string, SwpChartSpec>());
  const registerBenchmarkChart = React.useCallback((id: string, chart?: SwpChartSpec) => {
    if (chart) benchmarkCharts.current.set(id, chart);
    else benchmarkCharts.current.delete(id);
  }, []);
  const registerPreview = React.useCallback((id: string, capture?: () => Promise<string | undefined>) => {
    if (capture) previews.current.set(id, capture);
    else previews.current.delete(id);
  }, []);
  const [downloadError, setDownloadError] = useState("");
  const isUser = message.role === "user";

  const { charts, benchmarks, outlooks, governanceAlerts, suggestedQuestions, runningTools, presentation } =
    extractToolOutputs(message);

  const canDownload = (!isLastMessage || !isBusy) &&
    Boolean(message.content.trim() || presentation || charts.length || benchmarks.length || outlooks.length || governanceAlerts.length);
  const answer = !isUser && canDownload ? completeAnswerSections(message.content, question) : message.content;
  const handleDownloadPresentation = async (format: "pptx" | "pdf") => {
    if (!canDownload || downloading) return;
    setDownloading(format);
    setDownloadError("");
    try {
      const { collectReplyExport } = await import("@/lib/reply-export");
      const response = await collectReplyExport({
        content: answer, question, presentation, charts, benchmarks, outlooks, governanceAlerts,
      }, previews.current, benchmarkCharts.current);
      const send = (visuals: typeof response.visuals) => fetch("/api/swp/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format, response: { ...response, visuals } }),
      });
      let res = await send(response.visuals);
      if (res.status === 413 && response.visuals.length) res = await send([]);
      if (!res.ok) {
        const problem = await res.json().catch(() => ({}));
        throw new Error(problem.error || `Gagal mengunduh ${format.toUpperCase()} (HTTP ${res.status}).`);
      }

      const url = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = res.headers.get("Content-Disposition")?.match(/filename="([^"]+)"/)?.[1] ?? `lantip.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 15_000);
    } catch (err) {
      setDownloadError(err instanceof Error ? err.message : "Gagal mengunduh jawaban.");
    } finally {
      setDownloading(null);
    }
  };

  const handleCopy = async () => {
    if (!answer) return;
    try {
      await navigator.clipboard.writeText(answer);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable in restricted context
    }
  };

  return (
    <article
      className={`flex items-start gap-3 ${isUser ? "justify-end" : "justify-start"}`}
      aria-label={isUser ? "Pesan Anda" : "Jawaban LANTIP"}
    >
      {!isUser && (
        <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full border border-blue-100 bg-blue-50 mt-0.5">
          <Image
            src="/lantip-avatar.png"
            alt="Avatar LANTIP"
            width={36}
            height={36}
            className="h-full w-full object-cover object-top"
          />
        </div>
      )}

      <div
        className={
          isUser
            ? "max-w-[84%] sm:max-w-[78%] rounded-2xl rounded-tr-sm bg-blue-700 px-4 py-2.5 text-sm text-white shadow-xs"
            : "min-w-0 flex-1 max-w-[94%] space-y-2"
        }
      >
        {isUser ? (
          <div className="whitespace-pre-wrap leading-relaxed">{message.content}</div>
        ) : (
          <div className="group rounded-2xl rounded-tl-sm border border-slate-200 bg-white px-4 py-3.5 shadow-2xs">
            {/* Active Tool Execution Indicators */}
            {runningTools.length > 0 && (
              <div role="status" aria-live="polite" className="mb-2 flex flex-wrap gap-1.5">
                {runningTools.map((t, i) => (
                  <span
                    key={`${t}-${i}`}
                    className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-100 px-2.5 py-1 text-[11px] font-medium text-blue-700"
                  >
                    <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                    {friendlyToolLabel(t)}
                  </span>
                ))}
              </div>
            )}

            {/* Governance Callout Banners */}
            {governanceAlerts.length > 0 && (
              <div role="alert" className="mb-3 space-y-1.5">
                {governanceAlerts.map((alertText, i) => (
                  <div
                    key={i}
                    className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/90 px-3 py-2 text-xs text-amber-950"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-600" aria-hidden="true" />
                    <span>{alertText}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Assistant Markdown Response */}
            {answer && (
              <div className="lantip-prose text-sm text-slate-800">
                <ReactMarkdown remarkPlugins={[remarkGfm]}>{answer}</ReactMarkdown>
              </div>
            )}

            {canDownload && (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {(["pptx", "pdf"] as const).map(format => (
                  <button
                    key={format}
                    type="button"
                    onClick={() => void handleDownloadPresentation(format)}
                    disabled={downloading !== null}
                    aria-busy={downloading === format}
                    title={`Unduh seluruh jawaban sebagai ${format === "pptx" ? "PowerPoint" : "PDF"}`}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-3 py-2 text-xs font-medium text-white hover:bg-blue-800 focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-60"
                  >
                    {downloading === format ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
                    {format === "pptx" ? "Unduh PPT" : "Unduh PDF"}
                  </button>
                ))}
                {downloadError && <p role="alert" className="mt-1 text-xs text-red-700">{downloadError}</p>}
              </div>
            )}

            {/* Inline Lazy-Loaded Competitor Benchmark Cards (Table + Multi-Metric Chart + 3-Yr History + Sources) */}
            {benchmarks.map((benchSpec) => (
              <CompetitorBenchmarkCardLazy key={benchSpec.id} spec={benchSpec} onChartChange={registerBenchmarkChart} />
            ))}

            {/* Inline Lazy-Loaded Interactive SWP ECharts Cards */}
            {charts.map((chartSpec) => (
              <SwpChartCardLazy key={chartSpec.id} spec={chartSpec} inReply onPreview={registerPreview} />
            ))}

            {/* Inline P2 Verified Industry Outlook Cards */}
            {outlooks.map((outlookSpec, oIdx) => (
              <IndustryOutlookCard
                key={`${outlookSpec.outlookIndustry}-${oIdx}`}
                spec={outlookSpec}
              />
            ))}

            {/* Subtle Utility Actions (Copy / Regenerate) */}
            {!isBusy && answer && (
              <div className="mt-2.5 flex items-center gap-2 pt-1.5 text-[11px] text-slate-400">
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600 transition"
                  aria-label="Salin jawaban LANTIP"
                >
                  {copied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                      <span className="text-emerald-700 font-medium">Tersalin</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Salin</span>
                    </>
                  )}
                </button>

                {isLastMessage && onRegenerate && (
                  <button
                    type="button"
                    onClick={onRegenerate}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600 transition"
                    aria-label="Hasilkan ulang jawaban terakhir"
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Ulangi</span>
                  </button>
                )}
              </div>
            )}

            {/* Suggested Follow-up Questions (shown on latest assistant reply) */}
            {isLastMessage && !isBusy && suggestedQuestions.length > 0 && (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Pertanyaan lanjutan yang disarankan
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {suggestedQuestions.map((sq) => (
                    <button
                      key={sq.label}
                      type="button"
                      onClick={() => onSendPrompt(sq.prompt)}
                      className="rounded-full border border-blue-200 bg-blue-50/60 px-3 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-blue-600 transition"
                    >
                      {sq.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
});
