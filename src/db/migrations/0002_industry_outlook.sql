-- LANTIP Strategic Workforce Planning — Phase 3 (P2) Industry Outlook Schema Migration (0002_industry_outlook)
-- Stores vetted, dated external outlook sources across the 8 mapped SWP industries (Slide 5 & Slide 6).

CREATE TABLE IF NOT EXISTS industry_outlook_sources (
  id SERIAL PRIMARY KEY,
  source_code TEXT NOT NULL UNIQUE,
  outlook_industry TEXT NOT NULL,
  publisher TEXT NOT NULL,
  publisher_category TEXT NOT NULL CHECK (
    publisher_category IN ('MULTILATERAL', 'ENERGY_AGENCY', 'REGULATOR', 'INDUSTRY_RESEARCH')
  ),
  report_title TEXT NOT NULL,
  publication_date DATE NOT NULL,
  source_url TEXT NOT NULL,
  outlook_horizon TEXT NOT NULL,
  verification_status TEXT NOT NULL DEFAULT 'VERIFIED_APPROVED' CHECK (
    verification_status IN ('VERIFIED_APPROVED', 'PENDING_REVIEW', 'ARCHIVED')
  ),
  macro_signals JSONB NOT NULL,
  workforce_implications JSONB NOT NULL,
  uncertainty_notes TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS industry_outlook_industry_idx
  ON industry_outlook_sources (outlook_industry, verification_status);
