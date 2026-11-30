import { getDbConnection, runMigrations } from "@/db";
import { getAuthenticatedUserFromRequest } from "@/lib/auth";
import { getCorrelationId, jsonErrorResponse } from "@/lib/api-guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const correlationId = getCorrelationId(req);

  try {
    const conn = await getDbConnection();
    await runMigrations(conn);

    const user = await getAuthenticatedUserFromRequest(conn.db, req);
    if (!user) {
      return jsonErrorResponse({
        code: "UNAUTHENTICATED",
        message: "Sesi belum terautentikasi atau token sudah kedaluwarsa.",
        status: 401,
        correlationId,
      });
    }

    return Response.json(
      { ok: true, authenticated: true, user },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "X-Correlation-ID": correlationId,
        },
      }
    );
  } catch (err) {
    return jsonErrorResponse({
      code: "AUTH_ME_ERROR",
      message: err instanceof Error ? err.message : "Gagal memeriksa sesi pengguna.",
      status: 500,
      correlationId,
    });
  }
}
