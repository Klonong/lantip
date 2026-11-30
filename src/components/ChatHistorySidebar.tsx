"use client";

import React, { useEffect } from "react";
import {
  FileDown,
  History,
  MessageSquarePlus,
  Trash2,
  X,
} from "lucide-react";
import type { StoredChatSessionSummary } from "@/lib/chat-sessions";

interface ChatHistorySidebarProps {
  sessions: StoredChatSessionSummary[];
  activeSessionId: string;
  mobileOpen: boolean;
  hasMessages: boolean;
  onCloseMobile: () => void;
  onNewChat: () => void;
  onSelectSession: (id: string) => void;
  onDeleteSession: (id: string) => void;
  onExportMarkdown: () => void;
}

function formatRelativeTime(iso: string): string {
  try {
    const dt = new Date(iso);
    return new Intl.DateTimeFormat("id-ID", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(dt);
  } catch {
    return "";
  }
}

export function ChatHistorySidebar({
  sessions,
  activeSessionId,
  mobileOpen,
  hasMessages,
  onCloseMobile,
  onNewChat,
  onSelectSession,
  onDeleteSession,
  onExportMarkdown,
}: ChatHistorySidebarProps) {
  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseMobile();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const content = (
    <div className="flex h-full flex-col bg-white border-r border-slate-200">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-3.5 py-3">
        <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
          <History className="h-4 w-4 text-blue-600" aria-hidden="true" />
          <span>Riwayat SWP</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onCloseMobile();
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 focus-visible:outline-2 focus-visible:outline-blue-600 transition"
            aria-label="Mulai percakapan SWP baru"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Baru</span>
          </button>
          {mobileOpen && (
            <button
              type="button"
              onClick={onCloseMobile}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
              aria-label="Tutup riwayat percakapan"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <nav aria-label="Daftar sesi percakapan" className="flex-1 overflow-y-auto p-2 space-y-1">
        {sessions.length === 0 ? (
          <div className="rounded-lg border border-dashed border-slate-200 p-3 text-[11px] text-slate-500 leading-relaxed">
            Percakapan SWP Anda tersimpan otomatis di PostgreSQL (audit log) setelah pesan pertama
            terkirim.
          </div>
        ) : (
          sessions.map((s) => {
            const active = s.id === activeSessionId;
            return (
              <div
                key={s.id}
                className={`group flex items-center justify-between gap-1 rounded-lg border px-2.5 py-2 transition ${
                  active
                    ? "border-blue-200 bg-blue-50/70 text-blue-900"
                    : "border-transparent hover:bg-slate-50 text-slate-700"
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectSession(s.id);
                    onCloseMobile();
                  }}
                  aria-current={active ? "page" : undefined}
                  className="min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-blue-600 rounded"
                >
                  <div className="truncate text-xs font-medium">{s.title}</div>
                  <div className="text-[10px] text-slate-400">
                    {formatRelativeTime(s.updatedAt)}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteSession(s.id)}
                  className="shrink-0 rounded p-1 text-slate-400 opacity-70 hover:bg-rose-50 hover:text-rose-600 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-blue-600 transition"
                  aria-label={`Hapus sesi ${s.title}`}
                  title="Hapus sesi"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            );
          })
        )}
      </nav>

      {/* Bottom Export Transcript Action */}
      <div className="border-t border-slate-200 p-2.5 space-y-1.5 bg-slate-50/70">
        <button
          type="button"
          onClick={onExportMarkdown}
          disabled={!hasMessages}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-blue-600 transition"
        >
          <FileDown className="h-3.5 w-3.5 text-blue-600" aria-hidden="true" />
          <span>Export Ringkasan (.md)</span>
        </button>
        <p className="text-center text-[10px] text-slate-400">
          Shortcut: <kbd className="rounded border border-slate-200 bg-white px-1">Ctrl+K</kbd> Data
        </p>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col">{content}</aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 flex lg:hidden bg-slate-900/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Riwayat percakapan SWP"
          onClick={(e) => {
            if (e.target === e.currentTarget) onCloseMobile();
          }}
        >
          <div className="w-72 max-w-[85vw] h-full shadow-2xl">{content}</div>
        </div>
      )}
    </>
  );
}
