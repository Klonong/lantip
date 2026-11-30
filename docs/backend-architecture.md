# LANTIP Backend Architecture Specification

## 1. High-Level Architecture

| Dimension | Decision | Rationale |
|---|---|---|
| **Architecture Pattern** | **Modular Monolith** (Next.js App Router Route Handlers + Typed Domain Services) | Best fit for Corporate HR SWP team size & latency: zero distributed network hops between AI tools and PostgreSQL, single deployable container, clean separation into `db/`, `lib/`, and `app/api/`. |
| **Database Engine** | **PostgreSQL 16+** (`pg` connection pool, Drizzle ORM) + local `PGlite` dev fallback | ACID compliance, strict `CHECK`/`UNIQUE` constraints, deterministic SQL views (`v_swp_productivity`, `v_bu_latest_snapshot`), and direct cutover to client enterprise PostgreSQL. |
| **API Contract** | REST + Streaming Data Stream (`docs/openapi.yaml`, OpenAPI 3.1.0) | Machine-readable contract with `X-Correlation-ID`, `Idempotency-Key`, rate-limit headers, and uniform error envelopes. |
| **Migration Strategy** | Checksum-verified `schema_migrations` tracking (`0001` → `0003`) using expand-and-contract SQL | Each migration runs exactly once per database and caches per connection so hot requests incur zero DDL overhead. |
| **Caching Strategy** | In-memory 60s TTL cache (`swpCache`) with immediate write-through invalidation on `import` / `sync` / `outlook` mutations | Sub-5ms reads for `/api/swp/overview` and `/api/swp/outlook`; swappable to Redis when scaling horizontally to multiple pods. |
| **Security & Privacy** | Defense-in-depth: HTTP security headers, sliding-window rate limits, constant-time `ADMIN_API_KEY`, 5 MB + OOXML magic-byte upload checks, and recursive **PII key rejection** | Enforces BU-level aggregated privacy at the API & schema boundaries before data ever reaches PostgreSQL or Gemini. |

---

## 2. PostgreSQL Schema & Indexing Overview

```text
dataset_batches (1) ──< swp_annual_metrics (N) >── (1) business_units (10 BUs)
dataset_batches (1) ──< hc_movements (N)       >── (1) business_units
swp_metric_rules        (Governance Rules 1–4 & KPI definitions)
industry_outlook_sources (8 mapped industries × approved dated HTTPS citations)
chat_sessions (1)   ──< chat_messages (N)      (Multi-turn audit & chart payload replay)
audit_logs              (Correlation-linked API & governance event ledger)
api_idempotency_keys    (Deduplication store for Enterprise ETL retries)
schema_migrations       (Checksum-verified migration registry)
```

### Key Views & Constraints
- **`v_swp_productivity`:** Computes `revenue_idr / headcount / 1e9` ONLY when `headcount > 0` and `revenue_idr IS NOT NULL` (enforcing Rule 1 in SQL).
- **`v_bu_latest_snapshot`:** `DISTINCT ON (bu.id)` snapshot view for direct client BI / dashboard queries.
- **Zero PII Columns:** `hc_movements`, `swp_annual_metrics`, and `audit_logs` contain NO employee name, NIK, email, or compensation columns by design.

---

## 3. Enterprise Client Database Integration Guide (Replacing Dummy Baseline)

When transitioning from the migrated PostgreSQL dummy baseline (`0005_seed_swp_master.sql`) to live corporate HRIS/ERP data, you have **two clean integration paths** requiring zero application code changes:

### Path A — Push via Idempotent REST ETL (`POST /api/swp/sync`)
Recommended for **Airflow, n8n, Azure Data Factory, or scheduled ETL jobs**:
1. Set `DATABASE_URL` (client PostgreSQL), `DB_MODE=postgres`, and a strong `ADMIN_API_KEY` in production secrets.
2. Run `npm run db:migrate` once during deployment.
3. Have your ETL job `POST /api/swp/sync` with:
   - Header: `Authorization: Bearer <ADMIN_API_KEY>`
   - Header: `Idempotency-Key: hris-sync-2026-12` (safe against retries!)
   - Body: aggregated `annualMetrics` (`dataStatus: "ACTUAL"`) and/or `hcMovements`.
   - Any accidental employee PII field (`employeeName`, `nik`, `salary`, `email`) is automatically rejected with HTTP `400 PII_FIELDS_PROHIBITED`.

### Path B — Direct PostgreSQL ETL / Database Views
If Corporate IT syncs directly into PostgreSQL from HRIS/ERP staging tables:
1. Upsert canonical Business Units into `business_units`.
2. Upsert annual aggregates into `swp_annual_metrics` (`data_status = 'ACTUAL'`, `is_target_simulation = false`).
3. Load aggregated IN–OUT counts into `hc_movements` (activates Slide 4 Waterfall with auto-reconciliation automatically).

---

## 4. Reliability, SLOs & Horizontal Scaling Path

| Metric | Pilot Target | Scaling Path (10× Load) |
|---|---|---|
| Deterministic SWP Read APIs (`/api/swp/overview`, `/api/swp/outlook`) | p95 < 100 ms (cache hit < 5 ms) | Swap `MemoryTtlCache` to shared Redis + PostgreSQL read replica |
| Rate Limiting (`/api/chat`, `/api/swp/sync`, `/api/swp/economy`) | 30 / 20 / 6 req/min per IP | Swap in-memory sliding window to Redis Lua/sorted-set limiter |
| Database Connection Pool (`pg`) | `max=15`, `statement_timeout=15s`, `connectionTimeoutMillis=3s` | Add PgBouncer in transaction pooling mode in front of PostgreSQL |
| Observability | Structured JSON logs + `X-Correlation-ID` + `audit_logs` + `/api/health` ping | Forward stdout JSON logs to Datadog / ELK / OpenTelemetry Collector |
