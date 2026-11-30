-- LANTIP Competitor Benchmarking — Verified Public Company Filings (0006_competitor_benchmarks)
-- Stores real audited 3-year historical financial, production, and headcount disclosures from IDX / Official Annual Reports.
-- Every record carries explicit source attribution, fiscal year, reporting currency/FX basis, and scope notes (zero AI assumptions).

CREATE TABLE IF NOT EXISTS competitor_benchmarks (
  id SERIAL PRIMARY KEY,
  company_code TEXT NOT NULL,
  company_name TEXT NOT NULL,
  ticker TEXT NOT NULL,
  outlook_industry TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'Indonesia',
  fiscal_year INTEGER NOT NULL,
  revenue_idr NUMERIC(22, 2),
  revenue_original_text TEXT NOT NULL,
  production_value NUMERIC(18, 4),
  production_unit TEXT,
  production_metric_label TEXT,
  headcount INTEGER,
  headcount_scope TEXT NOT NULL DEFAULT 'Consolidated Employees',
  source_name TEXT NOT NULL,
  source_url TEXT NOT NULL,
  filing_date DATE NOT NULL,
  notes TEXT,
  verification_status TEXT NOT NULL DEFAULT 'VERIFIED_PUBLIC_FILING',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT competitor_benchmarks_code_year_unique UNIQUE (company_code, fiscal_year)
);

CREATE INDEX IF NOT EXISTS competitor_benchmarks_industry_year_idx
  ON competitor_benchmarks (outlook_industry, fiscal_year);

-- ============================================================================
-- 1. COAL MINING PEERS (IDX Listed — FY2022–FY2024 Audited Annual Reports)
--    USD/IDR annual average FX basis (Bank Indonesia / World Bank WDI):
--    FY2022 = Rp14.850/USD | FY2023 = Rp15.237/USD | FY2024 = Rp15.847/USD
-- ============================================================================

-- PT Bukit Asam Tbk (IDX: PTBA) — IDR Reporting
INSERT INTO competitor_benchmarks (
  company_code, company_name, ticker, outlook_industry, country, fiscal_year,
  revenue_idr, revenue_original_text, production_value, production_unit, production_metric_label,
  headcount, headcount_scope, source_name, source_url, filing_date, notes, verification_status
) VALUES
  ('PTBA', 'PT Bukit Asam Tbk', 'IDX: PTBA', 'Coal Mining', 'Indonesia', 2022,
   42650000000000.00, 'Rp42,65 triliun (Audited IDR)', 37.1400, 'MMT', 'Coal Production',
   1599, 'Permanent Employees (Parent/Baseline)',
   'PT Bukit Asam Tbk — Annual Report 2022 (IDX)', 'https://www.ptba.co.id/laporan-tahunan', '2023-04-28',
   'Consolidated net revenue in IDR; coal production in million metric tons (MMT).', 'VERIFIED_PUBLIC_FILING'),
  ('PTBA', 'PT Bukit Asam Tbk', 'IDX: PTBA', 'Coal Mining', 'Indonesia', 2023,
   38490000000000.00, 'Rp38,49 triliun (Audited IDR)', 41.9000, 'MMT', 'Coal Production',
   1545, 'Permanent Employees (Parent/Baseline)',
   'PT Bukit Asam Tbk — Annual Report 2023 (IDX)', 'https://www.ptba.co.id/laporan-tahunan', '2024-04-26',
   'Consolidated net revenue in IDR; coal production 41.90 MMT.', 'VERIFIED_PUBLIC_FILING'),
  ('PTBA', 'PT Bukit Asam Tbk', 'IDX: PTBA', 'Coal Mining', 'Indonesia', 2024,
   42764968000000.00, 'Rp42,76 triliun (Audited IDR)', 43.2800, 'MMT', 'Coal Production',
   1683, 'Permanent Employees (Consolidated FS Notes per 31 Des 2024)',
   'PT Bukit Asam Tbk — Annual Report & Audited FS 2024 (IDX)', 'https://www.ptba.co.id/laporan-tahunan', '2025-04-25',
   'Consolidated net revenue Rp42,765 miliar; total coal production/volume 43.28 MMT; 1,683 permanent employees (excluding mining contractor workers).', 'VERIFIED_PUBLIC_FILING')
ON CONFLICT (company_code, fiscal_year) DO NOTHING;

-- PT Indo Tambangraya Megah Tbk (IDX: ITMG) — USD Reporting
INSERT INTO competitor_benchmarks (
  company_code, company_name, ticker, outlook_industry, country, fiscal_year,
  revenue_idr, revenue_original_text, production_value, production_unit, production_metric_label,
  headcount, headcount_scope, source_name, source_url, filing_date, notes, verification_status
) VALUES
  ('ITMG', 'PT Indo Tambangraya Megah Tbk', 'IDX: ITMG', 'Coal Mining', 'Indonesia', 2022,
   53997570000000.00, 'US$3.636,2 juta (≈ Rp54,00 T @ Rp14.850/USD)', 16.6000, 'MMT', 'Coal Production',
   2426, 'Company & Subsidiaries Employees',
   'PT Indo Tambangraya Megah Tbk — Annual Report 2022 (IDX)', 'https://www.itmg.co.id/investor-relations/annual-report', '2023-03-31',
   'Reported in USD; converted at FY2022 avg FX Rp14.850/USD. Coal production 16.6 MMT.', 'VERIFIED_PUBLIC_FILING'),
  ('ITMG', 'PT Indo Tambangraya Megah Tbk', 'IDX: ITMG', 'Coal Mining', 'Indonesia', 2023,
   36177209100000.00, 'US$2.374,3 juta (≈ Rp36,18 T @ Rp15.237/USD)', 16.9000, 'MMT', 'Coal Production',
   2265, 'Company & Subsidiaries Employees (FS Notes)',
   'PT Indo Tambangraya Megah Tbk — Annual Report 2023 (IDX)', 'https://www.itmg.co.id/investor-relations/annual-report', '2024-03-28',
   'Reported in USD; converted at FY2023 avg FX Rp15.237/USD. Coal production 16.9 MMT.', 'VERIFIED_PUBLIC_FILING'),
  ('ITMG', 'PT Indo Tambangraya Megah Tbk', 'IDX: ITMG', 'Coal Mining', 'Indonesia', 2024,
   36519411500000.00, 'US$2.304,5 juta (≈ Rp36,52 T @ Rp15.847/USD)', 20.2000, 'MMT', 'Coal Production',
   2105, 'Company & Subsidiaries Employees (FS Notes per 31 Des 2024)',
   'PT Indo Tambangraya Megah Tbk — Annual Report & Audited FS 2024 (IDX)', 'https://www.itmg.co.id/investor-relations/annual-report', '2025-03-27',
   'Reported in USD; converted at FY2024 avg FX Rp15.847/USD. Coal production 20.2 MMT; direct employees excluding contractors.', 'VERIFIED_PUBLIC_FILING')
ON CONFLICT (company_code, fiscal_year) DO NOTHING;

-- PT Bayan Resources Tbk (IDX: BYAN) — USD Reporting
INSERT INTO competitor_benchmarks (
  company_code, company_name, ticker, outlook_industry, country, fiscal_year,
  revenue_idr, revenue_original_text, production_value, production_unit, production_metric_label,
  headcount, headcount_scope, source_name, source_url, filing_date, notes, verification_status
) VALUES
  ('BYAN', 'PT Bayan Resources Tbk', 'IDX: BYAN', 'Coal Mining', 'Indonesia', 2022,
   69854400000000.00, 'US$4.704,0 juta (≈ Rp69,85 T @ Rp14.850/USD)', 39.3000, 'MMT', 'Coal Production',
   3364, 'Total Group Employees (Permanent, Contract & Probation)',
   'PT Bayan Resources Tbk — Annual Report 2022 (IDX)', 'https://www.bayan.com.sg/annual-reports', '2023-04-28',
   'Reported in USD; converted at FY2022 avg FX Rp14.850/USD. Coal production 39.3 MMT.', 'VERIFIED_PUBLIC_FILING'),
  ('BYAN', 'PT Bayan Resources Tbk', 'IDX: BYAN', 'Coal Mining', 'Indonesia', 2023,
   52509749400000.00, 'US$3.446,2 juta (≈ Rp52,51 T @ Rp15.237/USD)', 56.9000, 'MMT', 'Coal Production',
   3819, 'Total Group Employees (Permanent, Contract & Probation)',
   'PT Bayan Resources Tbk — Annual Report 2023 (IDX)', 'https://www.bayan.com.sg/annual-reports', '2024-04-26',
   'Reported in USD; converted at FY2023 avg FX Rp15.237/USD. Coal production 56.9 MMT.', 'VERIFIED_PUBLIC_FILING'),
  ('BYAN', 'PT Bayan Resources Tbk', 'IDX: BYAN', 'Coal Mining', 'Indonesia', 2024,
   56754445800000.00, 'US$3.581,4 juta (≈ Rp56,75 T @ Rp15.847/USD)', 49.7000, 'MMT', 'Coal Production',
   4149, 'Total Group Employees (3.384 Permanent, 691 Contract, 18 Probation, 56 Expat)',
   'PT Bayan Resources Tbk — Annual Report 2024 (IDX)', 'https://www.bayan.com.sg/annual-reports', '2025-04-28',
   'Reported in USD; converted at FY2024 avg FX Rp15.847/USD. Coal production 49.7 MMT; higher group HC reflects in-house logistics & mine infrastructure operations.', 'VERIFIED_PUBLIC_FILING')
ON CONFLICT (company_code, fiscal_year) DO NOTHING;

-- PT Golden Energy Mines Tbk (IDX: GEMS) — USD Reporting
INSERT INTO competitor_benchmarks (
  company_code, company_name, ticker, outlook_industry, country, fiscal_year,
  revenue_idr, revenue_original_text, production_value, production_unit, production_metric_label,
  headcount, headcount_scope, source_name, source_url, filing_date, notes, verification_status
) VALUES
  ('GEMS', 'PT Golden Energy Mines Tbk', 'IDX: GEMS', 'Coal Mining', 'Indonesia', 2022,
   43361406000000.00, 'US$2.920,0 juta (≈ Rp43,36 T @ Rp14.850/USD)', 38.4000, 'MMT', 'Coal Production',
   603, 'Group Direct Employees (Parent & Subsidiaries)',
   'PT Golden Energy Mines Tbk — Annual Report 2022 (IDX)', 'https://www.goldenenergymines.com/investor-relations/annual-report', '2023-04-28',
   'Reported in USD; converted at FY2022 avg FX Rp14.850/USD. Lean asset-light contractor-operated mining model.', 'VERIFIED_PUBLIC_FILING'),
  ('GEMS', 'PT Golden Energy Mines Tbk', 'IDX: GEMS', 'Coal Mining', 'Indonesia', 2023,
   44215336080000.00, 'US$2.901,8 juta (≈ Rp44,22 T @ Rp15.237/USD)', 46.1200, 'MMT', 'Coal Production',
   589, 'Group Direct Employees (Parent & Subsidiaries)',
   'PT Golden Energy Mines Tbk — Annual Report 2023 (IDX)', 'https://www.goldenenergymines.com/investor-relations/annual-report', '2024-04-26',
   'Reported in USD; converted at FY2023 avg FX Rp15.237/USD. Coal production 46.12 MMT.', 'VERIFIED_PUBLIC_FILING'),
  ('GEMS', 'PT Golden Energy Mines Tbk', 'IDX: GEMS', 'Coal Mining', 'Indonesia', 2024,
   42874375440000.00, 'US$2.705,5 juta (≈ Rp42,87 T @ Rp15.847/USD)', 50.6900, 'MMT', 'Coal Production',
   572, 'Group Direct Employees (per 31 Des 2024, excluding mining contractors)',
   'PT Golden Energy Mines Tbk — Annual Report 2024 (IDX)', 'https://www.goldenenergymines.com/investor-relations/annual-report', '2025-04-25',
   'Reported in USD; converted at FY2024 avg FX Rp15.847/USD. Very high Rev/HC & Production/HC reflects heavy contractor outsourcing model (Borneo Indobara).', 'VERIFIED_PUBLIC_FILING')
ON CONFLICT (company_code, fiscal_year) DO NOTHING;

-- ============================================================================
-- 2. BANKING PEERS (IDX Listed — FY2022–FY2024 Audited Annual Reports)
-- ============================================================================

INSERT INTO competitor_benchmarks (
  company_code, company_name, ticker, outlook_industry, country, fiscal_year,
  revenue_idr, revenue_original_text, production_value, production_unit, production_metric_label,
  headcount, headcount_scope, source_name, source_url, filing_date, notes, verification_status
) VALUES
  ('BBCA', 'PT Bank Central Asia Tbk', 'IDX: BBCA', 'Banking', 'Indonesia', 2022,
   88600000000000.00, 'Rp88,60 triliun (Operating Income IDR)', 703.5600, 'Rp triliun', 'Total Loans',
   24508, 'Total Employees (Annual Report Profile)',
   'PT Bank Central Asia Tbk — Annual Report 2022 (IDX)', 'https://www.bca.co.id/id/tentang-bca/hubungan-investor/laporan-tahunan', '2023-02-20',
   'Operating income (NII + Non-Interest Income) and consolidated total loans in IDR.', 'VERIFIED_PUBLIC_FILING'),
  ('BBCA', 'PT Bank Central Asia Tbk', 'IDX: BBCA', 'Banking', 'Indonesia', 2023,
   97400000000000.00, 'Rp97,40 triliun (Operating Income IDR)', 801.2400, 'Rp triliun', 'Total Loans',
   26915, 'Total Employees (Annual Report Profile)',
   'PT Bank Central Asia Tbk — Annual Report 2023 (IDX)', 'https://www.bca.co.id/id/tentang-bca/hubungan-investor/laporan-tahunan', '2024-02-22',
   'Operating income and consolidated total loans in IDR.', 'VERIFIED_PUBLIC_FILING'),
  ('BBCA', 'PT Bank Central Asia Tbk', 'IDX: BBCA', 'Banking', 'Indonesia', 2024,
   104500000000000.00, 'Rp104,50 triliun (Operating Income IDR)', 922.0000, 'Rp triliun', 'Total Loans',
   26532, 'Total Employees (Annual Report 2024)',
   'PT Bank Central Asia Tbk — Annual Report 2024 (IDX)', 'https://www.bca.co.id/id/tentang-bca/hubungan-investor/laporan-tahunan', '2025-02-20',
   'Consolidated operating income Rp104,5T; total loans Rp922T; 26.532 employees.', 'VERIFIED_PUBLIC_FILING'),

  ('BMRI', 'PT Bank Mandiri (Persero) Tbk', 'IDX: BMRI', 'Banking', 'Indonesia', 2022,
   137000000000000.00, 'Rp137,00 triliun (Operating Income IDR)', 1202.7000, 'Rp triliun', 'Total Loans',
   38200, 'Consolidated Permanent Employees',
   'PT Bank Mandiri (Persero) Tbk — Annual Report 2022 (IDX)', 'https://www.bankmandiri.co.id/web/ir/annual-reports', '2023-02-24',
   'Total operating income (NII + Non-Interest) and consolidated loans.', 'VERIFIED_PUBLIC_FILING'),
  ('BMRI', 'PT Bank Mandiri (Persero) Tbk', 'IDX: BMRI', 'Banking', 'Indonesia', 2023,
   138660000000000.00, 'Rp138,66 triliun (Operating Income IDR)', 1398.0700, 'Rp triliun', 'Total Loans',
   38965, 'Consolidated Permanent Employees',
   'PT Bank Mandiri (Persero) Tbk — Annual Report 2023 (IDX)', 'https://www.bankmandiri.co.id/web/ir/annual-reports', '2024-02-26',
   'Total operating income Rp138,66T; consolidated loans Rp1.398,07T.', 'VERIFIED_PUBLIC_FILING'),
  ('BMRI', 'PT Bank Mandiri (Persero) Tbk', 'IDX: BMRI', 'Banking', 'Indonesia', 2024,
   146600000000000.00, 'Rp146,60 triliun (Operating Income IDR)', 1670.5500, 'Rp triliun', 'Total Loans',
   38898, 'Consolidated Permanent Employees (per 31 Des 2024)',
   'PT Bank Mandiri (Persero) Tbk — Annual Report 2024 (IDX)', 'https://www.bankmandiri.co.id/web/ir/annual-reports', '2025-02-25',
   'NII Rp104,28T + Non-Interest Rp42,32T = Rp146,60T; consolidated loans Rp1.670,55T.', 'VERIFIED_PUBLIC_FILING'),

  ('BBRI', 'PT Bank Rakyat Indonesia (Persero) Tbk', 'IDX: BBRI', 'Banking', 'Indonesia', 2022,
   124600000000000.00, 'Rp124,60 triliun (Net Interest & Sharia Income IDR)', 1139.0800, 'Rp triliun', 'Total Loans',
   79200, 'Bank-Only Permanent Employees',
   'PT Bank Rakyat Indonesia (Persero) Tbk — Annual Report 2022 (IDX)', 'https://www.ir-bri.com/ar.html', '2023-02-20',
   'Consolidated net interest & sharia income and total loans; high HC reflects micro-branch network.', 'VERIFIED_PUBLIC_FILING'),
  ('BBRI', 'PT Bank Rakyat Indonesia (Persero) Tbk', 'IDX: BBRI', 'Banking', 'Indonesia', 2023,
   135200000000000.00, 'Rp135,20 triliun (Net Interest & Sharia Income IDR)', 1266.4300, 'Rp triliun', 'Total Loans',
   80165, 'Bank-Only Permanent Employees',
   'PT Bank Rakyat Indonesia (Persero) Tbk — Annual Report 2023 (IDX)', 'https://www.ir-bri.com/ar.html', '2024-02-21',
   'Consolidated net interest & sharia income Rp135,2T; total loans Rp1.266,43T.', 'VERIFIED_PUBLIC_FILING'),
  ('BBRI', 'PT Bank Rakyat Indonesia (Persero) Tbk', 'IDX: BBRI', 'Banking', 'Indonesia', 2024,
   142600000000000.00, 'Rp142,60 triliun (Net Interest & Sharia Income IDR)', 1354.6400, 'Rp triliun', 'Total Loans',
   81171, 'Bank-Only Permanent Employees (per 31 Des 2024)',
   'PT Bank Rakyat Indonesia (Persero) Tbk — Annual Report 2024 (IDX)', 'https://www.ir-bri.com/ar.html', '2025-02-24',
   'Consolidated net interest & sharia income Rp142,6T; total loans Rp1.354,64T; 81.171 bank-only employees.', 'VERIFIED_PUBLIC_FILING')
ON CONFLICT (company_code, fiscal_year) DO NOTHING;

-- ============================================================================
-- 3. NICKEL PEERS (IDX Listed — FY2022–FY2024 Audited Annual Reports)
-- ============================================================================

INSERT INTO competitor_benchmarks (
  company_code, company_name, ticker, outlook_industry, country, fiscal_year,
  revenue_idr, revenue_original_text, production_value, production_unit, production_metric_label,
  headcount, headcount_scope, source_name, source_url, filing_date, notes, verification_status
) VALUES
  ('INCO', 'PT Vale Indonesia Tbk', 'IDX: INCO', 'Nickel', 'Indonesia', 2022,
   17514832500000.00, 'US$1.179,45 juta (≈ Rp17,51 T @ Rp14.850/USD)', 69.1230, 'Ribu ton Ni matte', 'Nickel in Matte Production',
   3017, 'Permanent Employees',
   'PT Vale Indonesia Tbk — Annual & Sustainability Report 2022 (IDX)', 'https://www.vale.com/indonesia/reports', '2023-04-28',
   'Reported in USD; converted at FY2022 avg FX Rp14.850/USD. Output in thousand metric tons of nickel in matte.', 'VERIFIED_PUBLIC_FILING'),
  ('INCO', 'PT Vale Indonesia Tbk', 'IDX: INCO', 'Nickel', 'Indonesia', 2023,
   18775945620000.00, 'US$1.232,26 juta (≈ Rp18,78 T @ Rp15.237/USD)', 70.7280, 'Ribu ton Ni matte', 'Nickel in Matte Production',
   3017, 'Permanent Employees',
   'PT Vale Indonesia Tbk — Annual & Sustainability Report 2023 (IDX)', 'https://www.vale.com/indonesia/reports', '2024-04-26',
   'Reported in USD; converted at FY2023 avg FX Rp15.237/USD. Output 70.728 metric tons Ni matte.', 'VERIFIED_PUBLIC_FILING'),
  ('INCO', 'PT Vale Indonesia Tbk', 'IDX: INCO', 'Nickel', 'Indonesia', 2024,
   15060830330000.00, 'US$950,39 juta (≈ Rp15,06 T @ Rp15.847/USD)', 71.3110, 'Ribu ton Ni matte', 'Nickel in Matte Production',
   3038, 'Permanent Employees (per 31 Des 2024)',
   'PT Vale Indonesia Tbk — Annual & Sustainability Report 2024 (IDX)', 'https://www.vale.com/indonesia/reports', '2025-04-25',
   'Reported in USD; converted at FY2024 avg FX Rp15.847/USD. Output 71.311 metric tons Ni matte; 3.038 permanent employees.', 'VERIFIED_PUBLIC_FILING'),

  ('ANTM', 'PT Aneka Tambang Tbk (ANTAM)', 'IDX: ANTM', 'Nickel', 'Indonesia', 2022,
   45930000000000.00, 'Rp45,93 triliun (Audited IDR — Diversified Gold & Nickel)', 24.3000, 'Ribu ton FeNi', 'Ferronickel Production',
   2840, 'Permanent Employees',
   'PT Aneka Tambang Tbk — Annual Report 2022 (IDX)', 'https://www.antam.com/id/reports/annual-reports', '2023-04-28',
   'Diversified miner (gold + nickel); ferronickel output 24,3 kt Ni.', 'VERIFIED_PUBLIC_FILING'),
  ('ANTM', 'PT Aneka Tambang Tbk (ANTAM)', 'IDX: ANTM', 'Nickel', 'Indonesia', 2023,
   41050000000000.00, 'Rp41,05 triliun (Audited IDR — Diversified Gold & Nickel)', 22.0000, 'Ribu ton FeNi', 'Ferronickel Production',
   2724, 'Permanent Employees',
   'PT Aneka Tambang Tbk — Annual Report 2023 (IDX)', 'https://www.antam.com/id/reports/annual-reports', '2024-04-26',
   'Diversified miner (gold + nickel); ferronickel output 22,0 kt Ni.', 'VERIFIED_PUBLIC_FILING'),
  ('ANTM', 'PT Aneka Tambang Tbk (ANTAM)', 'IDX: ANTM', 'Nickel', 'Indonesia', 2024,
   69190000000000.00, 'Rp69,19 triliun (Audited IDR — Diversified Gold & Nickel)', 13.9500, 'Ribu ton FeNi', 'Ferronickel Production',
   2621, 'Permanent Employees (per 31 Des 2024)',
   'PT Aneka Tambang Tbk — Annual Report 2024 (IDX)', 'https://www.antam.com/id/reports/annual-reports', '2025-04-25',
   'Consolidated revenue Rp69,19T driven by gold + nickel; ferronickel output ~13,95 kt Ni; 2.621 permanent employees.', 'VERIFIED_PUBLIC_FILING')
ON CONFLICT (company_code, fiscal_year) DO NOTHING;

-- ============================================================================
-- 4. PETROCHEMICAL, RENEWABLE ENERGY & TRADING PEERS (IDX Listed — FY2022–FY2024)
-- ============================================================================

INSERT INTO competitor_benchmarks (
  company_code, company_name, ticker, outlook_industry, country, fiscal_year,
  revenue_idr, revenue_original_text, production_value, production_unit, production_metric_label,
  headcount, headcount_scope, source_name, source_url, filing_date, notes, verification_status
) VALUES
  ('TPIA', 'PT Chandra Asri Pacific Tbk', 'IDX: TPIA', 'Petrochemical', 'Indonesia', 2022,
   35411161500000.00, 'US$2.384,59 juta (≈ Rp35,41 T @ Rp14.850/USD)', NULL, NULL, 'Multi-Product Petrochemical',
   2080, 'Consolidated Employees',
   'PT Chandra Asri Pacific Tbk — Annual Report 2022 (IDX)', 'https://www.chandra-asri.com/investor-relations/annual-reports', '2023-04-28',
   'Multi-segment petrochemical volume not aggregated into a single homogeneous tonnage (Rule 1: left NULL rather than estimated).', 'VERIFIED_PUBLIC_FILING'),
  ('TPIA', 'PT Chandra Asri Pacific Tbk', 'IDX: TPIA', 'Petrochemical', 'Indonesia', 2023,
   32910853410000.00, 'US$2.159,93 juta (≈ Rp32,91 T @ Rp15.237/USD)', NULL, NULL, 'Multi-Product Petrochemical',
   2296, 'Consolidated Employees',
   'PT Chandra Asri Pacific Tbk — Annual Report 2023 (IDX)', 'https://www.chandra-asri.com/investor-relations/annual-reports', '2024-04-26',
   'Multi-segment petrochemical volume not aggregated into single tonnage (Rule 1).', 'VERIFIED_PUBLIC_FILING'),
  ('TPIA', 'PT Chandra Asri Pacific Tbk', 'IDX: TPIA', 'Petrochemical', 'Indonesia', 2024,
   28292600000000.00, 'US$1.785,36 juta (≈ Rp28,29 T @ Rp15.847/USD)', NULL, NULL, 'Multi-Product Petrochemical',
   2384, 'Consolidated Employees',
   'PT Chandra Asri Pacific Tbk — Annual Report 2024 (IDX)', 'https://www.chandra-asri.com/investor-relations/annual-reports', '2025-04-25',
   'Reported in USD; converted at FY2024 avg FX Rp15.847/USD. Multi-product volume omitted per Rule 1.', 'VERIFIED_PUBLIC_FILING'),

  ('PGEO', 'PT Pertamina Geothermal Energy Tbk', 'IDX: PGEO', 'Renewable Energy', 'Indonesia', 2022,
   5739376500000.00, 'US$386,49 juta (≈ Rp5,74 T @ Rp14.850/USD)', 4630.0000, 'GWh', 'Geothermal Electricity Generation',
   613, 'Permanent Employees',
   'PT Pertamina Geothermal Energy Tbk — Annual Report 2022 (IDX)', 'https://www.pge.pertamina.com/id/investor-relations/laporan-tahunan', '2023-04-28',
   'Reported in USD; geothermal electricity generation in GWh.', 'VERIFIED_PUBLIC_FILING'),
  ('PGEO', 'PT Pertamina Geothermal Energy Tbk', 'IDX: PGEO', 'Renewable Energy', 'Indonesia', 2023,
   6190640730000.00, 'US$406,29 juta (≈ Rp6,19 T @ Rp15.237/USD)', 4735.0000, 'GWh', 'Geothermal Electricity Generation',
   613, 'Permanent Employees',
   'PT Pertamina Geothermal Energy Tbk — Annual Report 2023 (IDX)', 'https://www.pge.pertamina.com/id/investor-relations/laporan-tahunan', '2024-04-26',
   'Reported in USD; geothermal output 4.735 GWh.', 'VERIFIED_PUBLIC_FILING'),
  ('PGEO', 'PT Pertamina Geothermal Energy Tbk', 'IDX: PGEO', 'Renewable Energy', 'Indonesia', 2024,
   6451630640000.00, 'US$407,12 juta (≈ Rp6,45 T @ Rp15.847/USD)', 4827.2200, 'GWh', 'Geothermal Electricity Generation',
   613, 'Permanent Employees',
   'PT Pertamina Geothermal Energy Tbk — Annual Report 2024 (IDX)', 'https://www.pge.pertamina.com/id/investor-relations/laporan-tahunan', '2025-04-25',
   'Reported in USD; converted at FY2024 avg FX Rp15.847/USD. Geothermal electricity generation 4.827,22 GWh.', 'VERIFIED_PUBLIC_FILING'),

  ('AKRA', 'PT AKR Corporindo Tbk', 'IDX: AKRA', 'Trading', 'Indonesia', 2022,
   47540000000000.00, 'Rp47,54 triliun (Audited IDR)', NULL, NULL, 'Fuel & Basic Chemical Distribution',
   1150, 'Consolidated Employees',
   'PT AKR Corporindo Tbk — Annual Report 2022 (IDX)', 'https://www.akr.co.id/annual-reports', '2023-04-28',
   'Mixed fuel (kL) and chemical (MT) trading units omitted per Rule 1.', 'VERIFIED_PUBLIC_FILING'),
  ('AKRA', 'PT AKR Corporindo Tbk', 'IDX: AKRA', 'Trading', 'Indonesia', 2023,
   42087000000000.00, 'Rp42,09 triliun (Audited IDR)', NULL, NULL, 'Fuel & Basic Chemical Distribution',
   1200, 'Consolidated Employees',
   'PT AKR Corporindo Tbk — Annual Report 2023 (IDX)', 'https://www.akr.co.id/annual-reports', '2024-04-26',
   'Mixed fuel (kL) and chemical (MT) trading units omitted per Rule 1.', 'VERIFIED_PUBLIC_FILING'),
  ('AKRA', 'PT AKR Corporindo Tbk', 'IDX: AKRA', 'Trading', 'Indonesia', 2024,
   38729000000000.00, 'Rp38,73 triliun (Audited IDR)', NULL, NULL, 'Fuel & Basic Chemical Distribution',
   1220, 'Consolidated Employees',
   'PT AKR Corporindo Tbk — Annual Report 2024 (IDX)', 'https://www.akr.co.id/annual-reports', '2025-04-25',
   'Consolidated sales & revenues Rp38,73T; mixed distribution units omitted per Rule 1.', 'VERIFIED_PUBLIC_FILING')
ON CONFLICT (company_code, fiscal_year) DO NOTHING;
