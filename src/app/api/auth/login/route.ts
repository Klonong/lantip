import { z } from "zod";
import { getDbConnection, runMigrations } from "@/db";
import { authenticateUser } from "@/lib/auth";
import { buildAuthSetCookieHeaders } from "@/lib/jwt";
import {
  checkRateLimit,
  getClientIdentifier,
  getCorrelationId,
  jsonErrorResponse,
} from "@/lib/api-guard";
import { recordAuditLog } from "@/lib/logger";

export const runtime = "nodejs";

const loginSchema = z.object({
  email: z.string().trim().email("Format email tidak valid.").max(180),
  password: z.string().min(1, "Kata sandi wajib diisi.").max(128),
});

export async function POST(req: Request) {
  const start = Date.now();
  const correlationId = getCorrelationId(req);
  const ip = getClientIdentifier(req);
  const userAgent = req.headers.get("user-agent") ?? undefined;

  try {
    const rate = checkRateLimit(`auth:login:${ip}`, {
      limit: 15,
      windowMs: 5 * 60_000,
    });
    if (!rate.allowed) {
      return jsonErrorResponse({
        code: "RATE_LIMITED",
        message: "Terlalu banyak percobaan login. Silakan tunggu beberapa menit.",
        status: 429,
        correlationId,
        headers: rate.headers,
      });
    }

    let raw: unknown;
    try {
      raw = await req.json();
    } catch {
      return jsonErrorResponse({
        code: "INVALID_JSON",
        message: "Payload login harus berupa JSON yang valid.",
        status: 400,
        correlationId,
        headers: rate.headers,
      });
    }

    const parsed = loginSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonErrorResponse({
        code: "INVALID_LOGIN_INPUT",
        message: "Email dan kata sandi wajib diisi dengan format yang benar.",
        status: 400,
        correlationId,
        details: parsed.error.flatten(),
        headers: rate.headers,
      });
    }

    const conn = await getDbConnection();
    await runMigrations(conn);

    const result = await authenticateUser(conn.db, {
      email: parsed.data.email,
      password: parsed.data.password,
      ipAddress: ip,
      userAgent,
    });

    if (!result.ok) {
      await recordAuditLog(conn.db, {
        correlationId,
        actor: parsed.data.email.toLowerCase(),
        action: "AUTH_LOGIN_FAILED",
        resourceType: "auth_session",
        resourceId: result.userId ?? null,
        status: "REJECTED",
        httpStatus: result.status,
        latencyMs: Date.now() - start,
        metadata: { code: result.code, ip },
      });

      return jsonErrorResponse({
        code: result.code,
        message: result.message,
        status: result.status,
        correlationId,
        headers: rate.headers,
      });
    }

    await recordAuditLog(conn.db, {
      correlationId,
      actor: result.user.email,
      action: "AUTH_LOGIN_SUCCESS",
      resourceType: "auth_session",
      resourceId: result.user.id,
      status: "SUCCESS",
      httpStatus: 200,
      latencyMs: Date.now() - start,
      metadata: { role: result.user.role, ip },
    });

    const headers = new Headers({
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Correlation-ID": correlationId,
      ...rate.headers,
    });
    for (const cookie of buildAuthSetCookieHeaders(result.accessToken, result.refreshToken, req)) {
      headers.append("Set-Cookie", cookie);
    }

    return new Response(
      JSON.stringify({
        ok: true,
        user: result.user,
        accessToken: result.accessToken,
        expiresIn: result.expiresIn,
      }),
      { status: 200, headers }
    );
  } catch (err) {
    return jsonErrorResponse({
      code: "AUTH_LOGIN_ERROR",
      message: err instanceof Error ? err.message : "Gagal memproses login.",
      status: 500,
      correlationId,
    });
  }
}
