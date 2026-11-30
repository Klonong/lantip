import { createGoogleGenerativeAI } from "@ai-sdk/google";

/**
 * Default Gemini model verified live for low-latency SWP tool calling.
 * Configurable via GEMINI_MODEL in .env / .env.local.
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

/**
 * Google-documented fallback sentinel ONLY for historical turns rehydrated from DB
 * after a process restart when the original in-memory thoughtSignature is no longer available.
 * Active multi-step tool loops always echo the genuine cryptographic thoughtSignature returned by Gemini.
 */
const MIGRATED_HISTORY_THOUGHT_SIGNATURE = "skip_thought_signature_validator";

const MAX_SIGNATURE_CACHE_ENTRIES = 500;

interface GeminiPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  thought_signature?: string;
  functionCall?: {
    name?: string;
    args?: unknown;
  };
  [key: string]: unknown;
}

interface GeminiContent {
  role?: string;
  parts?: GeminiPart[];
}

interface GeminiCandidatePayload {
  candidates?: Array<{
    content?: GeminiContent;
  }>;
}

/**
 * Deterministically canonicalizes JSON values so functionCall signatures match
 * regardless of object key ordering.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(",")}}`;
}

export function buildFunctionCallKey(name: string, args: unknown): string {
  return `${name}::${canonicalJson(args ?? {})}`;
}

class BoundedSignatureCache {
  private readonly store = new Map<string, string>();

  set(key: string, signature: string): void {
    if (!signature) return;
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, signature);
    if (this.store.size > MAX_SIGNATURE_CACHE_ENTRIES) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
  }

  get(key: string): string | undefined {
    const val = this.store.get(key);
    if (val !== undefined) {
      // Refresh LRU recency
      this.store.delete(key);
      this.store.set(key, val);
    }
    return val;
  }

  get size(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }
}

// Module-level bounded LRU cache so multi-turn follow-up chat requests within the same
// server instance preserve genuine Gemini 3 thoughtSignatures across HTTP turns too.
const globalSignatureCache = new BoundedSignatureCache();

function extractAndCacheSignatures(
  payload: GeminiCandidatePayload,
  cache: BoundedSignatureCache
): void {
  const candidates = payload?.candidates;
  if (!Array.isArray(candidates)) return;

  for (const candidate of candidates) {
    const parts = candidate?.content?.parts;
    if (!Array.isArray(parts)) continue;

    for (const part of parts) {
      const sig = part.thoughtSignature ?? part.thought_signature;
      if (part.functionCall?.name && typeof sig === "string" && sig.length > 0) {
        const key = buildFunctionCallKey(part.functionCall.name, part.functionCall.args);
        cache.set(key, sig);
      }
    }
  }
}

/**
 * Re-injects Gemini 3 thoughtSignature fields onto model functionCall parts stripped by
 * @ai-sdk/google v1.x during multi-step tool execution.
 */
export function injectThoughtSignaturesIntoBody(
  bodyText: string,
  cache: BoundedSignatureCache = globalSignatureCache
): string {
  let parsed: { contents?: GeminiContent[] };
  try {
    parsed = JSON.parse(bodyText) as { contents?: GeminiContent[] };
  } catch {
    return bodyText;
  }

  if (!Array.isArray(parsed.contents)) return bodyText;

  let modified = false;

  for (const turn of parsed.contents) {
    if (turn?.role !== "model" || !Array.isArray(turn.parts)) continue;

    const functionCallParts = turn.parts.filter(
      (part) => Boolean(part && typeof part === "object" && part.functionCall?.name)
    );
    if (functionCallParts.length === 0) continue;

    let turnHasAnySignature = functionCallParts.some(
      (p) => Boolean(p.thoughtSignature || p.thought_signature)
    );

    // Pass 1: Attach genuine cached thoughtSignatures for every matching functionCall
    for (const part of functionCallParts) {
      if (part.thoughtSignature || part.thought_signature) continue;
      const fnName = part.functionCall?.name;
      if (!fnName) continue;
      const cached = cache.get(buildFunctionCallKey(fnName, part.functionCall?.args));
      if (cached) {
        part.thoughtSignature = cached;
        turnHasAnySignature = true;
        modified = true;
      }
    }

    // Pass 2: If this model turn was rehydrated from persistent storage without a cached signature,
    // attach Google's documented migration sentinel to the first functionCall part of the turn.
    if (!turnHasAnySignature && functionCallParts[0]) {
      functionCallParts[0].thoughtSignature = MIGRATED_HISTORY_THOUGHT_SIGNATURE;
      modified = true;
    }
  }

  return modified ? JSON.stringify(parsed) : bodyText;
}

/**
 * Creates a fetch wrapper for @ai-sdk/google that transparently captures Gemini 3
 * thoughtSignature fields from both JSON and SSE streaming responses and re-attaches them
 * on subsequent multi-step tool-calling requests.
 */
export function createThoughtSignatureFetch(
  baseFetch: typeof fetch = globalThis.fetch,
  cache: BoundedSignatureCache = globalSignatureCache
): typeof fetch {
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    let nextInit = init;

    if (init && typeof init.body === "string" && init.body.includes("functionCall")) {
      const updatedBody = injectThoughtSignaturesIntoBody(init.body, cache);
      if (updatedBody !== init.body) {
        nextInit = { ...init, body: updatedBody };
      }
    }

    const response = await baseFetch(input, nextInit);
    const contentType = response.headers.get("content-type") ?? "";

    if (!response.ok || !response.body) {
      return response;
    }

    // 1) Non-streaming JSON response (generateText)
    if (contentType.includes("application/json")) {
      const cloned = response.clone();
      try {
        const payload = (await cloned.json()) as GeminiCandidatePayload;
        extractAndCacheSignatures(payload, cache);
      } catch {
        // Non-JSON or empty body; ignore cleanly
      }
      return response;
    }

    // 2) Streaming SSE response (streamText): zero-latency tee via TransformStream
    if (contentType.includes("text/event-stream")) {
      const decoder = new TextDecoder();
      let lineBuffer = "";

      const inspectStream = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
          controller.enqueue(chunk);
          lineBuffer += decoder.decode(chunk, { stream: true });
          const lines = lineBuffer.split(/\r?\n/);
          lineBuffer = lines.pop() ?? "";
          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed.startsWith("data:")) continue;
            const jsonStr = trimmed.slice(5).trim();
            if (!jsonStr || jsonStr === "[DONE]") continue;
            try {
              const payload = JSON.parse(jsonStr) as GeminiCandidatePayload;
              extractAndCacheSignatures(payload, cache);
            } catch {
              // Ignore partial or non-JSON SSE events
            }
          }
        },
        flush() {
          const tail = (lineBuffer + decoder.decode()).trim();
          if (tail.startsWith("data:")) {
            const jsonStr = tail.slice(5).trim();
            if (jsonStr && jsonStr !== "[DONE]") {
              try {
                extractAndCacheSignatures(JSON.parse(jsonStr) as GeminiCandidatePayload, cache);
              } catch {
                // Ignore incomplete tail
              }
            }
          }
        },
      });

      return new Response(response.body.pipeThrough(inspectStream), {
        status: response.status,
        statusText: response.statusText,
        headers: response.headers,
      });
    }

    return response;
  };
}

export function createLantipGoogleProvider(apiKey: string) {
  return createGoogleGenerativeAI({
    apiKey,
    fetch: createThoughtSignatureFetch(),
  });
}

export function getConfiguredGeminiModel(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

export function createIsolatedSignatureCache(): BoundedSignatureCache {
  return new BoundedSignatureCache();
}
