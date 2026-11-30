import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createPgliteConnection, resetDbConnectionCache, runMigrations, type DbConnectionInfo } from "@/db";
import {
  authenticateUser,
  hashPassword,
  registerUser,
  revokeRefreshSession,
  rotateRefreshSession,
  verifyPassword,
} from "@/lib/auth";
import {
  ACCESS_COOKIE_NAME,
  REFRESH_COOKIE_NAME,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
} from "@/lib/jwt";
import { resetRateLimitBuckets } from "@/lib/api-guard";

describe("LANTIP — JWT Authentication, Refresh Rotation, Brute-Force Lockout & Auth APIs", () => {
  let conn: DbConnectionInfo;

  beforeAll(async () => {
    process.env.JWT_SECRET = "test-jwt-access-secret-minimum-32-chars-2027";
    process.env.JWT_REFRESH_SECRET = "test-jwt-refresh-secret-minimum-32-chars-2027";
    conn = await createPgliteConnection("memory://");
    await runMigrations(conn);
  });

  beforeEach(() => {
    resetRateLimitBuckets();
  });

  afterAll(async () => {
    await conn.close();
  });

  it("hashes passwords with salted scrypt and verifies in constant time", () => {
    const h1 = hashPassword("LantipSwp2027!");
    const h2 = hashPassword("LantipSwp2027!");
    expect(h1).not.toBe(h2); // Unique random salt per hash
    expect(h1.startsWith("scrypt$16384$8$1$")).toBe(true);
    expect(verifyPassword("LantipSwp2027!", h1)).toBe(true);
    expect(verifyPassword("WrongPassword1!", h1)).toBe(false);
  });

  it("signs and verifies HS256 Access & Refresh JWTs with strict domain separation and tamper rejection", async () => {
    const access = await signAccessToken({
      id: "u-1",
      email: "swp.expert@lantip.local",
      fullName: "SWP Sr Expert",
      role: "SWP_SR_EXPERT",
      department: "Corporate HR",
    });
    const verified = await verifyAccessToken(access.token);
    expect(verified?.id).toBe("u-1");
    expect(verified?.role).toBe("SWP_SR_EXPERT");

    // Tampered token must fail verification
    const tampered = `${access.token.slice(0, -4)}AAAA`;
    expect(await verifyAccessToken(tampered)).toBeNull();

    // Refresh token must NOT verify as Access token (domain separation!)
    const refresh = await signRefreshToken("u-1");
    expect(await verifyAccessToken(refresh.token)).toBeNull();
    expect((await verifyRefreshToken(refresh.token))?.userId).toBe("u-1");
  });

  it("has zero hardcoded pilot accounts on a fresh DB and supports register, login, refresh rotation, reuse detection & logout", async () => {
    // 0. Fresh database must NOT auto-seed hardcoded pilot/demo accounts
    const ghostLogin = await authenticateUser(conn.db, {
      email: "swp.expert@lantip.local",
      password: "LantipSwp2027!",
    });
    expect(ghostLogin.ok).toBe(false);
    if (!ghostLogin.ok) expect(ghostLogin.code).toBe("INVALID_CREDENTIALS");

    // 1. Register a real user and authenticate
    const reg = await registerUser(conn.db, {
      email: "user.one@company.co.id",
      password: "StrongPassword2027!",
      fullName: "User One",
    });
    expect(reg.ok).toBe(true);

    const login = await authenticateUser(conn.db, {
      email: "user.one@company.co.id",
      password: "StrongPassword2027!",
    });
    expect(login.ok).toBe(true);
    if (!login.ok) return;
    expect(login.user.role).toBe("HR_ANALYST");
    expect(await verifyAccessToken(login.accessToken)).not.toBeNull();

    // 2. Rotate refresh token -> issues new pair and revokes old refresh token
    const rotated = await rotateRefreshSession(conn.db, {
      refreshToken: login.refreshToken,
    });
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    expect(rotated.refreshToken).not.toBe(login.refreshToken);

    // 3. Replay attack with OLD refresh token -> TOKEN_REUSE_DETECTED & revokes newly issued token too!
    const replay = await rotateRefreshSession(conn.db, {
      refreshToken: login.refreshToken,
    });
    expect(replay.ok).toBe(false);
    if (!replay.ok) {
      expect(replay.code).toBe("TOKEN_REUSE_DETECTED");
    }

    // Because reuse was detected, the rotated token must also now be revoked!
    const afterReplay = await rotateRefreshSession(conn.db, {
      refreshToken: rotated.refreshToken,
    });
    expect(afterReplay.ok).toBe(false);

    // 4. Fresh login + explicit logout revocation
    const login2 = await authenticateUser(conn.db, {
      email: "user.one@company.co.id",
      password: "StrongPassword2027!",
    });
    expect(login2.ok).toBe(true);
    if (!login2.ok) return;
    await revokeRefreshSession(conn.db, login2.refreshToken);
    const afterLogout = await rotateRefreshSession(conn.db, {
      refreshToken: login2.refreshToken,
    });
    expect(afterLogout.ok).toBe(false);
  });

  it("enforces brute-force lockout after 5 consecutive failed logins and least-privilege registration", async () => {
    const reg = await registerUser(conn.db, {
      email: "new.analyst@lantip.local",
      password: "SecurePass2027",
      fullName: "New HR Analyst",
    });
    expect(reg.ok).toBe(true);
    if (!reg.ok) return;
    expect(reg.user.role).toBe("HR_ANALYST"); // Principle of least privilege

    // 5 consecutive bad passwords trigger HTTP 423 lockout
    for (let i = 1; i <= 4; i++) {
      const attempt = await authenticateUser(conn.db, {
        email: "new.analyst@lantip.local",
        password: "WrongPassword99",
      });
      expect(attempt.ok).toBe(false);
      if (!attempt.ok) expect(attempt.code).toBe("INVALID_CREDENTIALS");
    }

    const fifth = await authenticateUser(conn.db, {
      email: "new.analyst@lantip.local",
      password: "WrongPassword99",
    });
    expect(fifth.ok).toBe(false);
    if (!fifth.ok) {
      expect(fifth.code).toBe("ACCOUNT_LOCKED");
      expect(fifth.status).toBe(423);
    }

    // Even the correct password is rejected while locked
    const whileLocked = await authenticateUser(conn.db, {
      email: "new.analyst@lantip.local",
      password: "SecurePass2027",
    });
    expect(whileLocked.ok).toBe(false);
    if (!whileLocked.ok) expect(whileLocked.status).toBe(423);
  });

  it("serves live /api/auth/register, /api/auth/login, /api/auth/me (Bearer & Cookie), /api/auth/refresh, and /api/auth/logout routes", async () => {
    process.env.DB_MODE = "pglite";
    process.env.PGLITE_DATA_DIR = "memory://";
    resetDbConnectionCache();

    const { POST: registerPost } = await import("@/app/api/auth/register/route");
    const { POST: loginPost } = await import("@/app/api/auth/login/route");
    const { GET: meGet } = await import("@/app/api/auth/me/route");
    const { POST: refreshPost } = await import("@/app/api/auth/refresh/route");
    const { POST: logoutPost } = await import("@/app/api/auth/logout/route");

    const regRes = await registerPost(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "hr.lead@company.co.id",
          fullName: "HR Lead",
          password: "SecurePassword2027",
        }),
      })
    );
    expect(regRes.status).toBe(201);

    const loginRes = await loginPost(
      new Request("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "hr.lead@company.co.id",
          password: "SecurePassword2027",
        }),
      })
    );
    expect(loginRes.status).toBe(200);
    const loginBody = (await loginRes.json()) as {
      ok: boolean;
      accessToken: string;
      user: { email: string; role: string };
    };
    expect(loginBody.ok).toBe(true);
    expect(loginBody.user.role).toBe("HR_ANALYST");
    expect(loginBody.accessToken.split(".")).toHaveLength(3);

    const setCookies = loginRes.headers.getSetCookie();
    expect(setCookies.some((c) => c.startsWith(`${ACCESS_COOKIE_NAME}=`))).toBe(true);
    expect(setCookies.some((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`))).toBe(true);
    expect(setCookies.every((c) => c.includes("HttpOnly"))).toBe(true);

    // 1. GET /api/auth/me via Authorization Bearer header
    const meBearerRes = await meGet(
      new Request("http://localhost/api/auth/me", {
        headers: { Authorization: `Bearer ${loginBody.accessToken}` },
      })
    );
    expect(meBearerRes.status).toBe(200);
    const meBearerBody = await meBearerRes.json();
    expect(meBearerBody.user.email).toBe("hr.lead@company.co.id");

    // 2. GET /api/auth/me via HttpOnly cookie
    const cookieHeader = setCookies.map((c) => c.split(";")[0]).join("; ");
    const meCookieRes = await meGet(
      new Request("http://localhost/api/auth/me", {
        headers: { cookie: cookieHeader },
      })
    );
    expect(meCookieRes.status).toBe(200);

    // 3. POST /api/auth/refresh via HttpOnly cookie
    const refreshRes = await refreshPost(
      new Request("http://localhost/api/auth/refresh", {
        method: "POST",
        headers: { cookie: cookieHeader },
      })
    );
    expect(refreshRes.status).toBe(200);
    const refreshBody = await refreshRes.json();
    expect(refreshBody.ok).toBe(true);
    expect(refreshBody.accessToken).not.toBe(loginBody.accessToken);

    // 4. POST /api/auth/logout clears cookies
    const newCookies = refreshRes.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    const logoutRes = await logoutPost(
      new Request("http://localhost/api/auth/logout", {
        method: "POST",
        headers: { cookie: newCookies },
      })
    );
    expect(logoutRes.status).toBe(200);
    expect(logoutRes.headers.getSetCookie().some((c) => c.includes("Max-Age=0"))).toBe(true);
  });

  it("isolates chat history strictly per account and blocks cross-account IDOR read/delete", async () => {
    process.env.DB_MODE = "pglite";
    process.env.PGLITE_DATA_DIR = "memory://";
    resetDbConnectionCache();

    const { POST: registerPost } = await import("@/app/api/auth/register/route");
    const { GET: listSessions, POST: createSession } = await import("@/app/api/chat/sessions/route");
    const { GET: getSession, DELETE: deleteSession } = await import(
      "@/app/api/chat/sessions/[id]/route"
    );

    // Register User A & User B
    const regA = await registerPost(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "alice@company.co.id",
          fullName: "Alice",
          password: "AlicePassword2027",
        }),
      })
    );
    const bodyA = (await regA.json()) as { accessToken: string };

    const regB = await registerPost(
      new Request("http://localhost/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "bob@company.co.id",
          fullName: "Bob",
          password: "BobPassword2027",
        }),
      })
    );
    const bodyB = (await regB.json()) as { accessToken: string };

    // Create 1 session for Alice and 1 session for Bob
    const sessARes = await createSession(
      new Request("http://localhost/api/chat/sessions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${bodyA.accessToken}`,
        },
        body: JSON.stringify({ id: "sess-alice-1", title: "Alice Confidential SWP" }),
      })
    );
    expect(sessARes.status).toBe(201);

    const sessBRes = await createSession(
      new Request("http://localhost/api/chat/sessions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${bodyB.accessToken}`,
        },
        body: JSON.stringify({ id: "sess-bob-1", title: "Bob Confidential SWP" }),
      })
    );
    expect(sessBRes.status).toBe(201);

    // Alice ONLY sees her own session
    const listA = await (
      await listSessions(
        new Request("http://localhost/api/chat/sessions", {
          headers: { Authorization: `Bearer ${bodyA.accessToken}` },
        })
      )
    ).json();
    expect(listA.sessions.map((s: { id: string }) => s.id)).toEqual(["sess-alice-1"]);

    // Bob ONLY sees his own session
    const listB = await (
      await listSessions(
        new Request("http://localhost/api/chat/sessions", {
          headers: { Authorization: `Bearer ${bodyB.accessToken}` },
        })
      )
    ).json();
    expect(listB.sessions.map((s: { id: string }) => s.id)).toEqual(["sess-bob-1"]);

    // IDOR check: Bob CANNOT read or delete Alice's session
    const idorGet = await getSession(
      new Request("http://localhost/api/chat/sessions/sess-alice-1", {
        headers: { Authorization: `Bearer ${bodyB.accessToken}` },
      }),
      { params: Promise.resolve({ id: "sess-alice-1" }) }
    );
    expect(idorGet.status).toBe(404);

    const idorDel = await deleteSession(
      new Request("http://localhost/api/chat/sessions/sess-alice-1", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${bodyB.accessToken}` },
      }),
      { params: Promise.resolve({ id: "sess-alice-1" }) }
    );
    expect(idorDel.status).toBe(404);

    // Alice can still read her own session intact
    const ownGet = await getSession(
      new Request("http://localhost/api/chat/sessions/sess-alice-1", {
        headers: { Authorization: `Bearer ${bodyA.accessToken}` },
      }),
      { params: Promise.resolve({ id: "sess-alice-1" }) }
    );
    expect(ownGet.status).toBe(200);
  });
});
