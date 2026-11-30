# LANTIP — Workforce Intelligence Live Chat (SWP AI Pilot: P0 + P1 + P2)

Strategic Workforce Planning & Productivity AI Assistant for Corporate HR / Organization Effectiveness, powered by **Next.js (App Router)**, **TypeScript**, **Vercel AI SDK + Google Gemini**, **Apache ECharts**, and **PostgreSQL (Drizzle ORM)**.

> *"Right capability, right size, right cost — augmented, not added."*  
> Human Owner: **SWP Sr Expert** • Approver: **OE Division Head**

---

## Key Capabilities (P0 + P1 + P2)

- **PostgreSQL-Only Architecture (Zero Excel Runtime Dependency):**
  - Clean relational schema (`business_units`, `swp_annual_metrics`, `hc_movements`, `industry_outlook_sources`, `global_economic_indicators`, `dataset_batches`, `swp_metric_rules`, `chat_sessions`, `chat_messages`, `audit_logs`, `api_idempotency_keys`) plus deterministic SQL views `v_swp_productivity` & `v_bu_latest_snapshot`.
  - Version-tracked pure SQL migrations (`src/db/migrations/0001_init.sql` through `0005_seed_swp_master.sql`) run via `npm run db:migrate` to provision schema and idempotently seed the 10 BUs × 7 years dummy baseline directly in PostgreSQL.
  - Supports **Docker / Client Enterprise PostgreSQL** via `DATABASE_URL` (`pg`), with an automatic **local embedded PostgreSQL (`PGlite`)** fallback when `DB_MODE=auto` and external Postgres is unreachable.
- **Deterministic Tool-Calling AI & Prompt Engineering Governance (Prompt `v2.0`):**
  - Gemini (`gemini-3.5-flash-lite` by default, with transparent Gemini 3 `thoughtSignature` preservation across JSON & SSE streaming multi-step tool loops) calls 9 typed PostgreSQL analytics & macro-forecasting tools (`getSwpMetrics`, `generateSwpChart`, `compareBusinessUnits`, `generatePortfolioVisual`, `getHcWaterfall`, `getIndustryOutlook`, `forecastSwpWithGlobalEconomy`, `getGlobalEconomicIndicators`, `getPortfolioOverview`) rather than calculating numbers or fabricating citations in prose.
  - Formal prompt engineering artifacts: `prompts/prompt_spec.md`, `prompts/lantip-system-v2.md`, `prompts/lantip-system-v1.md`, and `prompts/CHANGELOG.md`.
  - Enforces all 4 SWP Metric Guide rules, BU-level privacy (no individual PII), mandatory provenance (`BU • Year • Unit • Source • DATA DUMMY`), macro-to-workforce boundaries, and human-in-the-loop advisory governance.
- **P1 + Phase 4 — Audit-Grade SWP Visuals & Export (Apache ECharts):**
  - Standard SWP blue column charts (strictly zero baseline, direct value labels above bars, subtle gridlines), Bar/Line toggle, and **hatched/hollow FY2026 target-simulation encoding** so illustrative target projections are visually unmistakable from historical snapshots.
  - **Perceptual-Honesty Revenue vs. HC Views:** Defaults to a **2-Panel Synchronized Small Multiples** layout (eliminating dual-axis correlation illusions), with one-click switching to **`Index = 100`** proportional growth or signposted **Dual Axis**.
  - **10-BU Portfolio Visuals:** **Small Multiples Trend Grid** (Shared Y-Axis vs. Own Y-Axis toggle) and **Headcount vs. Revenue/HC Positioning Scatter** (colorblind-safe color + distinct marker shapes per industry + median crosshairs illustrating Rule 3).
  - **Accessibility & Slide-Ready Export:** One-click **CVD/Print Pattern Mode** (ECharts decals), accessible **Data Table** toggle + ARIA narrative summaries, **CSV export**, and **Slide-Ready Composite PNG export** embedding the chart title, takeaway, source, and `DATA DUMMY` footer.
  - **Conditional HC Waterfall IN–OUT Bridge:** Checks `hc_movements` in PostgreSQL; refuses to invent movement numbers when empty, supports Yearly vs. Category Drill-Down, auto-reconciliation & variance highlighting, and populates cleanly from HRIS/ERP batches via `POST /api/swp/sync`.
- **P2 — Cited Industry Outlook (2027–2029) & Guided Follow-Up:**
  - Maps all 10 Business Units to Slide 5's 8 industries (`Coal Mining`, `Nickel`, `Banking`, `Insurance`, `Petrochemical`, `Renewable Energy`, `Trading`, `Education`) backed by verified approved sources (IEA, World Bank, IMF, OECD) in `industry_outlook_sources` with publisher, publication date, URL, horizon, and explicit uncertainty notes.
  - Automatic `SCENARIO_ONLY_NO_VERIFIED_SOURCE` fallback (Base / Upside / Downside qualitative scenarios with zero fabricated URLs) if no verified approved source is active for an industry.
  - Interactive **Industry Outlook (P2)** tab in `Data & Charts` allowing SWP Sr Expert to review citations or archive/reactivate sources.
- **Global Economic Data Feed & AI Macro Scenario Forecasting (IMF WEO + World Bank WDI):**
  - Live free REST API connectors (`npm run economy:sync` or `POST /api/swp/economy`) syncing official macroeconomic time series & 2026–2030 forecasts from **IMF WEO DataMapper API v1** (`NGDP_RPCH`, `PCPIPCH`, `LUR` for Indonesia, World, China, India, USA) and **World Bank Open Data API v2** (`NY.GDP.MKTP.KD.ZG`, `FP.CPI.TOTL.ZG`, `PA.NUS.FCRF` USD/IDR, `FR.INR.LEND`, `SL.UEM.TOTL.ZS`) into PostgreSQL (`global_economic_indicators`).
  - Deterministic **Macro-Conditioned Elasticity Scenario Model** (`src/lib/swp-forecast.ts`) generating auditable FY2027–FY2029 **Base / Upside / Downside** projections with ECharts fan charts, explicit sector elasticity formulas, historical MAPE backtesting, and strict SWP governance boundaries.
- **Phase 5 — Enterprise Frontend UX, Persistence & WCAG 2.1 AA:**
  - **PostgreSQL Chat Session History & Audit Log:** Automatic multi-turn persistence (`chat_sessions` & `chat_messages` with serialized chart/outlook payloads via `/api/chat/sessions`), responsive sidebar/mobile drawer, session resume/delete, and one-click **Executive Markdown Brief (`.md`)** transcript export.
  - **Performance Code-Splitting:** Heavy **Apache ECharts** and **SWP Data Explorer Drawer** are dynamically lazy-loaded via `next/dynamic`, paired with `next/image` avatar optimization and memoized message cards (`ChatMessageBubble`).
  - **Power-User Chat UX & WCAG 2.1 AA:** Auto-resizing multi-line composer (`Enter` send / `Shift+Enter` newline), `Stop` streaming, `Copy` / `Regenerate` controls, 1-click BU context bar, smart auto-scroll pill, `Ctrl+K` Data Explorer shortcut, `Escape` modal dismissal, skip link, ARIA live regions/dialog/tablist semantics, native table buttons, and `prefers-reduced-motion` support.

---

## Quick Start

### 1. Configure Environment Variables
Copy `.env.example` to `.env.local` and insert your Google Gemini API key:

```powershell
Copy-Item .env.example .env.local
```

Edit `.env.local`:
```env
GOOGLE_GENERATIVE_AI_API_KEY=your_actual_gemini_api_key
GEMINI_MODEL=gemini-3.5-flash-lite
DATABASE_URL=postgresql://lantip:lantip_dev_password@localhost:5432/lantip_swp
DB_MODE=auto
```

### 2. Start PostgreSQL & Run SQL Migrations

**Option A — Docker PostgreSQL (Recommended for local parity):**
```powershell
npm run db:up
npm run db:setup
```

**Option B — Client's Existing PostgreSQL Database:**
Set `DATABASE_URL=postgresql://user:pass@host:5432/dbname` and `DB_MODE=postgres` in `.env.local`, then run:
```powershell
npm run db:setup
```

**Option C — Local Zero-Docker Quick Preview:**
Leave `DB_MODE=auto` (or set `DB_MODE=pglite`). If PostgreSQL is not reachable, LANTIP automatically runs an embedded PostgreSQL engine (`PGlite`) at `./data/pglite` using the exact same SQL migrations (`0001`–`0005`).

### 3. Run the Application
```powershell
npm run dev
```
Open [http://localhost:3000](http://localhost:3000).

### 4. Run Automated UAT & Prompt Evaluation Suites
```powershell
npm test           # Deterministic UAT + P2 Outlook + Prompt Spec regression tests (offline)
npm run eval:prompt # Live Gemini prompt evaluation across 8 happy-path, edge & adversarial cases
```

---

## Connecting Client Production Database Later

Because all analytics query PostgreSQL tables/views directly, see `docs/backend-architecture.md` and `docs/openapi.yaml` for the full integration specification. Two production paths are ready out-of-the-box:

1. **REST ETL Sync (`POST /api/swp/sync`):** Configure `DATABASE_URL`, `DB_MODE=postgres`, and `ADMIN_API_KEY`, then push aggregated BU metrics and/or HC movements with `Idempotency-Key` headers (PII keys are rejected automatically with HTTP 400).
2. **Direct PostgreSQL ETL:** Run `npm run db:migrate` against the client's PostgreSQL instance and populate `business_units`, `swp_annual_metrics` (`data_status = 'ACTUAL'`), and `hc_movements` directly. Zero changes are required to the chat tools, chart engine, or UI.
