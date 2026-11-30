import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createPgliteConnection, resetDbConnectionCache, runMigrations } from "@/db";
import {
  checkRateLimit,
  findProhibitedPiiKeys,
  resetRateLimitBuckets,
  verifyAdminAuth,
} from "@/lib/api-guard";
import { swpCache } from "@/lib/cache";

describe("LANTIP Phase 5 Backend — Security, Rate Limiting, Migrations, Cache & HRIS Sync", () => {
  afterEach(() => {
    delete process.env.ADMIN_API_KEY;
    resetRateLimitBuckets();
    swpCache.clearAll();
  });

  it("tracks SQL migrations in schema_migrations with idempotent skip behavior", async () => {
    const conn = await createPgliteConnection("memory://");
    try {
      const first = await runMigrations(conn);
      expect(first.applied).toEqual([
        "0001_init.sql",
        "0002_industry_outlook.sql",
        "0003_audit_and_governance.sql",
        "0004_global_economic_indicators.sql",
        "0005_seed_swp_master.sql",
        "0006_competitor_benchmarks.sql",
        "0007_auth_users_jwt.sql",
        "0008_chat_session_owner.sql",
      ]);

      // Cached hot-path skips immediately
      const cached = await runMigrations(conn);
      expect(cached.applied).toEqual([]);

      // Forced DB recheck sees all 8 already registered in schema_migrations
      const recheck = await runMigrations(conn, { forceRecheck: true });
      expect(recheck.applied).toEqual([]);
      expect(recheck.skipped).toHaveLength(8);

      const ping = await conn.ping();
      expect(ping.ok).toBe(true);
    } finally {
      await conn.close();
    }
  });

  it("enforces sliding-window rate limits with standard headers", () => {
    const r1 = checkRateLimit("test-bucket", { limit: 2, windowMs: 60_000 });
    const r2 = checkRateLimit("test-bucket", { limit: 2, windowMs: 60_000 });
    const r3 = checkRateLimit("test-bucket", { limit: 2, windowMs: 60_000 });

    expect(r1.allowed).toBe(true);
    expect(r1.remaining).toBe(1);
    expect(r2.allowed).toBe(true);
    expect(r2.remaining).toBe(0);
    expect(r3.allowed).toBe(false);
    expect(r3.headers["Retry-After"]).toBeTruthy();
  });

  it("enforces constant-time ADMIN_API_KEY verification when configured", () => {
    const openReq = new Request("http://localhost/api/swp/sync", { method: "POST" });
    expect(verifyAdminAuth(openReq)).toMatchObject({ authorized: true, mode: "dev-open" });

    process.env.ADMIN_API_KEY = "super-secret-hris-token-2027";
    expect(verifyAdminAuth(openReq)).toMatchObject({ authorized: false, mode: "enforced" });

    const wrongReq = new Request("http://localhost/api/swp/sync", {
      method: "POST",
      headers: { Authorization: "Bearer wrong-token" },
    });
    expect(verifyAdminAuth(wrongReq).authorized).toBe(false);

    const validBearer = new Request("http://localhost/api/swp/sync", {
      method: "POST",
      headers: { Authorization: "Bearer super-secret-hris-token-2027" },
    });
    expect(verifyAdminAuth(validBearer)).toMatchObject({ authorized: true, mode: "enforced" });

    const validHeader = new Request("http://localhost/api/swp/sync", {
      method: "POST",
      headers: { "X-Admin-Api-Key": "super-secret-hris-token-2027" },
    });
    expect(verifyAdminAuth(validHeader).authorized).toBe(true);
  });

  it("detects and rejects prohibited employee PII keys at the ETL boundary", () => {
    const clean = findProhibitedPiiKeys({
      batchCode: "B1",
      annualMetrics: [{ buCode: "BBB", fiscalYear: 2027, headcount: 820 }],
    });
    expect(clean).toEqual([]);

    const dirty = findProhibitedPiiKeys({
      batchCode: "B1",
      hcMovements: [{ buCode: "BBB", employeeName: "Budi", salary: 15000000, nik: "3171001" }],
    });
    expect(dirty.length).toBe(3);
  });

  it("executes full /api/swp/sync Enterprise ETL flow with auth, PII guard, idempotency, cache invalidation & /api/health", async () => {
    resetDbConnectionCache();
    process.env.DB_MODE = "pglite";
    process.env.PGLITE_DATA_DIR = "memory://";
    process.env.ADMIN_API_KEY = "etl-prod-secret";

    const { POST: syncPost } = await import("@/app/api/swp/sync/route");
    const { GET: healthGet } = await import("@/app/api/health/route");
    const { GET: overviewGet } = await import("@/app/api/swp/overview/route");

    // 1. Unauthorized without API key
    const unauthRes = await syncPost(
      new Request("http://localhost/api/swp/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      })
    );
    expect(unauthRes.status).toBe(401);

    // 2. PII payload rejected with HTTP 400
    const piiRes = await syncPost(
      new Request("http://localhost/api/swp/sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer etl-prod-secret",
          "X-Correlation-ID": "corr-pii-test-01",
        },
        body: JSON.stringify({
          batchCode: "BAD_PII_BATCH",
          sourceName: "HRIS",
          cutOffLabel: "FY2027",
          hcMovements: [
            {
              buCode: "BBB",
              effectiveDate: "2027-01-15",
              direction: "IN",
              hcImpact: 1,
              employeeName: "Confidential Employee",
            },
          ],
        }),
      })
    );
    expect(piiRes.status).toBe(400);
    expect(piiRes.headers.get("x-correlation-id")).toBe("corr-pii-test-01");
    const piiBody = await piiRes.json();
    expect(piiBody.code).toBe("PII_FIELDS_PROHIBITED");

    // 3. Prime overview cache (MISS -> HIT)
    const missRes = await overviewGet(new Request("http://localhost/api/swp/overview"));
    expect(missRes.headers.get("x-cache")).toBe("MISS");
    const hitRes = await overviewGet(new Request("http://localhost/api/swp/overview"));
    expect(hitRes.headers.get("x-cache")).toBe("HIT");

    // 4. Valid HRIS/ERP sync with Idempotency-Key
    const syncBody = JSON.stringify({
      batchCode: "HRIS_ACTUAL_FY2027",
      sourceName: "Enterprise HRIS + ERP GL",
      sourceType: "HRIS_SYNC",
      dataStatus: "ACTUAL",
      cutOffLabel: "FY2027 Q1 Actual",
      annualMetrics: [
        { buCode: "BBB", fiscalYear: 2027, headcount: 825, revenueIdr: 28_500_000_000_000 },
      ],
      hcMovements: [
        {
          buCode: "BBB",
          effectiveDate: "2027-02-01",
          movementCategory: "HIRE",
          direction: "IN",
          hcImpact: 12,
          periodLabel: "2027-Q1",
        },
        {
          buCode: "BBB",
          effectiveDate: "2027-03-01",
          movementCategory: "RESIGNATION",
          direction: "OUT",
          hcImpact: 5,
          periodLabel: "2027-Q1",
        },
      ],
    });

    const okRes = await syncPost(
      new Request("http://localhost/api/swp/sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer etl-prod-secret",
          "Idempotency-Key": "idem-hris-2027-q1",
          "X-Correlation-ID": "corr-sync-ok-01",
        },
        body: syncBody,
      })
    );
    expect(okRes.status).toBe(200);
    const okJson = await okRes.json();
    expect(okJson.summary.annualMetricsUpserted).toBe(1);
    expect(okJson.summary.hcMovementsInserted).toBe(2);

    // Cache must be invalidated after sync -> next overview call is MISS
    const postSyncOverview = await overviewGet(new Request("http://localhost/api/swp/overview"));
    expect(postSyncOverview.headers.get("x-cache")).toBe("MISS");

    // 5. Identical retry with same Idempotency-Key replays cleanly without duplicating
    const replayRes = await syncPost(
      new Request("http://localhost/api/swp/sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer etl-prod-secret",
          "Idempotency-Key": "idem-hris-2027-q1",
        },
        body: syncBody,
      })
    );
    expect(replayRes.status).toBe(200);
    expect(replayRes.headers.get("x-idempotent-replay")).toBe("true");

    // 6. Reused Idempotency-Key with DIFFERENT payload returns HTTP 409 Conflict
    const conflictRes = await syncPost(
      new Request("http://localhost/api/swp/sync", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer etl-prod-secret",
          "Idempotency-Key": "idem-hris-2027-q1",
        },
        body: JSON.stringify({
          batchCode: "DIFFERENT_BATCH",
          sourceName: "ERP",
          cutOffLabel: "FY2027",
          annualMetrics: [{ buCode: "BBB", fiscalYear: 2027, headcount: 900 }],
        }),
      })
    );
    expect(conflictRes.status).toBe(409);

    // 7. /api/health reflects all 3 migrations, audit logs, enforced admin auth & movement rows
    const healthRes = await healthGet(
      new Request("http://localhost/api/health", {
        headers: { "X-Correlation-ID": "corr-health-01" },
      })
    );
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("x-correlation-id")).toBe("corr-health-01");
    const health = await healthRes.json();
    expect(health.database.appliedMigrations).toHaveLength(8);
    expect(health.database.hcMovementsCount).toBe(2);
    expect(health.database.auditLogsCount).toBeGreaterThanOrEqual(2);
    expect(health.security.adminAuthMode).toBe("enforced");
  });

  it("ships machine-readable OpenAPI 3.1 spec and Backend Architecture documentation", () => {
    const openapi = fs.readFileSync(path.resolve(process.cwd(), "docs/openapi.yaml"), "utf8");
    const archDoc = fs.readFileSync(
      path.resolve(process.cwd(), "docs/backend-architecture.md"),
      "utf8"
    );
    expect(openapi).toContain("openapi: 3.1.0");
    expect(openapi).toContain("/api/swp/sync:");
    expect(openapi).toContain("Idempotency-Key");
    expect(archDoc).toContain("POST /api/swp/sync");
    expect(archDoc).toContain("schema_migrations");
  });
});
