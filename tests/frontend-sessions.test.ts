import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgliteConnection, runMigrations, type DbConnectionInfo } from "@/db";
import {
  appendChatTurn,
  deleteChatSession,
  getChatSessionDetail,
  listChatSessions,
} from "@/lib/chat-sessions";

describe("LANTIP Phase 5 — Session Persistence, Performance Code-Splitting & WCAG 2.1 AA", () => {
  let conn: DbConnectionInfo;

  beforeAll(async () => {
    conn = await createPgliteConnection("memory://");
    await runMigrations(conn);
  });

  afterAll(async () => {
    await conn.close();
  });

  describe("1. PostgreSQL Chat Session Audit Persistence", () => {
    it("persists multi-turn messages with serialized chart/outlook toolPayloads and supports full CRUD", async () => {
      const sessionId = "uat-session-001";

      const turn1 = await appendChatTurn(conn.db, {
        sessionId,
        userContent: "Berapa productivity Bunga Batu Bara 2026?",
        assistantContent: "Revenue per HC Bunga Batu Bara FY2026 adalah Rp33,74 miliar/HC.",
        toolPayloads: [
          {
            toolName: "getSwpMetrics",
            result: { found: true, revenuePerHcMiliar: 33.74 },
          },
        ],
      });

      expect(turn1.savedCount).toBe(2);
      expect(turn1.session.id).toBe(sessionId);

      await appendChatTurn(conn.db, {
        sessionId,
        userContent: "Tampilkan chart HC 3 tahun terakhir.",
        assistantContent: "Berikut chart HC Bunga Batu Bara 2024–2026 (821 → 815 → 818 HC).",
        toolPayloads: [
          {
            toolName: "generateSwpChart",
            result: { chart: { id: "c1", kind: "column", title: "Tren HC" } },
          },
        ],
      });

      const list = await listChatSessions(conn.db);
      expect(list.some((s) => s.id === sessionId)).toBe(true);

      const detail = await getChatSessionDetail(conn.db, sessionId);
      expect(detail?.messages).toHaveLength(4);
      expect(detail?.messages[3].role).toBe("assistant");
      expect(Array.isArray(detail?.messages[3].toolPayloads)).toBe(true);

      const deleted = await deleteChatSession(conn.db, sessionId);
      expect(deleted).toBe(true);

      const afterDelete = await getChatSessionDetail(conn.db, sessionId);
      expect(afterDelete).toBeNull();
    });

    it("serves /api/chat/sessions and /api/chat/sessions/[id] endpoints cleanly", async () => {
      process.env.DB_MODE = "pglite";
      process.env.PGLITE_DATA_DIR = "memory://";

      const { GET: listRoute, POST: createRoute } = await import("@/app/api/chat/sessions/route");
      const { GET: detailRoute, DELETE: deleteRoute } = await import(
        "@/app/api/chat/sessions/[id]/route"
      );

      const createRes = await createRoute(
        new Request("http://localhost/api/chat/sessions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: "api-sess-1", title: "Evaluasi SWP 2026" }),
        })
      );
      expect(createRes.status).toBe(201);

      const listRes = await listRoute(new Request("http://localhost/api/chat/sessions"));
      expect(listRes.status).toBe(200);
      const listBody = await listRes.json();
      expect(listBody.sessions.some((s: { id: string }) => s.id === "api-sess-1")).toBe(true);

      const detailRes = await detailRoute(new Request("http://localhost/api/chat/sessions/api-sess-1"), {
        params: Promise.resolve({ id: "api-sess-1" }),
      });
      expect(detailRes.status).toBe(200);

      const delRes = await deleteRoute(new Request("http://localhost/api/chat/sessions/api-sess-1"), {
        params: Promise.resolve({ id: "api-sess-1" }),
      });
      expect(delRes.status).toBe(200);

      const missingRes = await detailRoute(
        new Request("http://localhost/api/chat/sessions/api-sess-1"),
        { params: Promise.resolve({ id: "api-sess-1" }) }
      );
      expect(missingRes.status).toBe(404);
    });
  });

  describe("2. Performance Code-Splitting & WCAG 2.1 AA Compliance Invariants", () => {
    it("lazy-loads heavy ECharts & Drawer components via next/dynamic and uses next/image", () => {
      const workspaceSrc = fs.readFileSync(
        path.resolve(process.cwd(), "src/components/LantipChatWorkspace.tsx"),
        "utf8"
      );
      const lazyChartSrc = fs.readFileSync(
        path.resolve(process.cwd(), "src/components/SwpChartCardLazy.tsx"),
        "utf8"
      );
      const bubbleSrc = fs.readFileSync(
        path.resolve(process.cwd(), "src/components/ChatMessageBubble.tsx"),
        "utf8"
      );

      expect(lazyChartSrc).toContain('import dynamic from "next/dynamic"');
      expect(lazyChartSrc).toContain("ssr: false");
      expect(workspaceSrc).toContain('import dynamic from "next/dynamic"');
      expect(workspaceSrc).toContain('import Image from "next/image"');
      expect(bubbleSrc).toContain('import Image from "next/image"');
      expect(workspaceSrc).not.toContain("<img");
      expect(bubbleSrc).not.toContain("<img");
    });

    it("enforces WCAG 2.1 AA dialog, tablist, live-region, reduced-motion, and native button-in-table rules", () => {
      const drawerSrc = fs.readFileSync(
        path.resolve(process.cwd(), "src/components/SwpDataDrawer.tsx"),
        "utf8"
      );
      const workspaceSrc = fs.readFileSync(
        path.resolve(process.cwd(), "src/components/LantipChatWorkspace.tsx"),
        "utf8"
      );
      const cssSrc = fs.readFileSync(path.resolve(process.cwd(), "src/app/globals.css"), "utf8");

      // Accessible Drawer dialog & tabs
      expect(drawerSrc).toContain('role="dialog"');
      expect(drawerSrc).toContain('aria-modal="true"');
      expect(drawerSrc).toContain('role="tablist"');
      expect(drawerSrc).toContain('role="tab"');
      expect(drawerSrc).toContain("aria-selected={active}");
      expect(drawerSrc).toContain('e.key === "Escape"');
      // Must NOT use clickable <tr> anti-pattern
      expect(drawerSrc).not.toMatch(/<tr[^>]*onClick=/);

      // Accessible Chat log & skip link
      expect(workspaceSrc).toContain('role="log"');
      expect(workspaceSrc).toContain('aria-live="polite"');
      expect(workspaceSrc).toContain("skip-link");
      expect(cssSrc).toContain("prefers-reduced-motion: reduce");
    });
  });
});
