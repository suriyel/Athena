# Feature Development Report: Default Source Config Seeding (Feature #39)

**Generated**: 2026-04-12
**Feature**: #39 — Default Source Config Seeding (FR-012)
**Category**: core
**Priority**: high
**Wave**: 2
**Commit SHA**: 023fd7d

---

## A. Basic Info

| Field | Value |
|-------|-------|
| Feature ID | 39 |
| Title | Default Source Config Seeding (FR-012) |
| Category | core |
| Priority | high |
| Wave | 2 |
| SRS Trace | FR-012 |
| Dependencies | #2 (DB Schema), #3 (Config Module), #4 (Logger Module) — all passing |
| UI | false |
| Completion Date | 2026-04-12 |
| Git SHA | 023fd7d |

---

## B. Requirements Consistency Briefing

### FR-012: Default Source Configuration Seeding

**EARS Statement**: When the system administrator runs the database seed command (`npm run db:seed`), the system shall insert default configurations for all 11 built-in adapters into the `source_configs` table, setting `enabled=true` for adapters whose required environment variables are present and `enabled=false` with a warning log for those whose required environment variables are missing.

| AC | Description | Implementing Methods | Verifying Tests | Verdict |
|----|-------------|---------------------|-----------------|---------|
| AC-1 | Empty table → 11 records inserted | `run()`, `getAdapterDefaults()` | Test A (11 rows), Test K (11 defaults) | Covered |
| AC-2 | Partial env vars → mixed enabled with warning | `resolveEnabled()`, `run()` (warn log) | Tests C, D, H (env check + warning) | Covered |
| AC-3 | Re-run → idempotent (no duplicates) | `upsertConfig()` (onConflictDoUpdate) | Tests F, G (upsert + double-run) | Covered |
| AC-4 | All env vars present → all enabled | `resolveEnabled()` | Tests B, N (all true) | Covered |
| AC-5 | Seeded configs → pipeline fetch succeeds | Integration with PipelineService | Feature-ST TC-006 (pipeline run) | Covered |

**Overall consistency score**: 5/5 ACs fully covered

---

## C. Quality Gates

| Metric | Value | Threshold | Status |
|--------|-------|-----------|--------|
| Line Coverage | 100% | ≥90% | PASS |
| Branch Coverage | 94.44% | ≥80% | PASS |
| Mutation Score | 92.31% | ≥80% | PASS |
| Real Test Count | 4 | ≥1 per dep type | PASS |

---

## D. Real Test Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Tests | 4 |
| Passed | 4 |
| Failed | 0 |
| Mock Tests | 19 |

**Per-case breakdown**:

| Case ID | Category | Test Type | Result | Key Assertion |
|---------|----------|-----------|--------|---------------|
| [O] | INTG/db | Real | PASS | Upserted row queryable with correct column values |
| [F] | INTG/db-upsert | Real | PASS | Conflict updates row, no duplicate |
| [G] | INTG/db-upsert | Real | PASS | Second run produces 11 rows unchanged |
| CLI | INTG/cli | Real | PASS | seed-cli.ts exits with code 0 |

---

## E. Risk Assessment with Mitigations

| # | Risk | Severity | Mitigation | Status |
|---|------|----------|------------|--------|
| 1 | 2 surviving equivalent mutants: early return in `resolveEnabled` line 36 | Minor | Functionally identical to falling through empty loop — no behavioral difference | Accepted |
| 2 | 2 surviving mutants on missing-vars filter line 79 | Minor | Filter is redundant when `resolveEnabled` already determined disabled — defensive code | Accepted |
| 3 | Unreachable branch `process.env[v] === ''` in run() filter line 79 | Minor | Already caught by `!process.env[v]` via falsy coercion — additional test covers both paths | Accepted |

---

## F. Inline Compliance Check

| Check | Status | Details |
|-------|--------|---------|
| P2 (Interface Contract) | PASS | 4/4 methods verified with matching signatures |
| T2 (Test Inventory) | PASS | 18/19 tests found (Q: destructive test covered by M) |
| D3 (Dependency Versions) | PASS | drizzle-orm ^0.44, pino ^9.7, dotenv ^16.5, tsx ^4.19 |
| U1 (UCD Spot Check) | N/A | ui: false feature |

---

## G. Feature-ST Summary

| Metric | Value |
|--------|-------|
| Total Test Cases | 9 |
| Pass Rate | 9/9 (100%) |
| FUNC Cases | 6 (all PASS) |
| BNDRY Cases | 3 (all PASS) |
| Visual Assessment | N/A (ui: false) |

---

## H. Files Changed

- `src/db/seed.ts` — Refactored to SeedRunner class with env validation
- `src/db/seed-cli.ts` — NEW: CLI entry point extracted from seed.ts
- `src/db/seed.test.ts` — NEW: 23 tests (unit + integration)
- `docs/features/2026-04-12-default-source-config-seeding.md` — NEW: Feature design document
- `docs/test-cases/feature-39-default-source-config-seeding.md` — NEW: ST test cases
- `package.json` — Updated db:seed script to use seed-cli.ts
- `vitest.config.ts` — Coverage config update
- `stryker.config.json` — Mutation config update

---

## I. Dependencies

| Dependency Feature | Title | Status |
|-------------------|-------|--------|
| #2 | DB Schema + Drizzle Migration | passing |
| #3 | Config Module | passing |
| #4 | Logger Module | passing |
