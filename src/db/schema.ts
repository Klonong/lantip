import {
  pgTable,
  serial,
  text,
  integer,
  numeric,
  boolean,
  timestamp,
  date,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

/**
 * Tracks every data ingestion batch (PostgreSQL migration seed, HRIS/ERP sync, or HC Movement batch).
 * Enables full data provenance and clean cutover from synthetic pilot data to client production DB.
 */
export const datasetBatches = pgTable("dataset_batches", {
  id: serial("id").primaryKey(),
  batchCode: text("batch_code").notNull().unique(),
  sourceName: text("source_name").notNull(),
  sourceType: text("source_type").notNull(), // 'POSTGRES_MIGRATION' | 'HRIS_SYNC' | 'ERP_SYNC' | 'MOVEMENT_UPLOAD'
  dataStatus: text("data_status").notNull(), // 'DUMMY' | 'TARGET_SIMULATION' | 'ACTUAL' | 'MIXED'
  cutOffLabel: text("cut_off_label").notNull(),
  notes: text("notes"),
  isActive: boolean("is_active").notNull().default(true),
  importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Canonical Business Unit master table.
 * Normalizes trailing spaces/casing and bridges the 7 Excel industries to Slide 5's 8 Outlook industries.
 */
export const businessUnits = pgTable("business_units", {
  id: serial("id").primaryKey(),
  buCode: text("bu_code").notNull().unique(),
  name: text("name").notNull().unique(), // Trimmed UPPERCASE canonical name
  displayName: text("display_name").notNull(), // Title Case display name
  industry: text("industry").notNull(), // Trimmed Excel industry (7 categories)
  outlookIndustry: text("outlook_industry").notNull(), // Slide 5 industry lens (8 categories)
  aliases: jsonb("aliases").$type<string[]>().notNull().default([]),
  businessTargetUnit: text("business_target_unit"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Annual aggregated SWP metrics per Business Unit (BU-level ONLY, zero employee PII).
 * Productivity (Revenue / HC / 1e9) is computed deterministically from raw numeric fields,
 * avoiding Excel locale formatting bugs.
 */
export const swpAnnualMetrics = pgTable(
  "swp_annual_metrics",
  {
    id: serial("id").primaryKey(),
    businessUnitId: integer("business_unit_id")
      .notNull()
      .references(() => businessUnits.id, { onDelete: "cascade" }),
    fiscalYear: integer("fiscal_year").notNull(),
    headcount: integer("headcount"), // Nullable to support Rule 1 (missing/zero guard)
    revenueIdr: numeric("revenue_idr", { precision: 22, scale: 2 }), // Full IDR numeric
    businessTargetValue: numeric("business_target_value", { precision: 18, scale: 4 }),
    businessTargetUnit: text("business_target_unit"),
    denominatorType: text("denominator_type").notNull().default("HC annual snapshot"),
    dataStatus: text("data_status").notNull().default("DUMMY"), // 'DUMMY' | 'ACTUAL'
    isTargetSimulation: boolean("is_target_simulation").notNull().default(false),
    sourceSheet: text("source_sheet").notNull().default("Revenue + HC master"),
    batchId: integer("batch_id").references(() => datasetBatches.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("swp_annual_metrics_bu_year_idx").on(table.businessUnitId, table.fiscalYear),
    index("swp_annual_metrics_year_idx").on(table.fiscalYear),
  ]
);

/**
 * Aggregated BU-level HC IN–OUT movement log for Slide 4 Waterfall bridge charts.
 * Starts EMPTY for pilot master data — LANTIP never invents movement rows.
 * Aggregated counts only (NO employee names, IDs, or individual PII).
 */
export const hcMovements = pgTable(
  "hc_movements",
  {
    id: serial("id").primaryKey(),
    businessUnitId: integer("business_unit_id")
      .notNull()
      .references(() => businessUnits.id, { onDelete: "cascade" }),
    fiscalYear: integer("fiscal_year").notNull(),
    effectiveDate: date("effective_date").notNull(),
    movementCategory: text("movement_category").notNull(), // 'HIRE' | 'TRANSFER_IN' | 'TRANSFER_OUT' | 'RESIGNATION' | 'RETIREMENT' | 'EXIT' | 'OTHER_IN' | 'OTHER_OUT'
    direction: text("direction").notNull(), // 'IN' | 'OUT'
    hcImpact: integer("hc_impact").notNull(), // Positive integer count
    periodLabel: text("period_label"),
    notes: text("notes"),
    batchId: integer("batch_id").references(() => datasetBatches.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("hc_movements_bu_year_idx").on(table.businessUnitId, table.fiscalYear),
  ]
);

/**
 * Governance rules & KPI definitions imported from the SWP Metric Guide sheet.
 */
export const swpMetricRules = pgTable("swp_metric_rules", {
  id: serial("id").primaryKey(),
  ruleCode: text("rule_code").notNull().unique(),
  category: text("category").notNull(), // 'DEFINITION' | 'RULE' | 'SAMPLE'
  title: text("title").notNull(),
  description: text("description").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Multi-turn chat session persistence & audit log for human-in-the-loop governance.
 */
export const chatSessions = pgTable(
  "chat_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("chat_sessions_user_updated_idx").on(table.userId, table.updatedAt)]
);

export const chatMessages = pgTable(
  "chat_messages",
  {
    id: text("id").primaryKey(),
    sessionId: text("session_id")
      .notNull()
      .references(() => chatSessions.id, { onDelete: "cascade" }),
    role: text("role").notNull(), // 'user' | 'assistant'
    content: text("content").notNull(),
    toolPayloads: jsonb("tool_payloads"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("chat_messages_session_idx").on(table.sessionId)]
);

export interface OutlookMacroSignals {
  demand: string;
  pricingOrCommodity: string;
  regulation: string;
  technology: string;
  keyRisks: string[];
}

export interface OutlookWorkforceImplications {
  capacity: string;
  fixedVsVariable: string;
  productivityLens: string;
  capabilityRisks: string[];
}

/**
 * Approved external intelligence repository for Phase 3 (P2: 2027–2029 Industry Outlook).
 * Enforces publisher, publication date, URL, outlook horizon, and explicit uncertainty notes.
 */
export const industryOutlookSources = pgTable(
  "industry_outlook_sources",
  {
    id: serial("id").primaryKey(),
    sourceCode: text("source_code").notNull().unique(),
    outlookIndustry: text("outlook_industry").notNull(),
    publisher: text("publisher").notNull(),
    publisherCategory: text("publisher_category").notNull(), // 'MULTILATERAL' | 'ENERGY_AGENCY' | 'REGULATOR' | 'INDUSTRY_RESEARCH'
    reportTitle: text("report_title").notNull(),
    publicationDate: date("publication_date").notNull(),
    sourceUrl: text("source_url").notNull(),
    outlookHorizon: text("outlook_horizon").notNull(),
    verificationStatus: text("verification_status").notNull().default("VERIFIED_APPROVED"), // 'VERIFIED_APPROVED' | 'PENDING_REVIEW' | 'ARCHIVED'
    macroSignals: jsonb("macro_signals").$type<OutlookMacroSignals>().notNull(),
    workforceImplications: jsonb("workforce_implications")
      .$type<OutlookWorkforceImplications>()
      .notNull(),
    uncertaintyNotes: text("uncertainty_notes").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("industry_outlook_industry_idx").on(table.outlookIndustry, table.verificationStatus),
  ]
);

/**
 * Structured audit trail for Corporate HR / IT governance (zero employee PII).
 */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: serial("id").primaryKey(),
    correlationId: text("correlation_id").notNull(),
    actor: text("actor").notNull().default("system"),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    status: text("status").notNull(), // 'SUCCESS' | 'REJECTED' | 'ERROR'
    httpStatus: integer("http_status"),
    latencyMs: integer("latency_ms"),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("audit_logs_created_at_idx").on(table.createdAt),
    index("audit_logs_correlation_idx").on(table.correlationId),
  ]
);

/**
 * Idempotency store for Enterprise HRIS/ERP bulk sync calls (/api/swp/sync).
 */
export const apiIdempotencyKeys = pgTable("api_idempotency_keys", {
  idempotencyKey: text("idempotency_key").primaryKey(),
  endpoint: text("endpoint").notNull(),
  requestHash: text("request_hash").notNull(),
  responseStatus: integer("response_status").notNull(),
  responseBody: jsonb("response_body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Live-synced Global Economic Indicators & Forecasts (IMF WEO DataMapper + World Bank Open Data).
 * Powers transparent macro-conditioned SWP 2027–2029 scenario forecasting.
 */
export const globalEconomicIndicators = pgTable(
  "global_economic_indicators",
  {
    id: serial("id").primaryKey(),
    provider: text("provider").notNull(), // 'IMF_WEO' | 'WORLD_BANK'
    indicatorCode: text("indicator_code").notNull(),
    indicatorName: text("indicator_name").notNull(),
    countryCode: text("country_code").notNull(),
    countryName: text("country_name").notNull(),
    fiscalYear: integer("fiscal_year").notNull(),
    value: numeric("value", { precision: 18, scale: 4 }).notNull(),
    unit: text("unit").notNull(),
    isForecast: boolean("is_forecast").notNull().default(false),
    sourceUrl: text("source_url").notNull(),
    portalUrl: text("portal_url").notNull(),
    dataUpdatedLabel: text("data_updated_label").notNull().default("2026-11"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("global_econ_unique").on(
      table.provider,
      table.indicatorCode,
      table.countryCode,
      table.fiscalYear
    ),
    index("global_econ_lookup_idx").on(
      table.provider,
      table.indicatorCode,
      table.countryCode,
      table.fiscalYear
    ),
  ]
);

/**
 * Verified External Competitor Benchmark Filings (IDX / Official Annual Reports).
 * Stores real audited 3-year historical Revenue, Production/Business Output, and Total Headcount
 * for same-industry peer benchmarking with mandatory source attribution (zero AI assumptions).
 */
export const competitorBenchmarks = pgTable(
  "competitor_benchmarks",
  {
    id: serial("id").primaryKey(),
    companyCode: text("company_code").notNull(),
    companyName: text("company_name").notNull(),
    ticker: text("ticker").notNull(),
    outlookIndustry: text("outlook_industry").notNull(), // Maps 1:1 to business_units.outlook_industry (Rule 3)
    country: text("country").notNull().default("Indonesia"),
    fiscalYear: integer("fiscal_year").notNull(),
    revenueIdr: numeric("revenue_idr", { precision: 22, scale: 2 }), // Full IDR (nullable per Rule 1)
    revenueOriginalText: text("revenue_original_text").notNull(), // Exact reported currency & FX basis if USD
    productionValue: numeric("production_value", { precision: 18, scale: 4 }), // Nullable if not uniformly disclosed
    productionUnit: text("production_unit"), // e.g., 'MMT', 'Rp triliun', 'Ribu ton', 'GWh'
    productionMetricLabel: text("production_metric_label"), // e.g., 'Coal Production', 'Total Loans'
    headcount: integer("headcount"), // Nullable per Rule 1
    headcountScope: text("headcount_scope").notNull().default("Consolidated Employees"),
    sourceName: text("source_name").notNull(),
    sourceUrl: text("source_url").notNull(),
    filingDate: date("filing_date").notNull(),
    notes: text("notes"),
    verificationStatus: text("verification_status").notNull().default("VERIFIED_PUBLIC_FILING"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("competitor_benchmarks_code_year_idx").on(table.companyCode, table.fiscalYear),
    index("competitor_benchmarks_industry_year_idx").on(table.outlookIndustry, table.fiscalYear),
  ]
);

/**
 * Corporate Users table for JWT Authentication & Role-Based Access Control (RBAC).
 * Password hashes use Node.js scrypt with per-user random salts (never plaintext).
 */
export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull().unique(),
    passwordHash: text("password_hash").notNull(),
    fullName: text("full_name").notNull(),
    role: text("role").notNull().default("HR_ANALYST"), // 'OE_DIVISION_HEAD' | 'SWP_SR_EXPERT' | 'HR_ANALYST'
    department: text("department").notNull().default("Corporate HR / Organization Effectiveness"),
    isActive: boolean("is_active").notNull().default(true),
    failedLoginAttempts: integer("failed_login_attempts").notNull().default(0),
    lockedUntil: timestamp("locked_until", { withTimezone: true }),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("users_email_idx").on(table.email)]
);

/**
 * Persisted Refresh Token store (SHA-256 hashed) supporting rotation, logout revocation,
 * and automatic reuse/replay attack detection.
 */
export const authRefreshTokens = pgTable(
  "auth_refresh_tokens",
  {
    id: text("id").primaryKey(), // JWT jti
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    userAgent: text("user_agent"),
    ipAddress: text("ip_address"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("auth_refresh_tokens_user_idx").on(table.userId),
    index("auth_refresh_tokens_expires_idx").on(table.expiresAt),
  ]
);
