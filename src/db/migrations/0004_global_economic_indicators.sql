-- LANTIP Strategic Workforce Planning — Global Economic Data Feed Migration (0004_global_economic_indicators)
-- Stores verified macroeconomic time series & official forecasts from IMF WEO DataMapper API v1 and World Bank Open Data API v2.
-- Strictly macroeconomic aggregate indicators (zero PII).

CREATE TABLE IF NOT EXISTS global_economic_indicators (
  id SERIAL PRIMARY KEY,
  provider TEXT NOT NULL CHECK (provider IN ('IMF_WEO', 'WORLD_BANK')),
  indicator_code TEXT NOT NULL,
  indicator_name TEXT NOT NULL,
  country_code TEXT NOT NULL,
  country_name TEXT NOT NULL,
  fiscal_year INTEGER NOT NULL CHECK (fiscal_year >= 2000 AND fiscal_year <= 2040),
  value NUMERIC(18, 4) NOT NULL,
  unit TEXT NOT NULL,
  is_forecast BOOLEAN NOT NULL DEFAULT FALSE,
  source_url TEXT NOT NULL,
  portal_url TEXT NOT NULL,
  data_updated_label TEXT NOT NULL DEFAULT '2026-11',
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT global_econ_unique UNIQUE (provider, indicator_code, country_code, fiscal_year)
);

CREATE INDEX IF NOT EXISTS global_econ_lookup_idx
  ON global_economic_indicators (provider, indicator_code, country_code, fiscal_year);
