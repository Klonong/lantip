import crypto from "node:crypto";

const FORBIDDEN_PII_KEYS = new Set([
  "employee_name",
  "employeename",
  "full_name",
  "fullname",
  "employee_id",
  "employeeid",
  "nik",
  "ktp",
  "npwp",
  "email",
  "phone",
  "phone_number",
  "salary",
  "gaji",
  "take_home_pay",
  "birth_date",
  "date_of_birth",
  "home_address",
  "alamat",
]);

interface RateLimitBucket {
  timestamps: number[];
}

const globalForRate = globalThis as unknown as {
  __lantipRateBuckets?: Map<string, RateLimitBucket>;
};

function getRateBuckets(): Map<string, RateLimitBucket> {
  if (!globalForRate.__lantipRateBuckets) {
    globalForRate.__lantipRateBuckets = new Map();
  }
  return globalForRate.__lantipRateBuckets;
}

export function resetRateLimitBuckets(): void {
  getRateBuckets().clear();
}

export function getCorrelationId(req: Request): string {
  const incoming = req.headers.get("x-correlation-id")?.trim();
  if (incoming && /^[A-Za-z0-9._-]{4,64}$/.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}

export function getClientIdentifier(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  const realIp = req.headers.get("x-real-ip")?.trim();
  return forwarded || realIp || "local-client";
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
  headers: Record<string, string>;
}

/**
 * Sliding-window in-memory rate limiter for protecting LLM and upload endpoints.
 * Easily replaceable with Redis sorted-set limiter when scaling to multi-instance pods.
 */
export function checkRateLimit(
  bucketKey: string,
  config: { limit: number; windowMs: number }
): RateLimitResult {
  const now = Date.now();
  const windowStart = now - config.windowMs;
  const buckets = getRateBuckets();

  let bucket = buckets.get(bucketKey);
  if (!bucket) {
    bucket = { timestamps: [] };
    buckets.set(bucketKey, bucket);
  }

  bucket.timestamps = bucket.timestamps.filter((ts) => ts > windowStart);

  if (bucket.timestamps.length >= config.limit) {
    const oldest = bucket.timestamps[0] ?? now;
    const resetSeconds = Math.max(1, Math.ceil((oldest + config.windowMs - now) / 1000));
    return {
      allowed: false,
      limit: config.limit,
      remaining: 0,
      resetSeconds,
      headers: {
        "X-RateLimit-Limit": String(config.limit),
        "X-RateLimit-Remaining": "0",
        "Retry-After": String(resetSeconds),
      },
    };
  }

  bucket.timestamps.push(now);
  const remaining = Math.max(0, config.limit - bucket.timestamps.length);
  const resetSeconds = Math.ceil(config.windowMs / 1000);

  return {
    allowed: true,
    limit: config.limit,
    remaining,
    resetSeconds,
    headers: {
      "X-RateLimit-Limit": String(config.limit),
      "X-RateLimit-Remaining": String(remaining),
    },
  };
}

/**
 * Constant-time Enterprise Admin API Key check for mutating governance/ETL endpoints.
 * When ADMIN_API_KEY is unset (local pilot dev), returns authorized=true with mode="dev-open".
 */
export function verifyAdminAuth(req: Request): {
  authorized: boolean;
  mode: "enforced" | "dev-open";
  actor: string;
} {
  const expected = process.env.ADMIN_API_KEY?.trim();
  if (!expected) {
    return { authorized: true, mode: "dev-open", actor: "local-dev-admin" };
  }

  const authHeader = req.headers.get("authorization")?.trim() ?? "";
  const bearerToken = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  const headerToken = req.headers.get("x-admin-api-key")?.trim() ?? "";
  const provided = bearerToken || headerToken;

  if (!provided) {
    return { authorized: false, mode: "enforced", actor: "anonymous" };
  }

  const expectedBuf = Buffer.from(expected, "utf8");
  const providedBuf = Buffer.from(provided, "utf8");
  if (expectedBuf.length !== providedBuf.length) {
    return { authorized: false, mode: "enforced", actor: "invalid-key" };
  }

  const match = crypto.timingSafeEqual(expectedBuf, providedBuf);
  return {
    authorized: match,
    mode: "enforced",
    actor: match ? "enterprise-admin-api" : "invalid-key",
  };
}

/**
 * Recursively detects prohibited employee PII field names in HRIS/ERP ingestion payloads.
 */
export function findProhibitedPiiKeys(payload: unknown, prefix = ""): string[] {
  const found: string[] = [];
  if (Array.isArray(payload)) {
    payload.forEach((item, idx) => {
      found.push(...findProhibitedPiiKeys(item, `${prefix}[${idx}]`));
    });
    return found;
  }
  if (payload && typeof payload === "object") {
    for (const [key, val] of Object.entries(payload as Record<string, unknown>)) {
      const normalized = key.toLowerCase().replace(/[^a-z0-9_]/g, "");
      if (FORBIDDEN_PII_KEYS.has(normalized)) {
        found.push(prefix ? `${prefix}.${key}` : key);
      } else if (val && typeof val === "object") {
        found.push(...findProhibitedPiiKeys(val, prefix ? `${prefix}.${key}` : key));
      }
    }
  }
  return found;
}

export function jsonResponse(
  body: unknown,
  options: {
    status?: number;
    correlationId: string;
    headers?: Record<string, string>;
  }
): Response {
  return Response.json(body, {
    status: options.status ?? 200,
    headers: {
      "X-Correlation-ID": options.correlationId,
      ...(options.headers ?? {}),
    },
  });
}

export function jsonErrorResponse(params: {
  code: string;
  message: string;
  status: number;
  correlationId: string;
  details?: unknown;
  headers?: Record<string, string>;
}): Response {
  return Response.json(
    {
      ok: false,
      error: params.message, // Backward-compatible top-level string for UI readers
      code: params.code,
      correlationId: params.correlationId,
      ...(params.details !== undefined ? { details: params.details } : {}),
    },
    {
      status: params.status,
      headers: {
        "X-Correlation-ID": params.correlationId,
        ...(params.headers ?? {}),
      },
    }
  );
}
