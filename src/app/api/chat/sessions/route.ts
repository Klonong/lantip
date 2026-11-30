import crypto from "node:crypto";
import { getDbConnection, runMigrations } from "@/db";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { ensureChatSession, listChatSessions } from "@/lib/chat-sessions";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const conn = await getDbConnection();
    await runMigrations(conn);
    const authUser = await getAuthenticatedUserFromRequest(conn.db, req);
    const sessions = await listChatSessions(conn.db, 30, authUser?.id ?? null);
    return Response.json({ ok: true, sessions });
  } catch (err) {
    console.error("[/api/chat/sessions GET] Error:", err);
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load sessions" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const conn = await getDbConnection();
    await runMigrations(conn);
    const authUser = await getAuthenticatedUserFromRequest(conn.db, req);
    const body = (await req.json().catch(() => ({}))) as { id?: string; title?: string };
    const id = body.id?.trim() || crypto.randomUUID();
    const session = await ensureChatSession(conn.db, id, body.title, authUser?.id ?? null);
    return Response.json({ ok: true, session }, { status: 201 });
  } catch (err) {
    if (err instanceof Error && err.message === "FORBIDDEN_SESSION_ACCESS") {
      return Response.json({ ok: false, error: "Forbidden" }, { status: 403 });
    }
    console.error("[/api/chat/sessions POST] Error:", err);
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to create session" },
      { status: 500 }
    );
  }
}
