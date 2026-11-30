import "dotenv/config";
import { getDbConnection, runMigrations } from "../src/db";
import { ensureGlobalEconomySeeded, syncLiveGlobalEconomy } from "../src/lib/global-economy";

async function main() {
  const conn = await getDbConnection();
  try {
    await runMigrations(conn);
    await ensureGlobalEconomySeeded(conn.db);
    const result = await syncLiveGlobalEconomy(conn.db);
    console.log(
      `[LANTIP Economy Sync] Driver: ${conn.label} | IMF rows: ${result.imfRowsSynced} | World Bank rows: ${result.worldBankRowsSynced} | Total upserted: ${result.totalUpserted}`
    );
    if (result.warnings.length > 0) {
      console.warn("[LANTIP Economy Sync] Warnings:", result.warnings);
    }
    if (!result.liveFetchSucceeded) {
      process.exitCode = 1;
    }
  } finally {
    await conn.close();
  }
}

main().catch((err) => {
  console.error("[LANTIP Economy Sync] Failed:", err);
  process.exit(1);
});
