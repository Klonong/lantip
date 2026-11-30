# LANTIP System Prompt Changelog

## v2.0 — Phase 3 (P2 Cited Industry Outlook + Prompt Engineering Hardening)
- Added formal behavioral specification in `prompts/prompt_spec.md` (exact output contracts, refusal matrix, known limitations).
- Integrated `getIndustryOutlook` tool protocol covering Slide 5's 8 mapped industries (`Coal Mining`, `Nickel`, `Banking`, `Insurance`, `Petrochemical`, `Renewable Energy`, `Trading`, `Education`) for horizon `2027–2029`.
- Added `generatePortfolioVisual` tool routing for Phase 4 multi-BU Small Multiples grids and Headcount vs Revenue/HC portfolio scatter plots.
- Added strict Rule 6 (P2 Citation & Uncertainty Discipline): requires Publisher, Publication Date, Markdown URL, Outlook Horizon, and explicit uncertainty notes; forbids fabricating URLs or forecasts; handles `SCENARIO_ONLY_NO_VERIFIED_SOURCE` with Base/Upside/Downside qualitative scenarios.
- Added Macro-to-Workforce boundary: prohibits quantifying hiring counts, headcount reductions, or numeric productivity targets from macro trends alone.
- Tightened measurable word budgets (≤ 160 words for P0/P1, ≤ 240 words for P2 Outlook, ≤ 90 words for refusals) and strengthened prompt-injection resistance.
- Expanded few-shot examples from 4 → 6 (added Slide 5 Coal Mining 2027–2029 cited outlook + adversarial macro-to-layoff prompt-injection refusal).

## v1.0 — Initial Pilot Release (P0 + P1)
- Defined LANTIP persona ("The Workforce Strategist") aligned with `LANTIP_Live chat box Strategic Worforce Planning.pptx` (Slides 1–6).
- Enforced tool-first deterministic calculation protocol (`getSwpMetrics`, `generateSwpChart`, `compareBusinessUnits`, `getHcWaterfall`, `getPortfolioOverview`) to guarantee 0% math hallucination.
- Codified all 4 SWP Metric Guide rules, conditional HC Waterfall guard (`MOVEMENT_DATA_UNAVAILABLE`), aggregated BU-only PII refusal, human-in-the-loop governance (SWP Sr Expert / OE Division Head), and prompt injection resistance.
- Added 4 production few-shot examples covering happy path KPI, missing movement waterfall guard, cross-industry MPP warning, and PII refusal.
