import crypto from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { AppDatabase } from "@/db";
import { authRefreshTokens, users } from "@/db/schema";
import {
  extractAccessTokenFromRequest,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  type AuthRole,
  type AuthUserPayload,
} from "./jwt";

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;
const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;

export const DEFAULT_PILOT_ACCOUNTS: Array<{
  email: string;
  password: string;
  fullName: string;
  role: AuthRole;
  department: string;
}> = [
  {
    email: "swp.expert@lantip.local",
    password: process.env.DEFAULT_SWP_EXPERT_PASSWORD || "LantipSwp2027!",
    fullName: "SWP Sr Expert",
    role: "SWP_SR_EXPERT",
    department: "Corporate HR / Organization Effectiveness",
  },
  {
    email: "oe.head@lantip.local",
    password: process.env.DEFAULT_OE_HEAD_PASSWORD || "LantipHead2027!",
    fullName: "OE Division Head",
    role: "OE_DIVISION_HEAD",
    department: "Corporate HR / Organization Effectiveness",
  },
  {
    email: "analyst@lantip.local",
    password: process.env.DEFAULT_ANALYST_PASSWORD || "LantipUser2027!",
    fullName: "HR Workforce Analyst",
    role: "HR_ANALYST",
    department: "Corporate HR / People Analytics",
  },
];

/**
 * Memory-hard salted scrypt password hashing (OWASP-recommended KDF using Node native crypto).
 * Output format: scrypt$N$r$p$<saltHex>$<derivedKeyHex>
 */
export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("hex")}$${derived.toString("hex")}`;
}

/**
 * Constant-time scrypt password verification preventing timing side-channel leaks.
 */
export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4];
  const keyHex = parts[5];

  if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) return false;
  try {
    const salt = Buffer.from(saltHex, "hex");
    const expected = Buffer.from(keyHex, "hex");
    const actual = crypto.scryptSync(password, salt, expected.length, { N, r, p });
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function toAuthUserPayload(row: typeof users.$inferSelect): AuthUserPayload {
  const role: AuthRole =
    row.role === "OE_DIVISION_HEAD" ||
    row.role === "SWP_SR_EXPERT" ||
    row.role === "HR_ANALYST"
      ? row.role
      : "HR_ANALYST";
  return {
    id: row.id,
    email: row.email,
    fullName: row.fullName,
    role,
    department: row.department,
  };
}

const seededAuthDbs = new WeakSet<object>();

/**
 * Idempotently seeds the 3 Corporate HR pilot accounts with real scrypt hashes.
 */
export async function ensureDefaultAuthUsersSeeded(db: AppDatabase): Promise<void> {
  if (seededAuthDbs.has(db as object)) return;
  const existing = await db.select({ id: users.id }).from(users).limit(1);
  if (existing.length === 0) {
    for (const acc of DEFAULT_PILOT_ACCOUNTS) {
      await db
        .insert(users)
        .values({
          id: crypto.randomUUID(),
          email: acc.email.toLowerCase(),
          passwordHash: hashPassword(acc.password),
          fullName: acc.fullName,
          role: acc.role,
          department: acc.department,
          isActive: true,
        })
        .onConflictDoNothing({ target: users.email });
    }
  }
  seededAuthDbs.add(db as object);
}

async function issueTokenPair(
  db: AppDatabase,
  user: AuthUserPayload,
  meta: { ipAddress?: string; userAgent?: string }
) {
  const access = await signAccessToken(user);
  const refresh = await signRefreshToken(user.id);

  await db.insert(authRefreshTokens).values({
    id: refresh.jti,
    userId: user.id,
    tokenHash: hashRefreshToken(refresh.token),
    ipAddress: meta.ipAddress?.slice(0, 64) ?? null,
    userAgent: meta.userAgent?.slice(0, 240) ?? null,
    expiresAt: refresh.expiresAt,
  });

  return {
    accessToken: access.token,
    refreshToken: refresh.token,
    expiresIn: access.expiresIn,
  };
}

export async function authenticateUser(
  db: AppDatabase,
  params: {
    email: string;
    password: string;
    ipAddress?: string;
    userAgent?: string;
  }
): Promise<
  | {
      ok: true;
      user: AuthUserPayload;
      accessToken: string;
      refreshToken: string;
      expiresIn: number;
    }
  | {
      ok: false;
      code: "INVALID_CREDENTIALS" | "ACCOUNT_LOCKED" | "ACCOUNT_DISABLED";
      message: string;
      status: number;
      userId?: string;
    }
> {
  await ensureDefaultAuthUsersSeeded(db);
  const normalizedEmail = params.email.trim().toLowerCase();

  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (!userRow) {
    return {
      ok: false,
      code: "INVALID_CREDENTIALS",
      message: "Email atau kata sandi tidak valid.",
      status: 401,
    };
  }

  if (!userRow.isActive) {
    return {
      ok: false,
      code: "ACCOUNT_DISABLED",
      message: "Akun Anda dinonaktifkan. Hubungi administrator Corporate HR.",
      status: 403,
      userId: userRow.id,
    };
  }

  const now = new Date();
  if (userRow.lockedUntil && userRow.lockedUntil > now) {
    const minsLeft = Math.max(1, Math.ceil((userRow.lockedUntil.getTime() - now.getTime()) / 60_000));
    return {
      ok: false,
      code: "ACCOUNT_LOCKED",
      message: `Akun terkunci sementara karena terlalu banyak percobaan gagal. Coba lagi dalam ${minsLeft} menit.`,
      status: 423,
      userId: userRow.id,
    };
  }

  const valid = verifyPassword(params.password, userRow.passwordHash);
  if (!valid) {
    const nextAttempts = userRow.failedLoginAttempts + 1;
    const shouldLock = nextAttempts >= MAX_FAILED_LOGINS;
    const lockedUntil = shouldLock
      ? new Date(now.getTime() + LOCKOUT_MINUTES * 60_000)
      : null;

    await db
      .update(users)
      .set({
        failedLoginAttempts: nextAttempts,
        lockedUntil,
        updatedAt: now,
      })
      .where(eq(users.id, userRow.id));

    return {
      ok: false,
      code: shouldLock ? "ACCOUNT_LOCKED" : "INVALID_CREDENTIALS",
      message: shouldLock
        ? `Terlalu banyak percobaan login gagal. Akun dikunci selama ${LOCKOUT_MINUTES} menit.`
        : "Email atau kata sandi tidak valid.",
      status: shouldLock ? 423 : 401,
      userId: userRow.id,
    };
  }

  // Successful login -> reset failure counter & issue rotated JWT pair
  await db
    .update(users)
    .set({
      failedLoginAttempts: 0,
      lockedUntil: null,
      lastLoginAt: now,
      updatedAt: now,
    })
    .where(eq(users.id, userRow.id));

  const payload = toAuthUserPayload(userRow);
  const tokens = await issueTokenPair(db, payload, {
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  return {
    ok: true,
    user: payload,
    ...tokens,
  };
}

export async function registerUser(
  db: AppDatabase,
  params: {
    email: string;
    password: string;
    fullName: string;
    department?: string;
    ipAddress?: string;
    userAgent?: string;
  }
): Promise<
  | {
      ok: true;
      user: AuthUserPayload;
      accessToken: string;
      refreshToken: string;
      expiresIn: number;
    }
  | {
      ok: false;
      code: "EMAIL_ALREADY_EXISTS";
      message: string;
      status: number;
    }
> {
  await ensureDefaultAuthUsersSeeded(db);
  const normalizedEmail = params.email.trim().toLowerCase();

  const [existing] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, normalizedEmail))
    .limit(1);

  if (existing) {
    return {
      ok: false,
      code: "EMAIL_ALREADY_EXISTS",
      message: "Email sudah terdaftar. Silakan masuk menggunakan akun tersebut.",
      status: 409,
    };
  }

  // Principle of least privilege: self-registration always assigns HR_ANALYST
  const [created] = await db
    .insert(users)
    .values({
      id: crypto.randomUUID(),
      email: normalizedEmail,
      passwordHash: hashPassword(params.password),
      fullName: params.fullName.trim(),
      role: "HR_ANALYST",
      department: params.department?.trim() || "Corporate HR / Organization Effectiveness",
      isActive: true,
      lastLoginAt: new Date(),
    })
    .returning();

  const payload = toAuthUserPayload(created);
  const tokens = await issueTokenPair(db, payload, {
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  return {
    ok: true,
    user: payload,
    ...tokens,
  };
}

/**
 * Rotates a refresh token cleanly. If a previously revoked refresh token is replayed,
 * automatically revokes ALL active refresh tokens for that user (reuse detection defense).
 */
export async function rotateRefreshSession(
  db: AppDatabase,
  params: {
    refreshToken: string;
    ipAddress?: string;
    userAgent?: string;
  }
): Promise<
  | {
      ok: true;
      user: AuthUserPayload;
      accessToken: string;
      refreshToken: string;
      expiresIn: number;
    }
  | {
      ok: false;
      code: "INVALID_REFRESH_TOKEN" | "TOKEN_REUSE_DETECTED" | "ACCOUNT_DISABLED";
      message: string;
      status: number;
    }
> {
  const verified = await verifyRefreshToken(params.refreshToken);
  if (!verified) {
    return {
      ok: false,
      code: "INVALID_REFRESH_TOKEN",
      message: "Refresh token tidak valid atau sudah kedaluwarsa.",
      status: 401,
    };
  }

  const tokenHash = hashRefreshToken(params.refreshToken);
  const [stored] = await db
    .select()
    .from(authRefreshTokens)
    .where(eq(authRefreshTokens.tokenHash, tokenHash))
    .limit(1);

  if (!stored) {
    return {
      ok: false,
      code: "INVALID_REFRESH_TOKEN",
      message: "Sesi tidak ditemukan. Silakan login kembali.",
      status: 401,
    };
  }

  const now = new Date();

  // Reuse attack detection: revoked refresh token replayed -> revoke all active sessions for user!
  if (stored.revokedAt !== null) {
    await db
      .update(authRefreshTokens)
      .set({ revokedAt: now })
      .where(and(eq(authRefreshTokens.userId, stored.userId), isNull(authRefreshTokens.revokedAt)));
    return {
      ok: false,
      code: "TOKEN_REUSE_DETECTED",
      message: "Terdeteksi penggunaan ulang token sesi. Seluruh sesi telah dicabut demi keamanan.",
      status: 401,
    };
  }

  if (stored.expiresAt <= now) {
    return {
      ok: false,
      code: "INVALID_REFRESH_TOKEN",
      message: "Sesi telah berakhir. Silakan login kembali.",
      status: 401,
    };
  }

  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.id, stored.userId))
    .limit(1);

  if (!userRow || !userRow.isActive) {
    return {
      ok: false,
      code: "ACCOUNT_DISABLED",
      message: "Akun tidak aktif.",
      status: 403,
    };
  }

  // Revoke consumed refresh token and issue fresh rotated pair
  await db
    .update(authRefreshTokens)
    .set({ revokedAt: now })
    .where(eq(authRefreshTokens.id, stored.id));

  const payload = toAuthUserPayload(userRow);
  const tokens = await issueTokenPair(db, payload, {
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
  });

  return {
    ok: true,
    user: payload,
    ...tokens,
  };
}

export async function revokeRefreshSession(db: AppDatabase, refreshToken: string | null): Promise<void> {
  if (!refreshToken) return;
  const tokenHash = hashRefreshToken(refreshToken);
  await db
    .update(authRefreshTokens)
    .set({ revokedAt: new Date() })
    .where(and(eq(authRefreshTokens.tokenHash, tokenHash), isNull(authRefreshTokens.revokedAt)));
}

export async function getAuthenticatedUserFromRequest(
  db: AppDatabase,
  req: Request
): Promise<AuthUserPayload | null> {
  const token = extractAccessTokenFromRequest(req);
  if (!token) return null;

  const verified = await verifyAccessToken(token);
  if (!verified) return null;

  const [userRow] = await db
    .select()
    .from(users)
    .where(eq(users.id, verified.id))
    .limit(1);

  if (!userRow || !userRow.isActive) return null;
  return toAuthUserPayload(userRow);
}
