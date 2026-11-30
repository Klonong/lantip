import { SignJWT, jwtVerify, type JWTPayload } from "jose";

export type AuthRole = "OE_DIVISION_HEAD" | "SWP_SR_EXPERT" | "HR_ANALYST";

export interface AuthUserPayload {
  id: string;
  email: string;
  fullName: string;
  role: AuthRole;
  department: string;
}

export interface VerifiedAccessToken extends AuthUserPayload {
  jti: string;
  exp: number;
}

export interface VerifiedRefreshToken {
  userId: string;
  jti: string;
  exp: number;
}

export const ACCESS_COOKIE_NAME = "lantip_access_token";
export const REFRESH_COOKIE_NAME = "lantip_refresh_token";
export const ACCESS_TTL_SECONDS = 15 * 60; // 15 minutes
export const REFRESH_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

const JWT_ISSUER = "lantip-swp";
const JWT_AUDIENCE = "lantip-web";
const DEV_FALLBACK_SECRET = "lantip-swp-local-dev-jwt-secret-change-in-production-2027";

function getSecretBytes(envName: "JWT_SECRET" | "JWT_REFRESH_SECRET"): Uint8Array {
  const explicit = process.env[envName]?.trim();
  if (explicit && explicit.length >= 16) {
    return new TextEncoder().encode(explicit);
  }

  // Fallback for JWT_REFRESH_SECRET derives a domain-separated key from JWT_SECRET
  if (envName === "JWT_REFRESH_SECRET") {
    const main = process.env.JWT_SECRET?.trim();
    if (main && main.length >= 16) {
      return new TextEncoder().encode(`${main}::refresh`);
    }
  }

  if (process.env.NODE_ENV === "production" && !process.env.ALLOW_DEV_JWT_FALLBACK) {
    // Emit a clear warning while still using a deterministic suffix if env not set in pilot preview
    console.warn(
      `[LANTIP AUTH] ${envName} is not set in production! Configure a 32+ character random secret in .env.local.`
    );
  }

  const devSecret =
    envName === "JWT_REFRESH_SECRET" ? `${DEV_FALLBACK_SECRET}::refresh` : DEV_FALLBACK_SECRET;
  return new TextEncoder().encode(devSecret);
}

function makeJti(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export async function signAccessToken(
  user: AuthUserPayload,
  ttlSeconds = ACCESS_TTL_SECONDS
): Promise<{ token: string; jti: string; expiresIn: number }> {
  const jti = makeJti();
  const token = await new SignJWT({
    email: user.email,
    name: user.fullName,
    role: user.role,
    dept: user.department,
    typ: "access",
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(user.id)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(getSecretBytes("JWT_SECRET"));

  return { token, jti, expiresIn: ttlSeconds };
}

export async function verifyAccessToken(token: string): Promise<VerifiedAccessToken | null> {
  if (!token || token.split(".").length !== 3) return null;
  try {
    const { payload } = await jwtVerify(token, getSecretBytes("JWT_SECRET"), {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      algorithms: ["HS256"],
    });
    if (payload.typ !== "access" || typeof payload.sub !== "string") {
      return null;
    }
    return mapAccessPayload(payload);
  } catch {
    return null;
  }
}

function mapAccessPayload(payload: JWTPayload): VerifiedAccessToken | null {
  const email = typeof payload.email === "string" ? payload.email : null;
  const fullName = typeof payload.name === "string" ? payload.name : null;
  const role =
    payload.role === "OE_DIVISION_HEAD" ||
    payload.role === "SWP_SR_EXPERT" ||
    payload.role === "HR_ANALYST"
      ? payload.role
      : null;
  const department =
    typeof payload.dept === "string"
      ? payload.dept
      : "Corporate HR / Organization Effectiveness";

  if (!payload.sub || !email || !fullName || !role || !payload.jti || !payload.exp) {
    return null;
  }

  return {
    id: payload.sub,
    email,
    fullName,
    role,
    department,
    jti: payload.jti,
    exp: payload.exp,
  };
}

export async function signRefreshToken(
  userId: string,
  jti = makeJti(),
  ttlSeconds = REFRESH_TTL_SECONDS
): Promise<{ token: string; jti: string; expiresAt: Date }> {
  const token = await new SignJWT({ typ: "refresh" })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setSubject(userId)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${ttlSeconds}s`)
    .sign(getSecretBytes("JWT_REFRESH_SECRET"));

  const expiresAt = new Date(Date.now() + ttlSeconds * 1000);
  return { token, jti, expiresAt };
}

export async function verifyRefreshToken(token: string): Promise<VerifiedRefreshToken | null> {
  if (!token || token.split(".").length !== 3) return null;
  try {
    const { payload } = await jwtVerify(token, getSecretBytes("JWT_REFRESH_SECRET"), {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      algorithms: ["HS256"],
    });
    if (
      payload.typ !== "refresh" ||
      typeof payload.sub !== "string" ||
      typeof payload.jti !== "string" ||
      typeof payload.exp !== "number"
    ) {
      return null;
    }
    return {
      userId: payload.sub,
      jti: payload.jti,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

export function extractCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function extractAccessTokenFromRequest(req: Request): string | null {
  const auth = req.headers.get("authorization")?.trim() ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  return extractCookieValue(req.headers.get("cookie"), ACCESS_COOKIE_NAME);
}

export function extractRefreshTokenFromRequest(req: Request): string | null {
  return extractCookieValue(req.headers.get("cookie"), REFRESH_COOKIE_NAME);
}

function isSecureCookieContext(req?: Request): boolean {
  if (process.env.NODE_ENV !== "production") return false;
  if (req) {
    const proto = req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol;
    if (proto.startsWith("http:") && new URL(req.url).hostname === "localhost") {
      return false;
    }
  }
  return true;
}

export function buildAuthSetCookieHeaders(
  accessToken: string,
  refreshToken: string,
  req?: Request
): string[] {
  const secureFlag = isSecureCookieContext(req) ? "; Secure" : "";
  return [
    `${ACCESS_COOKIE_NAME}=${encodeURIComponent(accessToken)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${ACCESS_TTL_SECONDS}${secureFlag}`,
    `${REFRESH_COOKIE_NAME}=${encodeURIComponent(refreshToken)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${REFRESH_TTL_SECONDS}${secureFlag}`,
  ];
}

export function buildClearAuthCookieHeaders(req?: Request): string[] {
  const secureFlag = isSecureCookieContext(req) ? "; Secure" : "";
  return [
    `${ACCESS_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secureFlag}`,
    `${REFRESH_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0${secureFlag}`,
  ];
}
