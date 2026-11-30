import { z } from "zod";
import { getDbConnection, runMigrations } from "@/db";
import { registerUser } from "@/lib/auth";
import { buildAuthSetCookieHeaders } from "@/lib/jwt";
import {
  checkRateLimit,
  getClientIdentifier,
  getCorrelationId,
  jsonErrorResponse,
} from "@/lib/api-guard";
import { recordAuditLog } from "@/lib/logger";

export const runtime = "nodejs";

const registerSchema = z.object({
  email: z.string().trim().email("Format email tidak valid.").max(180),
  fullName: z.string().trim().min(2, "Nama lengkap minimal 2 karakter.").max(120),
  department: z.string().trim().max(120).optional(),
  password: z
    .string()
    .min(8, "Kata sandi minimal 8 karakter.")
    .max(128)
    .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), {
      message: "Kata sandi wajib mengandung kombinasi huruf dan angka.",
    }),
});

export async function POST(req: Request) {
  const start = Date.now();
  const correlationId = getCorrelationId(req);
  const ip = getClientIdentifier(req);
  const userAgent = req.headers.get("user-agent") ?? undefined;

  try {
    const rate = checkRateLimit(`auth:register:${ip}`, {
      limit: 10,
      windowMs: 10 * 60_000,
    });
    if (!rate.allowed) {
      return jsonErrorResponse({
        code: "RATE_LIMITED",
        message: "Terlalu banyak percobaan pendaftaran. Silakan tunggu beberapa menit.",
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
        message: "Payload pendaftaran harus berupa JSON yang valid.",
        status: 400,
        correlationId,
        headers: rate.headers,
      });
    }

    const parsed = registerSchema.safeParse(raw);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]?.message ?? "Input pendaftaran tidak valid.";
      return jsonErrorResponse({
        code: "INVALID_REGISTER_INPUT",
        message: firstIssue,
        status: 400,
        correlationId,
        details: parsed.error.flatten(),
        headers: rate.headers,
      });
    }

    const conn = await getDbConnection();
    await runMigrations(conn);

    const result = await registerUser(conn.db, {
      email: parsed.data.email,
      password: parsed.data.password,
      fullName: parsed.data.fullName,
      department: parsed.data.department,
      ipAddress: ip,
      userAgent,
    });

    if (!result.ok) {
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
      action: "AUTH_REGISTER_SUCCESS",
      resourceType: "user",
      resourceId: result.user.id,
      status: "SUCCESS",
      httpStatus: 201,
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
      { status: 201, headers }
    );
  } catch (err) {
    return jsonErrorResponse({
      code: "AUTH_REGISTER_ERROR",
      message: err instanceof Error ? err.message : "Gagal mendaftarkan akun.",
      status: 500,
      correlationId,
    });
  }
}
