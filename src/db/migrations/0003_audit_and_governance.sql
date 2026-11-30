-- LANTIP Strategic Workforce Planning — Phase 5 Backend Hardening Migration (0003_audit_and_governance)
-- Adds audit_logs, idempotency_keys, performance indexes, and client-ready BI views.
-- Strictly zero employee PII columns by design.

CREATE TABLE IF NOT EXISTS audit_logs (
  id SERIAL PRIMARY KEY,
  correlation_id TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  resource_type TEXT NOT NULL,
  resource_id TEXT,
  status TEXT NOT NULL CHECK (status IN ('SUCCESS', 'REJECTED', 'ERROR')),
  http_status INTEGER,
  latency_ms INTEGER,
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS audit_logs_created_at_idx ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_action_idx ON audit_logs (action, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_correlation_idx ON audit_logs (correlation_id);

CREATE TABLE IF NOT EXISTS api_idempotency_keys (
  idempotency_key TEXT PRIMARY KEY,
  endpoint TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER NOT NULL,
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS api_idempotency_created_idx ON api_idempotency_keys (created_at DESC);
CREATE INDEX IF NOT EXISTS chat_sessions_updated_idx ON chat_sessions (updated_at DESC);
CREATE INDEX IF NOT EXISTS swp_metrics_year_bu_idx ON swp_annual_metrics (fiscal_year, business_unit_id);

-- Client-ready PostgreSQL View: Latest Fiscal Year Snapshot per Business Unit
CREATE OR REPLACE VIEW v_bu_latest_snapshot AS
SELECT DISTINCT ON (bu.id)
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
  m.data_status,
  m.is_target_simulation,
  m.updated_at
FROM business_units bu
INNER JOIN swp_annual_metrics m ON m.business_unit_id = bu.id
WHERE bu.is_active = TRUE
ORDER BY bu.id, m.fiscal_year DESC;
