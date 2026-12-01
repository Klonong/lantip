import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite, type PgliteDatabase } from "drizzle-orm/pglite";
import { PGlite } from "@electric-sql/pglite";
import * as schema from "./schema";

export type AppDatabase = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>;

export interface DbConnectionInfo {
  db: AppDatabase;
  driver: "postgres" | "pglite";
  label: string;
  execRawSql: (sql: string) => Promise<void>;
  queryRawRows: <T extends Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;
  ping: () => Promise<{ ok: boolean; latencyMs: number }>;
  close: () => Promise<void>;
}

const globalForDb = globalThis as unknown as {
  __lantipDbPromise?: Promise<DbConnectionInfo>;
  __lantipMigratedSignature?: WeakMap<DbConnectionInfo, string>;
};

function getMigratedMap(): WeakMap<DbConnectionInfo, string> {
  if (!globalForDb.__lantipMigratedSignature) {
    globalForDb.__lantipMigratedSignature = new WeakMap();
  }
  return globalForDb.__lantipMigratedSignature;
}

async function tryConnectPostgres(
  connectionString: string,
  options: { max?: number; labelSuffix?: string } = {}
): Promise<DbConnectionInfo> {
  const pool = new Pool({
    connectionString,
    max: options.max ?? Number(process.env.PG_POOL_MAX ?? 15),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: Number(process.env.PG_CONNECT_TIMEOUT_MS ?? 10_000),
    statement_timeout: 15_000,
    application_name: "lantip-swp-api",
  });

  pool.on("error", (err) => {
    console.error("[LANTIP DB] Idle PostgreSQL pool client error:", err.message);
  });

  // Verify connectivity immediately
  const client = await pool.connect();
  client.release();

  const isNeon = /neon\.tech/i.test(connectionString);
  const baseLabel = isNeon ? "PostgreSQL (Neon pg pool)" : "PostgreSQL (pg pool)";
  const label = options.labelSuffix ? `${baseLabel} ${options.labelSuffix}` : baseLabel;

  const db = drizzlePg(pool, { schema });
  return {
    db,
    driver: "postgres",
    label,
    execRawSql: async (sql: string) => {
      await pool.query(sql);
    },
    queryRawRows: async <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => {
      const res = await pool.query(sql, params);
      return res.rows as T[];
    },
    ping: async () => {
      const start = Date.now();
      await pool.query("SELECT 1");
      return { ok: true, latencyMs: Date.now() - start };
    },
    close: async () => {
      await pool.end();
    },
  };
}

export async function createPgliteConnection(dataDir?: string): Promise<DbConnectionInfo> {
  const targetDir = dataDir;
  if (targetDir && targetDir !== "memory://") {
    fs.mkdirSync(targetDir, { recursive: true });
  }
  const client =
    !targetDir || targetDir === "memory://"
      ? new PGlite()
      : new PGlite(targetDir);

  const db = drizzlePglite(client, { schema });
  return {
    db,
    driver: "pglite",
    label:
      !targetDir || targetDir === "memory://"
        ? "PostgreSQL (PGlite in-memory)"
        : `PostgreSQL (PGlite local: ${path.relative(process.cwd(), targetDir) || targetDir})`,
    execRawSql: async (sql: string) => {
      await client.exec(sql);
    },
    queryRawRows: async <T extends Record<string, unknown>>(sql: string, params: unknown[] = []) => {
      const res = await client.query<T>(sql, params);
      return res.rows;
    },
    ping: async () => {
      const start = Date.now();
      await client.query("SELECT 1");
      return { ok: true, latencyMs: Date.now() - start };
    },
    close: async () => {
      await client.close();
    },
  };
}

/**
 * Version-tracked, checksum-verified PostgreSQL migration runner.
 * Runs each SQL migration at most once per database AND caches completion per connection
 * so hot API routes never re-read or re-execute DDL on every request.
 */
export async function runMigrations(
  conn: DbConnectionInfo,
  options: { forceRecheck?: boolean } = {}
): Promise<{ applied: string[]; skipped: string[] }> {
  const migrationsDir = path.resolve(process.cwd(), "src/db/migrations");
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const filesSignature = files.join("|");

  const migratedMap = getMigratedMap();
  if (!options.forceRecheck && migratedMap.get(conn) === filesSignature) {
    return { applied: [], skipped: [] };
  }

  // Neon best practice: run DDL migrations over the direct (unpooled) connection
  // when DATABASE_URL_UNPOOLED is configured, while keeping pooled DATABASE_URL for app queries.
  const unpooledUrl = process.env.DATABASE_URL_UNPOOLED?.trim();
  const pooledUrl = process.env.DATABASE_URL?.trim();
  const useDirectForMigrations =
    conn.driver === "postgres" && Boolean(unpooledUrl) && unpooledUrl !== pooledUrl;

  let migrationConn: DbConnectionInfo = conn;
  let shouldCloseMigrationConn = false;

  if (useDirectForMigrations && unpooledUrl) {
    migrationConn = await tryConnectPostgres(unpooledUrl, {
      max: 2,
      labelSuffix: "(direct migration)",
    });
    shouldCloseMigrationConn = true;
  }

  try {
    await migrationConn.execRawSql(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    const existingRows = await migrationConn.queryRawRows<{ version: string; checksum: string }>(
      "SELECT version, checksum FROM schema_migrations"
    );
    const existingMap = new Map(existingRows.map((r) => [r.version, r.checksum]));

    const applied: string[] = [];
    const skipped: string[] = [];

    for (const file of files) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
      const checksum = crypto.createHash("sha256").update(sql).digest("hex").slice(0, 16);

      if (existingMap.has(file)) {
        skipped.push(file);
        continue;
      }

      await migrationConn.execRawSql(sql);
      await migrationConn.queryRawRows(
        "INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2) ON CONFLICT (version) DO NOTHING",
        [file, checksum]
      );
      applied.push(file);
    }

    migratedMap.set(conn, filesSignature);
    return { applied, skipped };
  } finally {
    if (shouldCloseMigrationConn) {
      await migrationConn.close();
    }
  }
}

async function initDbConnection(): Promise<DbConnectionInfo> {
  const mode = (process.env.DB_MODE ?? "auto").toLowerCase();
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const pgliteDir =
    process.env.PGLITE_DATA_DIR?.trim() || path.resolve(process.cwd(), "data/pglite");

  if (mode === "pglite") {
    return createPgliteConnection(pgliteDir);
  }

  if (mode === "postgres") {
    if (!databaseUrl) {
      throw new Error("DB_MODE=postgres requires DATABASE_URL to be set.");
    }
    return tryConnectPostgres(databaseUrl);
  }

  // Auto mode: try external PostgreSQL first, gracefully fall back to local embedded PostgreSQL (PGlite)
  if (databaseUrl && !databaseUrl.startsWith("pglite://")) {
    try {
      return await tryConnectPostgres(databaseUrl);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(
        `[LANTIP DB] External PostgreSQL unreachable (${msg}). Falling back to local embedded PostgreSQL (PGlite at ${pgliteDir}).`
      );
    }
  }

  return createPgliteConnection(pgliteDir);
}

export async function getDbConnection(): Promise<DbConnectionInfo> {
  if (!globalForDb.__lantipDbPromise) {
    globalForDb.__lantipDbPromise = initDbConnection();
  }
  return globalForDb.__lantipDbPromise;
}

export async function getDb(): Promise<AppDatabase> {
  const conn = await getDbConnection();
  return conn.db;
}

export function resetDbConnectionCache(): void {
  globalForDb.__lantipDbPromise = undefined;
  globalForDb.__lantipMigratedSignature = new WeakMap();
}
