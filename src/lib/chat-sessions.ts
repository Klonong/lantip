import crypto from "node:crypto";
import { asc, desc, eq } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { chatMessages, chatSessions } from "@/db/schema";

export interface StoredChatSessionSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredChatMessage {
  id: string;
  sessionId: string;
  role: "user" | "assistant";
  content: string;
  toolPayloads: unknown;
  createdAt: string;
}

export async function listChatSessions(
  db: AppDatabase,
  limit = 30
): Promise<StoredChatSessionSummary[]> {
  const rows = await db
    .select()
    .from(chatSessions)
    .orderBy(desc(chatSessions.updatedAt))
    .limit(limit);

  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : String(r.updatedAt),
  }));
}

export async function ensureChatSession(
  db: AppDatabase,
  sessionId: string,
  titleHint?: string
): Promise<StoredChatSessionSummary> {
  const cleanId = sessionId.trim() || crypto.randomUUID();
  const cleanTitle = (titleHint?.trim() || "Percakapan SWP Baru")
    .replace(/\s+/g, " ")
    .slice(0, 72);

  const [existing] = await db
    .select()
    .from(chatSessions)
    .where(eq(chatSessions.id, cleanId))
    .limit(1);

  if (existing) {
    const [updated] = await db
      .update(chatSessions)
      .set({ updatedAt: new Date() })
      .where(eq(chatSessions.id, cleanId))
      .returning();
    return {
      id: updated.id,
      title: updated.title,
      createdAt:
        updated.createdAt instanceof Date ? updated.createdAt.toISOString() : String(updated.createdAt),
      updatedAt:
        updated.updatedAt instanceof Date ? updated.updatedAt.toISOString() : String(updated.updatedAt),
    };
  }

  const [created] = await db
    .insert(chatSessions)
    .values({
      id: cleanId,
      title: cleanTitle,
    })
    .returning();

  return {
    id: created.id,
    title: created.title,
    createdAt:
      created.createdAt instanceof Date ? created.createdAt.toISOString() : String(created.createdAt),
    updatedAt:
      created.updatedAt instanceof Date ? created.updatedAt.toISOString() : String(created.updatedAt),
  };
}

export async function appendChatTurn(
  db: AppDatabase,
  params: {
    sessionId: string;
    userContent: string;
    assistantContent: string;
    toolPayloads?: unknown;
    replaceLastAssistant?: boolean;
  }
): Promise<{ session: StoredChatSessionSummary; savedCount: number }> {
  const session = await ensureChatSession(db, params.sessionId, params.userContent);

  let savedCount = 0;

  if (params.replaceLastAssistant) {
    const latest = await db
      .select()
      .from(chatMessages)
      .where(eq(chatMessages.sessionId, session.id))
      .orderBy(desc(chatMessages.createdAt))
      .limit(1);

    if (latest[0] && latest[0].role === "assistant") {
      await db.delete(chatMessages).where(eq(chatMessages.id, latest[0].id));
    }
  } else if (params.userContent.trim()) {
    await db.insert(chatMessages).values({
      id: crypto.randomUUID(),
      sessionId: session.id,
      role: "user",
      content: params.userContent.trim(),
      toolPayloads: null,
    });
    savedCount++;
  }

  if (params.assistantContent.trim() || params.toolPayloads) {
    await db.insert(chatMessages).values({
      id: crypto.randomUUID(),
      sessionId: session.id,
      role: "assistant",
      content: params.assistantContent.trim(),
      toolPayloads: params.toolPayloads ?? null,
    });
    savedCount++;
  }

  return { session, savedCount };
}

export async function getChatSessionDetail(
  db: AppDatabase,
  sessionId: string
): Promise<{ session: StoredChatSessionSummary; messages: StoredChatMessage[] } | null> {
  const [session] = await db
    .select()
    .from(chatSessions)
    .where(eq(chatSessions.id, sessionId))
    .limit(1);

  if (!session) return null;

  const msgs = await db
    .select()
    .from(chatMessages)
    .where(eq(chatMessages.sessionId, sessionId))
    .orderBy(asc(chatMessages.createdAt));

  return {
    session: {
      id: session.id,
      title: session.title,
      createdAt:
        session.createdAt instanceof Date ? session.createdAt.toISOString() : String(session.createdAt),
      updatedAt:
        session.updatedAt instanceof Date ? session.updatedAt.toISOString() : String(session.updatedAt),
    },
    messages: msgs.map((m) => ({
      id: m.id,
      sessionId: m.sessionId,
      role: m.role === "user" ? "user" : "assistant",
      content: m.content,
      toolPayloads: m.toolPayloads,
      createdAt: m.createdAt instanceof Date ? m.createdAt.toISOString() : String(m.createdAt),
    })),
  };
}

export async function deleteChatSession(db: AppDatabase, sessionId: string): Promise<boolean> {
  const deleted = await db
    .delete(chatSessions)
    .where(eq(chatSessions.id, sessionId))
    .returning();
  return deleted.length > 0;
}
