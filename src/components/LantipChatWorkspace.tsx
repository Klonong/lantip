"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useChat } from "@ai-sdk/react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Database,
  History,
  Info,
  Loader2,
  LogOut,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Square,
  UserCircle2,
} from "lucide-react";
import { ChatHistorySidebar } from "./ChatHistorySidebar";
import { ChatMessageBubble, type DisplayChatMessage } from "./ChatMessageBubble";
import type { StoredChatSessionSummary } from "@/lib/chat-sessions";
import type { AuthUserPayload } from "@/lib/jwt";

const DynamicSwpDataDrawer = dynamic(
  () => import("./SwpDataDrawer").then((mod) => mod.SwpDataDrawer),
  { ssr: false }
);

interface HealthPayload {
  ok: boolean;
  database?: {
    driver: string;
    label: string;
    businessUnitsCount: number;
    years: number[];
    hcMovementsCount: number;
    hcWaterfallReady: boolean;
    verifiedOutlookSourcesCount?: number;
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

function formatChatErrorMessage(raw: string): { text: string; refId?: string } {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: string;
        message?: string;
        correlationId?: string;
      };
      const text = parsed.error || parsed.message || trimmed;
      return { text, refId: parsed.correlationId };
    } catch {
      return { text: trimmed };
    }
  }
  return { text: trimmed };
}

const STARTER_PROMPTS: Array<{
  tag: string;
  title: string;
  prompt: string;
}> = [
  {
    tag: "P0 • KPI",
    title: "Productivity Bunga Batu Bara 2026",
    prompt: "Berapa productivity Bunga Batu Bara 2026?",
  },
  {
    tag: "P0 • Chart",
    title: "Chart HC 3 Tahun Terakhir",
    prompt: "Tampilkan chart HC Bunga Batu Bara 3 tahun terakhir.",
  },
  {
    tag: "P1 • 2-Panel",
    title: "Tren Revenue vs HC (2020–2026)",
    prompt: "Tampilkan tren Revenue vs HC Nickel Permata Mandiri dari 2020 sampai 2026.",
  },
  {
    tag: "P1 • Waterfall",
    title: "HC Waterfall IN–OUT (Governance Guard)",
    prompt: "Tampilkan HC waterfall IN-OUT Bunga Batu Bara periode 2024 sampai 2026.",
  },
  {
    tag: "Benchmark • IDX",
    title: "Competitor Benchmark Mining (3 Peers)",
    prompt:
      "Compare Bunga Batu Bara dengan 3 perusahaan mining lainnya dari sisi revenue, production, dan headcount beserta produktivitas dan data historis 3 tahun terakhir.",
  },
  {
    tag: "Slide • PPT/PDF",
    title: "Business Overview 1 Slide (4 Chart + 2027F)",
    prompt:
      "Hai Lantip! Tolong buatkan dalam 1 slide PPT dengan Judul Business Overview tampilkan chart Production, Revenue, Headcount & Productivity dengan menampilkan chart 3 tahun kebelakang 2024, 2025, 2026. Potential production forecast untuk 2027 production mining naik 20% dari 2026, Revenue naik 15%, Headcount naik -3%, Productivitynya naik 5%, sertakan juga angka kalkulasi ketika % naik dan turun ya",
  },
  {
    tag: "P2 • Outlook",
    title: "Prospek Mining 2027–2029 (Cited)",
    prompt: "Lantip, prospek mining 2027–2029 seperti apa untuk workforce kita?",
  },
  {
    tag: "P4 • Matrix",
    title: "Peta Posisi 10 BU & Uji Rule 3",
    prompt:
      "Tampilkan peta posisi (scatter plot) Headcount vs Revenue per HC seluruh 10 BU tahun 2026 dan jelaskan implikasi Rule 3.",
  },
];

const QUICK_BU_OPTIONS = [
  "Bunga Batu Bara",
  "Gerakan Mineral Resources",
  "Bank Milik Kita",
  "Asuransi Santosa Mandiri",
  "Petrochemical Gresik Merdeka",
  "Sinar Surya Merekah",
  "Energy Berjaya",
  "Politeknik",
  "Institut Bina Bandung",
  "Nickel Permata Mandiri",
] as const;

function makeSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `swp-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function LantipChatWorkspace() {
  const router = useRouter();
  const [health, setHealth] = useState<HealthPayload | null>(null);
  const [currentUser, setCurrentUser] = useState<AuthUserPayload | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);

  // PostgreSQL Conversation Persistence state
  const [sessionId, setSessionId] = useState<string>(() => makeSessionId());
  const [sessions, setSessions] = useState<StoredChatSessionSummary[]>([]);
  const [restoredPayloads, setRestoredPayloads] = useState<
    Record<string, Array<{ toolName: string; result?: Record<string, unknown> }>>
  >({});

  // Quick Context Bar & Smart Scroll state
  const [quickBu, setQuickBu] = useState<string>("Bunga Batu Bara");
  const [isNearBottom, setIsNearBottom] = useState(true);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await fetch("/api/chat/sessions");
      if (res.ok) {
        const data = (await res.json()) as { sessions?: StoredChatSessionSummary[] };
        if (Array.isArray(data.sessions)) {
          setSessions(data.sessions);
        }
      }
    } catch {
      // ignore transient network check error
    }
  }, []);

  const {
    messages,
    input,
    handleInputChange,
    handleSubmit,
    append,
    setMessages,
    reload,
    stop,
    status,
    error,
  } = useChat({
    api: "/api/chat",
    body: { sessionId },
    onFinish: () => {
      void fetchSessions();
    },
  });

  const isBusy = status === "submitted" || status === "streaming";

  const fetchHealth = useCallback(async () => {
    try {
      const res = await fetch("/api/health");
      if (res.ok) {
        const data = (await res.json()) as HealthPayload;
        setHealth(data);
      }
    } catch {
      // ignore transient network check error
    }
  }, []);

  const fetchCurrentUser = useCallback(async () => {
    try {
      let res = await fetch("/api/auth/me", { cache: "no-store" });
      if (res.status === 401) {
        // Attempt silent JWT refresh using HttpOnly refresh cookie
        const refRes = await fetch("/api/auth/refresh", { method: "POST" });
        if (refRes.ok) {
          const refData = (await refRes.json()) as { user?: AuthUserPayload };
          if (refData.user) {
            setCurrentUser(refData.user);
            void fetchSessions();
            return;
          }
          res = await fetch("/api/auth/me", { cache: "no-store" });
        } else {
          router.replace("/login");
          return;
        }
      }
      if (res.ok) {
        const data = (await res.json()) as { user?: AuthUserPayload };
        if (data.user) {
          setCurrentUser(data.user);
          void fetchSessions();
        }
      }
    } catch {
      // ignore transient network check error
    }
  }, [fetchSessions, router]);

  const handleLogout = useCallback(async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      setCurrentUser(null);
      setSessions([]);
      setMessages([]);
      setLoggingOut(false);
      router.replace("/login");
      router.refresh();
    }
  }, [loggingOut, router, setMessages]);

  useEffect(() => {
    void fetchHealth();
    void fetchCurrentUser();
  }, [fetchHealth, fetchCurrentUser]);

  // Global keyboard shortcut: Ctrl/Cmd + K opens SWP Data Explorer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setDrawerOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Auto-resize multi-line composer textarea cleanly
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [input]);

  // Smart Auto-Scroll: only scroll automatically when user hasn't scrolled up to inspect charts
  const handleScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsNearBottom(distanceFromBottom < 120);
  }, []);

  useEffect(() => {
    if (isNearBottom) {
      scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, status, isNearBottom]);

  const scrollToLatest = () => {
    setIsNearBottom(true);
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  const sendPrompt = useCallback(
    (promptText: string) => {
      if (!promptText.trim() || isBusy) return;
      setIsNearBottom(true);
      void append({ role: "user", content: promptText.trim() });
    },
    [append, isBusy]
  );

  const handleNewChat = useCallback(() => {
    if (isBusy) stop();
    setSessionId(makeSessionId());
    setRestoredPayloads({});
    setMessages([]);
    textareaRef.current?.focus();
  }, [isBusy, setMessages, stop]);

  const handleSelectSession = useCallback(
    async (id: string) => {
      if (isBusy) stop();
      try {
        const res = await fetch(`/api/chat/sessions/${encodeURIComponent(id)}`);
        if (!res.ok) return;
        const data = (await res.json()) as {
          messages: Array<{
            id: string;
            role: "user" | "assistant";
            content: string;
            toolPayloads: Array<{ toolName: string; result?: Record<string, unknown> }> | null;
          }>;
        };
        const payloadMap: Record<
          string,
          Array<{ toolName: string; result?: Record<string, unknown> }>
        > = {};
        for (const m of data.messages) {
          if (Array.isArray(m.toolPayloads) && m.toolPayloads.length > 0) {
            payloadMap[m.id] = m.toolPayloads;
          }
        }
        setSessionId(id);
        setRestoredPayloads(payloadMap);
        setMessages(
          data.messages.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
          }))
        );
        setIsNearBottom(true);
      } catch {
        // ignore load failure
      }
    },
    [isBusy, setMessages, stop]
  );

  const handleDeleteSession = useCallback(
    async (id: string) => {
      try {
        const res = await fetch(`/api/chat/sessions/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
        if (res.ok) {
          setSessions((prev) => prev.filter((s) => s.id !== id));
          if (id === sessionId) {
            handleNewChat();
          }
        }
      } catch {
        // ignore delete failure
      }
    },
    [handleNewChat, sessionId]
  );

  const handleExportMarkdown = useCallback(() => {
    if (messages.length === 0) return;
    const header = [
      "# LANTIP — Ringkasan Percakapan Strategic Workforce Planning",
      `Tanggal Export: ${new Date().toISOString()}`,
      "Status Data: DATA DUMMY / Simulasi Target FY2026 (Owner: SWP Sr Expert • Approver: OE Division Head)",
      "",
      "---",
      "",
    ].join("\n");

    const body = messages
      .map((m) => `### ${m.role === "user" ? "User" : "LANTIP"}\n\n${m.content}\n`)
      .join("\n---\n\n");

    const blob = new Blob([header + body], { type: "text/markdown;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `lantip-swp-brief-${new Date().toISOString().slice(0, 10)}.md`;
    link.click();
    URL.revokeObjectURL(url);
  }, [messages]);

  const handleComposerKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isBusy && input.trim()) {
        handleSubmit(e as unknown as React.FormEvent<HTMLFormElement>);
      }
    }
  };

  const displayMessages: DisplayChatMessage[] = useMemo(
    () =>
      messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        parts: m.parts as DisplayChatMessage["parts"],
        storedToolPayloads: restoredPayloads[m.id] ?? null,
      })),
    [messages, restoredPayloads]
  );

  const geminiMissing = health !== null && health.llm?.configured === false;

  return (
    <div className="flex h-dvh w-full overflow-hidden bg-slate-50">
      <a href="#lantip-chat-main" className="skip-link">
        Lewati ke percakapan LANTIP
      </a>

      {/* Responsive PostgreSQL Session History Sidebar */}
      <ChatHistorySidebar
        sessions={sessions}
        activeSessionId={sessionId}
        mobileOpen={mobileHistoryOpen}
        hasMessages={messages.length > 0}
        onCloseMobile={() => setMobileHistoryOpen(false)}
        onNewChat={handleNewChat}
        onSelectSession={handleSelectSession}
        onDeleteSession={handleDeleteSession}
        onExportMarkdown={handleExportMarkdown}
      />

      {/* Right Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Corporate Header */}
        <header className="shrink-0 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 sm:px-4 py-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileHistoryOpen(true)}
                className="inline-flex lg:hidden items-center justify-center rounded-lg border border-slate-200 bg-white p-2 text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 transition"
                aria-label="Buka riwayat percakapan SWP"
              >
                <History className="h-4 w-4" aria-hidden="true" />
              </button>

              <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full border-2 border-blue-100 bg-blue-50 shadow-xs">
                <Image
                  src="/lantip-avatar.png"
                  alt="LANTIP Mascot"
                  width={40}
                  height={40}
                  priority
                  className="h-full w-full object-cover object-top"
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-900">
                    LANTIP
                  </h1>
                  <span className="hidden sm:inline-flex items-center rounded-full bg-blue-50 border border-blue-200 px-2 py-0.5 text-[10px] font-semibold text-blue-700">
                    SWP AI • P0–P2 ({health?.llm?.promptVersion ?? "v2.0"})
                  </span>
                  <span className="inline-flex items-center rounded-full bg-amber-50 border border-amber-200 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                    DATA DUMMY
                  </span>
                </div>
                <p className="truncate text-[11px] sm:text-xs text-slate-500">
                  Corporate HR / Organization Effectiveness • Strategic Workforce Planning
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {health?.database && (
                <div
                  className="hidden xl:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700"
                  title={health.database.label}
                >
                  <span className="h-2 w-2 rounded-full bg-emerald-500" aria-hidden="true" />
                  <Database className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                  <span>
                    {health.database.driver === "postgres" ? "PostgreSQL" : "PostgreSQL (Local)"}
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-100 focus-visible:outline-2 focus-visible:outline-blue-600 transition"
                title="Buka SWP Data & Visual Explorer (Ctrl+K)"
              >
                <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Data &amp; Charts</span>
              </button>

              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleNewChat}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-blue-600 transition"
                  title="Mulai percakapan baru"
                >
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Baru</span>
                </button>
              )}

              {currentUser && (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 pl-2 pr-1 py-1 text-xs">
                  <UserCircle2 className="h-4 w-4 text-blue-700 shrink-0" aria-hidden="true" />
                  <div className="hidden md:flex flex-col leading-tight pr-1">
                    <span className="font-semibold text-slate-800 max-w-[120px] truncate">
                      {currentUser.fullName}
                    </span>
                    <span className="text-[9px] font-medium text-slate-500">
                      {currentUser.role.replace(/_/g, " ")}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    disabled={loggingOut}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-blue-600 transition disabled:opacity-50"
                    title={`Keluar (${currentUser.email})`}
                    aria-label="Keluar dari sesi LANTIP"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">Keluar</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Optional Setup Alert if Gemini Key Not Set Yet */}
        {geminiMissing && (
          <div role="alert" className="shrink-0 border-b border-amber-200 bg-amber-50/90 px-4 py-2.5">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                <span>
                  <strong>Gemini API Key belum aktif:</strong> Salin{" "}
                  <code className="rounded bg-amber-100 px-1 py-0.5">.env.example</code> menjadi{" "}
                  <code className="rounded bg-amber-100 px-1 py-0.5">.env.local</code>, isi{" "}
                  <code className="rounded bg-amber-100 px-1 py-0.5">
                    GOOGLE_GENERATIVE_AI_API_KEY
                  </code>
                  , lalu restart server. Anda tetap bisa mencoba semua chart PostgreSQL lewat{" "}
                  <strong>Data &amp; Charts</strong>.
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Main Chat Timeline */}
        <main
          id="lantip-chat-main"
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="relative flex-1 overflow-y-auto px-3 sm:px-4 py-5"
        >
          <div
            role="log"
            aria-live="polite"
            aria-relevant="additions"
            aria-label="Riwayat pesan percakapan LANTIP"
            className="mx-auto max-w-4xl space-y-5"
          >
            {displayMessages.length === 0 ? (
              <div className="space-y-6 py-2">
                {/* Hero Card */}
                <section className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 shadow-xs">
                  <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5">
                    <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl border-2 border-blue-100 bg-gradient-to-b from-blue-50 to-white shadow-xs">
                      <Image
                        src="/lantip-avatar.png"
                        alt="LANTIP - The Workforce Strategist"
                        width={96}
                        height={96}
                        priority
                        className="h-full w-full object-cover object-top"
                      />
                    </div>
                    <div className="space-y-2">
                      <div className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 border border-blue-100 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        THE WORKFORCE STRATEGIST
                      </div>
                      <h2 className="text-lg sm:text-xl font-bold text-slate-900">
                        Halo, saya LANTIP — Workforce Intelligence Live Chat
                      </h2>
                      <p className="text-sm text-slate-600 leading-relaxed">
                        <em>
                          &ldquo;Right capability, right size, right cost — augmented, not
                          added.&rdquo;
                        </em>{" "}
                        Tanyakan KPI <strong>Headcount</strong>, <strong>Revenue</strong>,{" "}
                        <strong>Revenue per HC</strong>, chart standar SWP, peta posisi 10 BU, atau
                        prospek industri <strong>2027–2029</strong> berbasis sumber terverifikasi.
                      </p>
                      <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] text-slate-500">
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5">
                          <ShieldCheck className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                          Kalkulasi deterministik PostgreSQL (0% math hallucination)
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5">
                          <Info className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                          Agregat BU (tanpa PII karyawan)
                        </span>
                      </div>
                    </div>
                  </div>
                </section>

                {/* Starter Prompt 2x3 Grid */}
                <section aria-labelledby="starter-prompts-heading">
                  <h3
                    id="starter-prompts-heading"
                    className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-500"
                  >
                    Contoh Pertanyaan &amp; Uji Skenario UAT (Klik untuk langsung kirim)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {STARTER_PROMPTS.map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => sendPrompt(item.prompt)}
                        disabled={isBusy}
                        className="group flex flex-col items-start rounded-xl border border-slate-200 bg-white p-3.5 text-left shadow-2xs hover:border-blue-300 hover:bg-blue-50/40 focus-visible:outline-2 focus-visible:outline-blue-600 transition disabled:opacity-50"
                      >
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 group-hover:bg-blue-100 group-hover:text-blue-700">
                          {item.tag}
                        </span>
                        <span className="mt-2 text-xs font-semibold text-slate-900">
                          {item.title}
                        </span>
                        <span className="mt-1 text-[11px] text-slate-500 line-clamp-2">
                          &ldquo;{item.prompt}&rdquo;
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              </div>
            ) : (
              displayMessages.map((msg, idx) => (
                <ChatMessageBubble
                  key={msg.id}
                  message={msg}
                  question={displayMessages[idx - 1]?.role === "user" ? displayMessages[idx - 1].content : undefined}
                  isLastMessage={idx === displayMessages.length - 1}
                  isBusy={isBusy}
                  onSendPrompt={sendPrompt}
                  onRegenerate={
                    msg.role === "assistant" && idx === displayMessages.length - 1
                      ? () => void reload({ body: { sessionId, isRegenerate: true } })
                      : undefined
                  }
                />
              ))
            )}

            {/* Pending Loader */}
            {status === "submitted" && (
              <div role="status" aria-live="polite" className="flex items-center gap-3">
                <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full border border-blue-100 bg-blue-50">
                  <Image
                    src="/lantip-avatar.png"
                    alt="Avatar LANTIP"
                    width={36}
                    height={36}
                    className="h-full w-full object-cover object-top"
                  />
                </div>
                <div className="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-xs text-slate-600 shadow-2xs">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" aria-hidden="true" />
                  LANTIP sedang memeriksa database PostgreSQL SWP...
                </div>
              </div>
            )}

            {/* Error Banner */}
            {error && (() => {
              const formatted = formatChatErrorMessage(error.message);
              return (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" aria-hidden="true" />
                  <div>
                    <div className="font-semibold">Tidak dapat memproses pesan</div>
                    <div className="mt-0.5 text-rose-800">{formatted.text}</div>
                    {formatted.refId && (
                      <div className="mt-1 text-[10px] text-rose-600 font-mono">
                        Ref ID: {formatted.refId}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            <div ref={scrollEndRef} />
          </div>

          {/* Floating Scroll-to-Latest Pill */}
          {!isNearBottom && displayMessages.length > 0 && (
            <div className="sticky bottom-3 flex justify-center pointer-events-none">
              <button
                type="button"
                onClick={scrollToLatest}
                className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white/95 px-3.5 py-1.5 text-xs font-semibold text-slate-700 shadow-md hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-blue-600 transition"
              >
                <ArrowDown className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
                Ke pesan terbaru
              </button>
            </div>
          )}
        </main>

        {/* Quick Context Bar + Multi-Line Composer + Governance Footer */}
        <footer className="shrink-0 border-t border-slate-200 bg-white px-3 sm:px-4 pt-2.5 pb-2.5">
          <div className="mx-auto max-w-4xl space-y-2">
            {/* Compact 1-Click BU Context & Action Bar */}
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <label htmlFor="quick-bu-select" className="sr-only">
                Pilih Business Unit cepat
              </label>
              <select
                id="quick-bu-select"
                value={quickBu}
                onChange={(e) => setQuickBu(e.target.value)}
                disabled={isBusy}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 focus-visible:outline-2 focus-visible:outline-blue-600"
              >
                {QUICK_BU_OPTIONS.map((bu) => (
                  <option key={bu} value={bu}>
                    {bu}
                  </option>
                ))}
              </select>

              {[
                {
                  label: "KPI 2026",
                  prompt: `Berapa productivity, Revenue, dan Headcount ${quickBu} tahun 2026?`,
                },
                {
                  label: "Chart 3 Thn (PDF/PPT)",
                  prompt: `Tampilkan chart demography Headcount ${quickBu} 3 tahun terakhir (2024–2026) yang siap diunduh dalam bentuk PDF atau PPT.`,
                },
                {
                  label: "1-Slide 4 Chart",
                  prompt: `Buatkan dalam 1 slide PPT/PDF dengan Judul Business Overview tampilkan 4 chart terpisah Production, Revenue, Headcount & Productivity untuk ${quickBu} 3 tahun terakhir 2024, 2025, 2026 beserta angka kalkulasi % naik dan turun.`,
                },
                {
                  label: "Benchmark Kompetitor",
                  prompt: `Compare ${quickBu} dengan 3 perusahaan kompetitor pada industri yang sama dari sisi revenue, production, headcount, Revenue/HC, dan Production/HC selama 3 tahun terakhir beserta sumber laporannya.`,
                },
                {
                  label: "Rev vs HC",
                  prompt: `Tampilkan tren Revenue vs HC ${quickBu} dari 2020 sampai 2026.`,
                },
                {
                  label: "Outlook 2027–2029",
                  prompt: `Bagaimana prospek industri 2027–2029 dan risiko capability untuk ${quickBu}?`,
                },
                {
                  label: "AI Forecast (IMF/WB)",
                  prompt: `Prediksi Revenue per HC, Revenue, dan simulasi HC ${quickBu} 2027–2029 berdasarkan data ekonomi global IMF dan World Bank.`,
                },
              ].map((action) => (
                <button
                  key={action.label}
                  type="button"
                  disabled={isBusy}
                  onClick={() => sendPrompt(action.prompt)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-blue-300 hover:bg-blue-50/50 hover:text-blue-700 disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-blue-600 transition"
                >
                  {action.label}
                </button>
              ))}
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex items-end gap-2 rounded-2xl border border-slate-300 bg-slate-50/70 px-3 py-2 focus-within:border-blue-500 focus-within:bg-white focus-within:ring-2 focus-within:ring-blue-100 transition"
            >
              <label htmlFor="lantip-composer" className="sr-only">
                Ketik pertanyaan Strategic Workforce Planning untuk LANTIP
              </label>
              <textarea
                id="lantip-composer"
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={handleInputChange}
                onKeyDown={handleComposerKeyDown}
                placeholder='Tanyakan KPI SWP, chart, atau prospek industri (Enter kirim • Shift+Enter baris baru)'
                disabled={isBusy}
                className="flex-1 resize-none bg-transparent px-1.5 py-1 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60 max-h-36"
              />

              {isBusy ? (
                <button
                  type="button"
                  onClick={stop}
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-slate-800 px-3 text-xs font-semibold text-white hover:bg-slate-900 focus-visible:outline-2 focus-visible:outline-blue-600 transition"
                  aria-label="Hentikan respons LANTIP"
                >
                  <Square className="h-3 w-3 fill-current" aria-hidden="true" />
                  <span>Stop</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-blue-600 transition"
                  aria-label="Kirim pesan"
                >
                  <ArrowUp className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </form>

            <p className="text-center text-[11px] text-slate-400">
              LANTIP tidak menggantikan keputusan SWP Expert; seluruh rekomendasi memerlukan human
              review (Owner: SWP Sr Expert • Approver: OE Division Head). Scope: metrik agregat BU
              (DATA DUMMY / Pilot).
            </p>
          </div>
        </footer>
      </div>

      {/* Lazy-Loaded Interactive SWP Data Explorer & PostgreSQL Sync Drawer */}
      {drawerOpen && (
        <DynamicSwpDataDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          onAskPrompt={sendPrompt}
          health={health}
          onDataUpdated={fetchHealth}
        />
      )}
    </div>
  );
}
