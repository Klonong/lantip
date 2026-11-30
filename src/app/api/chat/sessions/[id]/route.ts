import { getDbConnection, runMigrations } from "@/db";
import { deleteChatSession, getChatSessionDetail } from "@/lib/chat-sessions";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const conn = await getDbConnection();
    await runMigrations(conn);
    const detail = await getChatSessionDetail(conn.db, id);
    if (!detail) {
      return Response.json({ ok: false, error: "Session not found" }, { status: 404 });
    }
    return Response.json({ ok: true, ...detail });
  } catch (err) {
    console.error("[/api/chat/sessions/[id] GET] Error:", err);
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load session" },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const conn = await getDbConnection();
    await runMigrations(conn);
    const deleted = await deleteChatSession(conn.db, id);
    if (!deleted) {
      return Response.json({ ok: false, error: "Session not found" }, { status: 404 });
    }
    return Response.json({ ok: true, deletedId: id });
  } catch (err) {
    console.error("[/api/chat/sessions/[id] DELETE] Error:", err);
    return Response.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to delete session" },
      { status: 500 }
    );
  }
}
