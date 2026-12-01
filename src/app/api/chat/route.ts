import { streamText, type CoreMessage } from "ai";
import { z } from "zod";
import { getDbConnection, runMigrations } from "@/db";
import { ensureMasterDataSeeded } from "@/lib/swp-analytics";
import { ensureOutlookSourcesSeeded } from "@/lib/swp-outlook";
import { ensureGlobalEconomySeeded } from "@/lib/global-economy";
import { appendChatTurn } from "@/lib/chat-sessions";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { createLantipGoogleProvider, getConfiguredGeminiModel } from "@/lib/gemini-client";
import { loadLantipSystemPrompt } from "@/lib/prompt-loader";
import { createLantipTools } from "@/lib/swp-tools";
import { getRequestedPptSlideCount, MAX_PRESENTATION_SLIDES } from "@/lib/presentation";
import {
  checkRateLimit,
  getClientIdentifier,
  getCorrelationId,
  jsonErrorResponse,
} from "@/lib/api-guard";
import { logStructured, recordAuditLog } from "@/lib/logger";

export const maxDuration = 60;

const chatRequestSchema = z.object({
  messages: z
    .array(
      z
        .object({
          role: z.enum(["user", "assistant", "system", "tool"]),
          content: z.unknown(),
        })
        .passthrough()
    )
    .min(1)
    .max(60),
  sessionId: z.string().trim().max(120).optional(),
  isRegenerate: z.boolean().optional(),
});

export async function POST(req: Request) {
  const start = Date.now();
  const correlationId = getCorrelationId(req);

  try {
    const rate = checkRateLimit(`chat:${getClientIdentifier(req)}`, {
      limit: Number(process.env.CHAT_RATE_LIMIT_PER_MIN ?? 30),
      windowMs: 60_000,
    });
    if (!rate.allowed) {
      return jsonErrorResponse({
        code: "RATE_LIMITED",
        message: "Batas frekuensi percakapan tercapai. Silakan tunggu beberapa detik sebelum mengirim lagi.",
        status: 429,
        correlationId,
        headers: rate.headers,
      });
    }

    const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim();
    if (!apiKey || apiKey === "your_gemini_api_key_here") {
      return jsonErrorResponse({
        code: "GEMINI_API_KEY_MISSING",
        message:
          "GOOGLE_GENERATIVE_AI_API_KEY belum dikonfigurasi. Silakan salin .env.example menjadi .env.local lalu isi API key Google Gemini Anda dan restart server.",
        status: 503,
        correlationId,
        headers: rate.headers,
      });
    }

    let rawBody: unknown;
    try {
      rawBody = await req.json();
    } catch {
      return jsonErrorResponse({
        code: "INVALID_JSON",
        message: "Payload chat harus berupa JSON yang valid.",
        status: 400,
        correlationId,
        headers: rate.headers,
      });
    }

    const parsed = chatRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return jsonErrorResponse({
        code: "INVALID_REQUEST",
        message: "Field 'messages' wajib berupa array percakapan yang valid (1–60 pesan).",
        status: 400,
        correlationId,
        details: parsed.error.flatten(),
        headers: rate.headers,
      });
    }

    const messages = parsed.data.messages as CoreMessage[];
    const sessionId = parsed.data.sessionId ?? "";
    const isRegenerate = Boolean(parsed.data.isRegenerate);

    const conn = await getDbConnection();
    await runMigrations(conn);
    await ensureMasterDataSeeded(conn.db);
    await ensureOutlookSourcesSeeded(conn.db);
    await ensureGlobalEconomySeeded(conn.db);

    const authUser = await getAuthenticatedUserFromRequest(conn.db, req);

    const google = createLantipGoogleProvider(apiKey);
    const modelName = getConfiguredGeminiModel();
    const systemPrompt = loadLantipSystemPrompt();

    const lastUserMessage = [...messages].reverse().find((m) => m.role === "user");
    const content = lastUserMessage?.content;
    const lastUserText = (typeof content === "string"
      ? content
      : Array.isArray(content)
        ? content.flatMap((part) => part?.type === "text" ? [part.text] : []).join("\n")
        : ""
    ).slice(0, 8000);
    const slideCount = getRequestedPptSlideCount(lastUserText);
    const tools = createLantipTools(conn.db, slideCount);
    const slideRequirement = slideCount === undefined
      ? ""
      : slideCount >= 1 && slideCount <= MAX_PRESENTATION_SLIDES
        ? `\nThe requested PowerPoint total is exactly ${slideCount} slides, including any cover.`
        : `\nThe requested PowerPoint total is outside the 1–${MAX_PRESENTATION_SLIDES} slide range. Explain the limit without offering a file with a different total.`;

    logStructured("info", "chat_stream_started", {
      correlationId,
      modelName,
      messageCount: messages.length,
      hasSessionId: Boolean(sessionId),
    });

    const result = streamText({
      model: google(modelName),
      system: systemPrompt + slideRequirement,
      messages,
      tools,
      maxSteps: 5,
      temperature: 0.1,
      onFinish: async (event) => {
        const latencyMs = Date.now() - start;
        const toolsUsed = event.steps.flatMap((s) => s.toolCalls.map((tc) => tc.toolName));

        if (sessionId) {
          try {
            const toolResults = event.steps.flatMap((step) =>
              step.toolResults.map((tr) => ({
                toolName: tr.toolName,
                result: tr.result,
              }))
            );
            await appendChatTurn(conn.db, {
              sessionId,
              userId: authUser?.id ?? null,
              userContent: lastUserText,
              assistantContent: event.text,
              toolPayloads: toolResults.length > 0 ? toolResults : null,
              replaceLastAssistant: isRegenerate,
            });
          } catch (persistErr) {
            logStructured("warn", "chat_turn_persist_failed", {
              correlationId,
              error: persistErr instanceof Error ? persistErr.message : String(persistErr),
            });
          }
        }

        await recordAuditLog(conn.db, {
          correlationId,
          actor: authUser?.email ?? "swp-chat-user",
          action: "CHAT_COMPLETION",
          resourceType: "chat_session",
          resourceId: sessionId || null,
          status: "SUCCESS",
          httpStatus: 200,
          latencyMs,
          metadata: {
            model: modelName,
            toolsUsed,
            stepCount: event.steps.length,
          },
        });
      },
    });

    return result.toDataStreamResponse({
      headers: {
        "X-Correlation-ID": correlationId,
        ...rate.headers,
      },
      getErrorMessage: (err) => {
        if (err instanceof Error) {
          return `Terjadi kendala saat memproses permintaan Gemini: ${err.message}`;
        }
        return "Terjadi kendala tidak terduga saat memproses permintaan.";
      },
    });
  } catch (err) {
    logStructured("error", "chat_internal_error", {
      correlationId,
      error: err instanceof Error ? err.message : String(err),
    });
    return jsonErrorResponse({
      code: "CHAT_INTERNAL_ERROR",
      message: err instanceof Error ? err.message : "Internal server error",
      status: 500,
      correlationId,
    });
  }
}
