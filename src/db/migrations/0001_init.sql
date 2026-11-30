-- LANTIP Strategic Workforce Planning — PostgreSQL Schema Migration (0001_init)
-- Compatible with PostgreSQL 15/16+ and embedded PGlite.
-- Strictly BU-level aggregated schema (no employee PII columns by design).

CREATE TABLE IF NOT EXISTS dataset_batches (
  id SERIAL PRIMARY KEY,
  batch_code TEXT NOT NULL UNIQUE,
  source_name TEXT NOT NULL,
  source_type TEXT NOT NULL,
  data_status TEXT NOT NULL,
  cut_off_label TEXT NOT NULL,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS business_units (
  id SERIAL PRIMARY KEY,
  bu_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  industry TEXT NOT NULL,
  outlook_industry TEXT NOT NULL,
  aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
  business_target_unit TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS swp_annual_metrics (
  id SERIAL PRIMARY KEY,
  business_unit_id INTEGER NOT NULL REFERENCES business_units(id) ON DELETE CASCADE,
  fiscal_year INTEGER NOT NULL,
  headcount INTEGER CHECK (headcount IS NULL OR headcount >= 0),
  revenue_idr NUMERIC(22, 2) CHECK (revenue_idr IS NULL OR revenue_idr >= 0),
  business_target_value NUMERIC(18, 4),
  business_target_unit TEXT,
  denominator_type TEXT NOT NULL DEFAULT 'HC annual snapshot',
  data_status TEXT NOT NULL DEFAULT 'DUMMY',
  is_target_simulation BOOLEAN NOT NULL DEFAULT FALSE,
  source_sheet TEXT NOT NULL DEFAULT 'Revenue + HC master',
  batch_id INTEGER REFERENCES dataset_batches(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT swp_annual_metrics_bu_year_unique UNIQUE (business_unit_id, fiscal_year)
);

CREATE INDEX IF NOT EXISTS swp_annual_metrics_year_idx ON swp_annual_metrics (fiscal_year);

CREATE TABLE IF NOT EXISTS hc_movements (
  id SERIAL PRIMARY KEY,
  business_unit_id INTEGER NOT NULL REFERENCES business_units(id) ON DELETE CASCADE,
  fiscal_year INTEGER NOT NULL,
  effective_date DATE NOT NULL,
  movement_category TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('IN', 'OUT')),
  hc_impact INTEGER NOT NULL CHECK (hc_impact > 0),
  period_label TEXT,
  notes TEXT,
  batch_id INTEGER REFERENCES dataset_batches(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS hc_movements_bu_year_idx ON hc_movements (business_unit_id, fiscal_year);

CREATE TABLE IF NOT EXISTS swp_metric_rules (
  id SERIAL PRIMARY KEY,
  rule_code TEXT NOT NULL UNIQUE,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_sessions (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  tool_payloads JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS chat_messages_session_idx ON chat_messages (session_id);

-- Deterministic PostgreSQL View for SWP Productivity (Rule 1: NULL if HC is NULL or 0, or Revenue is NULL)
CREATE OR REPLACE VIEW v_swp_productivity AS
SELECT
  m.id,
  bu.id AS business_unit_id,
  bu.bu_code,
  bu.name AS business_unit,
  bu.display_name,
  bu.industry,
  bu.outlook_industry,
  m.fiscal_year,
  m.headcount,
  m.revenue_idr,
  CASE
    WHEN m.revenue_idr IS NOT NULL AND m.headcount IS NOT NULL AND m.headcount > 0
      THEN (m.revenue_idr / m.headcount / 1000000000.0)
    ELSE NULL
  END AS revenue_per_hc_miliar,
  m.business_target_value,
  m.business_target_unit,
  m.denominator_type,
  m.data_status,
  m.is_target_simulation,
  m.source_sheet
FROM swp_annual_metrics m
INNER JOIN business_units bu ON bu.id = m.business_unit_id;
