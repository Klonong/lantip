import { getDbConnection, runMigrations } from "@/db";
import { rotateRefreshSession } from "@/lib/auth";
import {
  buildAuthSetCookieHeaders,
  buildClearAuthCookieHeaders,
  extractRefreshTokenFromRequest,
} from "@/lib/jwt";
import {
  getClientIdentifier,
  getCorrelationId,
  jsonErrorResponse,
} from "@/lib/api-guard";
import { recordAuditLog } from "@/lib/logger";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const start = Date.now();
  const correlationId = getCorrelationId(req);
  const ip = getClientIdentifier(req);
  const userAgent = req.headers.get("user-agent") ?? undefined;

  try {
    let bodyToken: string | null = null;
    try {
      const body = (await req.json()) as { refreshToken?: string };
      if (typeof body?.refreshToken === "string" && body.refreshToken.trim()) {
        bodyToken = body.refreshToken.trim();
      }
    } catch {
      // Cookie-only refresh requests may have an empty body
    }

    const refreshToken = extractRefreshTokenFromRequest(req) ?? bodyToken;
    if (!refreshToken) {
      return jsonErrorResponse({
        code: "REFRESH_TOKEN_MISSING",
        message: "Refresh token tidak ditemukan. Silakan login kembali.",
        status: 401,
        correlationId,
      });
    }

    const conn = await getDbConnection();
    await runMigrations(conn);

    const result = await rotateRefreshSession(conn.db, {
      refreshToken,
      ipAddress: ip,
      userAgent,
    });

    if (!result.ok) {
      const headers = new Headers({
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Correlation-ID": correlationId,
      });
      for (const cookie of buildClearAuthCookieHeaders(req)) {
        headers.append("Set-Cookie", cookie);
      }
      return new Response(
        JSON.stringify({
          ok: false,
          error: result.message,
          code: result.code,
          correlationId,
        }),
        { status: result.status, headers }
      );
    }

    await recordAuditLog(conn.db, {
      correlationId,
      actor: result.user.email,
      action: "AUTH_TOKEN_REFRESHED",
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
      code: "AUTH_REFRESH_ERROR",
      message: err instanceof Error ? err.message : "Gagal memperbarui sesi.",
      status: 500,
      correlationId,
    });
  }
}
