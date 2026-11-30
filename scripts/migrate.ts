import "dotenv/config";
import { getDbConnection, runMigrations } from "../src/db";
import {
  businessUnits,
  globalEconomicIndicators,
  hcMovements,
  industryOutlookSources,
  swpAnnualMetrics,
  swpMetricRules,
} from "../src/db/schema";
import { seedVerifiedOutlookSources } from "../src/lib/swp-outlook";
import { ensureGlobalEconomySeeded } from "../src/lib/global-economy";

async function main() {
  const conn = await getDbConnection();
  try {
    console.log(`[migrate] Connected via ${conn.label}`);
    const res = await runMigrations(conn, { forceRecheck: true });
    console.log(
      `[migrate] PostgreSQL SQL migrations synced (applied: ${res.applied.join(", ") || "none"}; already applied: ${res.skipped.join(", ") || "none"}).`
    );

    const outlookCount = await seedVerifiedOutlookSources(conn.db);
    await ensureGlobalEconomySeeded(conn.db);

    const [bus, metrics, rules, movements, outlooks, econ] = await Promise.all([
      conn.db.select({ id: businessUnits.id }).from(businessUnits),
      conn.db.select({ id: swpAnnualMetrics.id }).from(swpAnnualMetrics),
      conn.db.select({ id: swpMetricRules.id }).from(swpMetricRules),
      conn.db.select({ id: hcMovements.id }).from(hcMovements),
      conn.db.select({ id: industryOutlookSources.id }).from(industryOutlookSources),
      conn.db.select({ id: globalEconomicIndicators.id }).from(globalEconomicIndicators),
    ]);

    console.log("[migrate] PostgreSQL Master Data Verified:", {
      driver: conn.driver,
      businessUnits: bus.length,
      swpAnnualMetrics: metrics.length,
      swpMetricRules: rules.length,
      hcMovements: movements.length,
      industryOutlookSources: outlooks.length,
      outlookSourcesUpserted: outlookCount,
      globalEconomicIndicators: econ.length,
    });
  } finally {
    await conn.close();
  }
}

main().catch((err) => {
  console.error("[migrate] Failed:", err);
  process.exit(1);
});
