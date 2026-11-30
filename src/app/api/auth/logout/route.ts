import { getDbConnection, runMigrations } from "@/db";
import { getAuthenticatedUserFromRequest, revokeRefreshSession } from "@/lib/auth";
import {
  buildClearAuthCookieHeaders,
  extractRefreshTokenFromRequest,
} from "@/lib/jwt";
import { getCorrelationId } from "@/lib/api-guard";
import { recordAuditLog } from "@/lib/logger";

export const runtime = "nodejs";

export async function POST(req: Request) {
  const start = Date.now();
  const correlationId = getCorrelationId(req);

  try {
    let bodyToken: string | null = null;
    try {
      const body = (await req.json()) as { refreshToken?: string };
      if (typeof body?.refreshToken === "string" && body.refreshToken.trim()) {
        bodyToken = body.refreshToken.trim();
      }
    } catch {
      // Optional empty body
    }

    const refreshToken = extractRefreshTokenFromRequest(req) ?? bodyToken;

    const conn = await getDbConnection();
    await runMigrations(conn);

    const user = await getAuthenticatedUserFromRequest(conn.db, req);
    await revokeRefreshSession(conn.db, refreshToken);

    await recordAuditLog(conn.db, {
      correlationId,
      actor: user?.email ?? "anonymous",
      action: "AUTH_LOGOUT",
      resourceType: "auth_session",
      resourceId: user?.id ?? null,
      status: "SUCCESS",
      httpStatus: 200,
      latencyMs: Date.now() - start,
    });
  } catch {
    // Even if DB cleanup fails, always clear auth cookies cleanly
  }

  const headers = new Headers({
    "Content-Type": "application/json",
    "Cache-Control": "no-store",
    "X-Correlation-ID": correlationId,
  });
  for (const cookie of buildClearAuthCookieHeaders(req)) {
    headers.append("Set-Cookie", cookie);
  }

  return new Response(JSON.stringify({ ok: true }), { status: 200, headers });
}
