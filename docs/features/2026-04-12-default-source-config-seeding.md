# Feature Detailed Design: Default Source Config Seeding (Feature #39)

**Date**: 2026-04-12
**Feature**: #39 — Default Source Config Seeding (FR-012)
**Priority**: high
**Dependencies**: #2 (DB Schema + Drizzle Migration), #3 (Project Skeleton), #4 (Config Module)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.6
**SRS Reference**: FR-012

## Context

A database seed script (`src/db/seed.ts`) that inserts default enabled configurations for all 11 built-in adapters into the `source_configs` table. Adapters requiring API keys (`github-api` requires `GITHUB_TOKEN`, `ai-browser` requires `MINIMAX_API_KEY`) are disabled with a warning log if the key is missing. The seed is idempotent via UPSERT and invoked via `npm run db:seed`.

## Design Alignment

Copied verbatim from design document §4.6:

### 4.6.1 Overview

A database seed script that inserts default enabled configurations for all 11 built-in adapters into the `source_configs` table. Adapters that require API keys check for corresponding environment variables; if missing, the adapter is registered with `enabled=false` and a warning is logged.

### 4.6.2 Class Diagram

```mermaid
classDiagram
    class SeedRunner {
        -db: DrizzleInstance
        -logger: Logger
        +run(): Promise~void~
        -getAdapterDefaults(): AdapterDefault[]
        -resolveEnabled(adapter: AdapterDefault): boolean
        -upsertConfig(adapter: AdapterDefault, enabled: boolean): Promise~void~
    }

    class AdapterDefault {
        +name: string
        +type: SourceType
        +config: Record~string, unknown~
        +requiredEnvVars: string[]
    }

    SeedRunner --> AdapterDefault : iterates
```

### 4.6.3 Sequence Diagram — Seed Execution

```mermaid
sequenceDiagram
    participant CLI as npm run db:seed
    participant SR as SeedRunner
    participant ENV as Environment
    participant DB as PostgreSQL

    CLI->>SR: run()
    SR->>SR: getAdapterDefaults() → 11 adapters
    loop For each adapter
        SR->>ENV: check requiredEnvVars
        alt All required env vars present
            SR->>DB: UPSERT source_config (enabled=true)
        else Missing env var
            SR->>SR: log warning: "adapter X disabled, missing Y"
            SR->>DB: UPSERT source_config (enabled=false)
        end
    end
    SR->>SR: log summary: "Seeded N adapters (M enabled, K disabled)"
    SR-->>CLI: done
```

### 4.6.4 Adapter Default Configuration Table

| name | type | requiredEnvVars | config |
|------|------|----------------|--------|
| github | github | [] | `{}` |
| github-api | github | ["GITHUB_TOKEN"] | `{}` |
| hackernews | hackernews | [] | `{}` |
| techcrunch | techcrunch | [] | `{}` |
| theverge | theverge | [] | `{}` |
| ars | ars | [] | `{}` |
| aiera | aiera | [] | `{}` |
| almosthuman | almosthuman | [] | `{}` |
| qbitai | qbitai | [] | `{}` |
| openai | openai | [] | `{}` |
| ai-browser | ai-browser | ["MINIMAX_API_KEY"] | `{}` |

### 4.6.5 Design Notes

- **Idempotent**: Uses UPSERT (INSERT ... ON CONFLICT DO UPDATE) to allow re-running without duplicates
- **Config validation**: Checks `process.env` for each adapter's `requiredEnvVars` before setting `enabled`
- **Logging**: Uses pino to log which adapters are enabled/disabled and why
- **npm script**: Registered as `db:seed` in package.json scripts
- **Docker integration**: docker-compose can call `npm run db:seed` as part of startup sequence

### 4.6.6 Integration Surface

| Provides | Requires | Contract ID |
|----------|----------|-------------|
| 11 `source_configs` rows | DATABASE_URL env var | §6.2 ADAPTER-001 |
| Config validation warnings | pino logger | N/A |

- **Key classes**: `SeedRunner` (seed orchestrator), `AdapterDefault` (data class for adapter defaults)
- **Interaction flow**: CLI invokes `SeedRunner.run()` → iterates over `getAdapterDefaults()` → checks env vars via `resolveEnabled()` → upserts each adapter via `upsertConfig()` → logs summary
- **Third-party deps**: drizzle-orm ^0.44 (UPSERT via `onConflictDoUpdate`), pino ^9.7 (structured logging), dotenv ^16.5 (env loading), tsx ^4.19 (TypeScript execution for npm script)
- **Deviations**: none — implementation aligns with design §4.6

## SRS Requirement

### FR-012: Default Source Configuration Seeding

**Priority**: Should
**EARS**: When the system administrator runs the database seed command (`npm run db:seed`), the system shall insert default configurations for all 11 built-in adapters into the `source_configs` table, setting `enabled=true` for adapters whose required environment variables are present and `enabled=false` with a warning log for those whose required environment variables are missing.

**Acceptance Criteria**:
- **AC-1**: Given an empty `source_configs` table, when `npm run db:seed` is executed, then 11 records are inserted (github, github-api, hackernews, techcrunch, theverge, ars, aiera, almosthuman, qbitai, openai, ai-browser)
- **AC-2**: Given GITHUB_TOKEN is set and MINIMAX_API_KEY is not set, when `npm run db:seed` is executed, then github-api has `enabled=true` and ai-browser has `enabled=false` with a warning log
- **AC-3**: Given existing `source_configs` records, when `npm run db:seed` is re-executed, then the script is idempotent (upsert behavior, no duplicates)
- **AC-4**: Given all required environment variables are present, when `npm run db:seed` is executed, then all 11 adapters have `enabled=true`
- **AC-5**: Given seeded source_configs with at least one enabled adapter, when the Athena backend is running and a pipeline run is triggered, then at least one source fetch succeeds (`sourcesSuccess >= 1`)

## Component Data-Flow Diagram

```mermaid
flowchart TD
    CLI["npm run db:seed<br/>(tsx src/db/seed.ts)"]
    SR["SeedRunner"]
    AD["getAdapterDefaults()<br/>→ AdapterDefault[]"]
    RE["resolveEnabled(adapter)<br/>→ boolean"]
    ENV[("process.env<br/>(GITHUB_TOKEN,<br/>MINIMAX_API_KEY)")]
    UPS["upsertConfig(adapter, enabled)<br/>→ void"]
    DB[("PostgreSQL<br/>source_configs table")]
    LOG["pino Logger"]

    CLI -->|"triggers"| SR
    SR -->|"calls"| AD
    AD -->|"returns 11 AdapterDefault"| SR
    SR -->|"per adapter"| RE
    RE -->|"reads"| ENV
    RE -->|"returns enabled: boolean"| SR
    SR -->|"logs warning if disabled"| LOG
    SR -->|"calls"| UPS
    UPS -->|"INSERT ... ON CONFLICT<br/>DO UPDATE"| DB
    SR -->|"logs summary"| LOG

    style ENV stroke-dasharray: 5 5
    style DB stroke-dasharray: 5 5
```

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `SeedRunner.run` | `run(): Promise<void>` | DATABASE_URL is set in environment; `source_configs` table exists in the database | Exactly 11 source_config rows exist (upserted); summary log emitted with count of enabled and disabled adapters | `Error` if database connection fails or UPSERT query fails |
| `SeedRunner.getAdapterDefaults` | `getAdapterDefaults(): AdapterDefault[]` | None | Returns array of exactly 11 `AdapterDefault` objects matching the §4.6.4 configuration table | never raises |
| `SeedRunner.resolveEnabled` | `resolveEnabled(adapter: AdapterDefault): boolean` | `adapter` is a valid `AdapterDefault` with `requiredEnvVars` array | Returns `true` if every env var in `adapter.requiredEnvVars` is present and non-empty in `process.env`; returns `false` otherwise | never raises |
| `SeedRunner.upsertConfig` | `upsertConfig(adapter: AdapterDefault, enabled: boolean): Promise<void>` | Database connection is active | A row in `source_configs` exists with `name=adapter.name`, `type=adapter.type`, `config=adapter.config`, `enabled=enabled`; if a row with same `name` already existed, it is updated (idempotent) | `Error` if database query fails |

**Design rationale**:
- `getAdapterDefaults()` returns a static array (pure function, no I/O) so it can be unit-tested without mocks — the 11 adapters are compile-time constants per §4.6.4
- `resolveEnabled()` is extracted as a separate method to enable deterministic unit testing of env-var logic by setting `process.env` in test setup
- `upsertConfig()` uses Drizzle's `onConflictDoUpdate` targeting the `name` unique constraint for idempotency — this avoids the delete-then-insert race condition present in the legacy implementation
- **Cross-feature contract alignment**: This feature is a Provider for §6.2 ADAPTER-001. The `upsertConfig` method writes `source_configs` rows that consuming features (adapters, pipeline service) read. The row schema (name, type, enabled, config) matches the `sourceConfigs` table schema defined in `src/db/schema.ts`. No deviation from §6.2.

## Visual Rendering Contract (ui: true only)

> N/A — backend-only feature, no UI (`"ui": false`)

## Internal Sequence Diagram

```mermaid
sequenceDiagram
    participant main as main()
    participant SR as SeedRunner
    participant AD as getAdapterDefaults()
    participant RE as resolveEnabled()
    participant UPS as upsertConfig()
    participant LOG as pino Logger
    participant DB as PostgreSQL

    main->>SR: new SeedRunner(db, logger)
    main->>SR: run()
    SR->>AD: getAdapterDefaults()
    AD-->>SR: AdapterDefault[11]

    loop For each of 11 adapters
        SR->>RE: resolveEnabled(adapter)
        alt All requiredEnvVars present
            RE-->>SR: true
        else Missing env var
            RE-->>SR: false
            SR->>LOG: warn("adapter {name} disabled, missing {var}")
        end
        SR->>UPS: upsertConfig(adapter, enabled)
        UPS->>DB: INSERT ... ON CONFLICT (name) DO UPDATE
        DB-->>UPS: void
    end

    SR->>LOG: info("Seeded 11 adapters (M enabled, K disabled)")
    SR-->>main: void

    Note over main,DB: Error path
    alt Database connection/query fails
        UPS-->>SR: throws Error
        SR->>LOG: error("Seed failed: {message}")
        SR-->>main: throws Error
    end
```

## Algorithm / Core Logic

### SeedRunner.run()

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: run] --> B[defaults = getAdapterDefaults]
    B --> C[enabledCount = 0, disabledCount = 0]
    C --> D{i = 0..10}
    D -->|next adapter| E[enabled = resolveEnabled defaults i]
    E --> F{enabled?}
    F -->|false| G[logger.warn adapter name + missing env vars]
    G --> H[disabledCount++]
    F -->|true| I[enabledCount++]
    H --> J[upsertConfig defaults i, enabled]
    I --> J
    J --> K{upsert succeeded?}
    K -->|error| L[logger.error + re-throw]
    K -->|success| D
    D -->|all done| M[logger.info summary: 11 adapters, M enabled, K disabled]
    M --> N[Return void]
    L --> O[Throw Error]
```

#### Pseudocode

```
FUNCTION run(): Promise<void>
  // Step 1: Get all adapter defaults
  defaults = getAdapterDefaults()  // 11 items, static data

  // Step 2: Iterate and upsert each adapter
  enabledCount = 0
  disabledCount = 0
  FOR each adapter IN defaults
    enabled = resolveEnabled(adapter)
    IF enabled THEN
      enabledCount = enabledCount + 1
    ELSE
      disabledCount = disabledCount + 1
      missingVars = adapter.requiredEnvVars.filter(v => !process.env[v])
      logger.warn({ adapter: adapter.name, missing: missingVars },
                   "adapter disabled, missing environment variables")
    END
    upsertConfig(adapter, enabled)
  END

  // Step 3: Log summary
  logger.info({ total: defaults.length, enabled: enabledCount, disabled: disabledCount },
              "Seeded source configurations")
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `defaults` array | 11 items | 11 items | N/A (constant) | Exactly 11 = all adapters covered |
| `adapter.requiredEnvVars` | [] (empty) | ["GITHUB_TOKEN"] or ["MINIMAX_API_KEY"] | Empty array = always enabled | Single-item array: one var must be present |
| `process.env[VARIABLE]` | undefined (missing) | non-empty string | "" (empty string) treated as missing | Empty string = disabled (truthy check) |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Database connection fails | `getDb()` throws `Error("DATABASE_URL is not configured")` | Error propagated to `main()`, logged via `console.error` | Caller must ensure DATABASE_URL is set before running seed |
| UPSERT query fails | PostgreSQL query error from drizzle | `Error` thrown from `upsertConfig`, logged by `main()` | Fix data/connection issue and re-run (idempotent, safe to retry) |
| Adapter has empty name | Static data — cannot happen at runtime | N/A — prevented by compile-time constants | N/A |

### SeedRunner.resolveEnabled()

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: resolveEnabled adapter] --> B{adapter.requiredEnvVars empty?}
    B -->|yes| C[Return true]
    B -->|no| D{Every var in requiredEnvVars present and non-empty in process.env?}
    D -->|yes| E[Return true]
    D -->|no| F[Return false]
```

#### Pseudocode

```
FUNCTION resolveEnabled(adapter: AdapterDefault): boolean
  // Step 1: If no env vars required, always enabled
  IF adapter.requiredEnvVars.length === 0 THEN
    RETURN true
  END

  // Step 2: Check each required env var is present and non-empty
  FOR each varName IN adapter.requiredEnvVars
    value = process.env[varName]
    IF value === undefined OR value === "" THEN
      RETURN false
    END
  END

  RETURN true
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `requiredEnvVars` | [] | 2 items (current max) | [] = always true | Single var: exact check of one env |
| `process.env[varName]` | undefined | non-empty string | "" = treated as missing | Empty string disables adapter |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| N/A | Pure function, no I/O | Returns boolean | N/A |

### SeedRunner.getAdapterDefaults()

#### Pseudocode

```
FUNCTION getAdapterDefaults(): AdapterDefault[]
  RETURN [
    { name: "github",       type: "github",      config: {},  requiredEnvVars: [] },
    { name: "github-api",   type: "github",      config: {},  requiredEnvVars: ["GITHUB_TOKEN"] },
    { name: "hackernews",   type: "hackernews",   config: {},  requiredEnvVars: [] },
    { name: "techcrunch",   type: "techcrunch",   config: {},  requiredEnvVars: [] },
    { name: "theverge",     type: "theverge",     config: {},  requiredEnvVars: [] },
    { name: "ars",          type: "ars",          config: {},  requiredEnvVars: [] },
    { name: "aiera",        type: "aiera",        config: {},  requiredEnvVars: [] },
    { name: "almosthuman",  type: "almosthuman",  config: {},  requiredEnvVars: [] },
    { name: "qbitai",       type: "qbitai",       config: {},  requiredEnvVars: [] },
    { name: "openai",       type: "openai",       config: {},  requiredEnvVars: [] },
    { name: "ai-browser",   type: "ai-browser",   config: {},  requiredEnvVars: ["MINIMAX_API_KEY"] },
  ]
END
```

> Static data method — no algorithm complexity beyond returning a constant array. No separate flow diagram needed.

### SeedRunner.upsertConfig()

#### Pseudocode

```
FUNCTION upsertConfig(adapter: AdapterDefault, enabled: boolean): Promise<void>
  // Step 1: Use Drizzle's insert + onConflictDoUpdate for idempotent UPSERT
  db.insert(sourceConfigs)
    .values({
      name: adapter.name,
      type: adapter.type,
      config: adapter.config,
      enabled: enabled,
    })
    .onConflictDoUpdate({
      target: sourceConfigs.name,  // unique constraint
      set: {
        type: adapter.type,
        config: adapter.config,
        enabled: enabled,
      }
    })
END
```

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| DB query fails | Drizzle throws error | Error propagated to `run()` caller | Safe to retry — UPSERT is idempotent |
| Table does not exist | PostgreSQL error "relation source_configs does not exist" | Error propagated | Run `db:push` or `db:migrate` first |

## State Diagram

> N/A — stateless feature. The seed script has no persistent state between invocations. Each `run()` call operates on the current state of `process.env` and the database, producing the same result regardless of previous runs (idempotent).

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A | FUNC/happy | FR-012 AC-1 | Empty DB; all env vars set | 11 rows inserted with names matching §4.6.4 table | Wrong adapter count or missing adapter name |
| B | FUNC/happy | FR-012 AC-4 | Empty DB; GITHUB_TOKEN + MINIMAX_API_KEY both set | All 11 adapters have `enabled=true` | `resolveEnabled` returns false when env var IS present |
| C | FUNC/env-missing | FR-012 AC-2 | GITHUB_TOKEN set; MINIMAX_API_KEY deleted from env | `github-api` has `enabled=true`; `ai-browser` has `enabled=false` | `resolveEnabled` ignores env var check; always returns true |
| D | FUNC/env-missing | FR-012 AC-2 | GITHUB_TOKEN deleted; MINIMAX_API_KEY deleted | `github-api` has `enabled=false`; warning log contains "GITHUB_TOKEN" | Missing env var not detected or warning not logged |
| E | BNDRY/edge | §5 resolveEnabled boundary | GITHUB_TOKEN set to `""` (empty string) | `github-api` has `enabled=false` (empty string treated as missing) | Empty string env var passes the check |
| F | INTG/db-upsert | FR-012 AC-3 | Pre-insert a row for "github" with `enabled=false`; run seed with all env vars set | Row updated to `enabled=true`; total rows still 11 (no duplicate) | Uses INSERT without ON CONFLICT; creates duplicate rows |
| G | INTG/db-upsert | FR-012 AC-3 | Run seed twice against same DB | Second run produces 11 rows (unchanged), no errors | Delete-then-insert race condition or non-idempotent implementation |
| H | FUNC/logging | FR-012 AC-2 | MINIMAX_API_KEY missing | `logger.warn` called with object containing `{ adapter: "ai-browser", missing: ["MINIMAX_API_KEY"] }` | Warning not logged or wrong format |
| I | FUNC/logging | §4.6.3 summary log | All env vars present | `logger.info` called with `{ total: 11, enabled: 11, disabled: 0 }` | Summary not logged or wrong counts |
| J | FUNC/logging | §4.6.3 summary log | No env vars for github-api or ai-browser | `logger.info` called with `{ total: 11, enabled: 9, disabled: 2 }` | Summary counts wrong |
| K | FUNC/happy | §3 getAdapterDefaults | Call `getAdapterDefaults()` | Returns array of length 11; each item has `name`, `type`, `config`, `requiredEnvVars` fields | Missing field or wrong adapter count |
| L | BNDRY/edge | §5 boundary table | `requiredEnvVars` is `[]` for hackernews | `resolveEnabled` returns `true` regardless of env | Empty array causes false return |
| M | FUNC/error | §3 Raises | DATABASE_URL not set; call `run()` | Throws `Error("DATABASE_URL is not configured")` | Missing connection string not detected |
| N | BNDRY/edge | §5 boundary table | All env vars present and non-empty | `resolveEnabled` returns `true` for all 11 adapters including those with empty requiredEnvVars | Edge case: adapters with no required vars incorrectly disabled |
| O | INTG/db | §3 upsertConfig + schema | Real PostgreSQL; insert one adapter config | Row is queryable from `source_configs` with correct column values (name, type, config, enabled) | Wrong table name or column mapping |
| P | BNDRY/edge | §5 resolveEnabled | Env var set to whitespace-only `" "` | `resolveEnabled` returns `true` (whitespace is non-empty string) | Whitespace incorrectly treated as missing |
| Q | FUNC/error | §3 upsertConfig Raises | Database table does not exist | `run()` throws error containing "source_configs" | Table existence not validated |
| R | BNDRY/edge | §5 getAdapterDefaults | Verify adapter name uniqueness | All 11 names are unique; no duplicates in array | Duplicate name causes UPSERT to overwrite wrong adapter |
| S | FUNC/error | §3 resolveEnabled | `requiredEnvVars` contains nonexistent env var name | Returns `false` (var is undefined in process.env) | Missing env var not correctly detected |

**Negative test ratio**: BNDRY/* (E, L, N, P, R) = 5 + FUNC/error (M, Q, S) = 3; total negative = 8/19 = 42%. PASS.

## Tasks

### Task 1: Write failing tests
**Files**: `src/db/seed.test.ts`
**Steps**:
1. Create test file with imports from `vitest`, `./seed.js`, `./schema.js`, `./connection.js`
2. Write test code for each row in Test Inventory:
   - Test K: `getAdapterDefaults()` returns array of 11 with correct fields
   - Test R: Verify all 11 names are unique within the array
   - Test L: `resolveEnabled` returns true for adapter with empty `requiredEnvVars`
   - Test N: `resolveEnabled` returns true when all required env vars present
   - Test C: `resolveEnabled` returns true for github-api when GITHUB_TOKEN set, false for ai-browser when MINIMAX_API_KEY missing
   - Test D: `resolveEnabled` returns false for github-api when GITHUB_TOKEN missing
   - Test E: `resolveEnabled` returns false when env var is empty string `""`
   - Test P: `resolveEnabled` returns true when env var is whitespace `" "`
   - Test S: `resolveEnabled` returns false for nonexistent env var name
   - Test A: `run()` inserts 11 rows with all env vars set (mocked DB)
   - Test B: All 11 adapters have `enabled=true` when all env vars present
   - Test I: Summary log with `{ total: 11, enabled: 11, disabled: 0 }`
   - Test J: Summary log with correct disabled count
   - Test H: Warning log emitted for disabled adapter
   - Test M: Throws when DATABASE_URL not set
   - Tests F, G, O: Integration tests with real PostgreSQL (conditional on DATABASE_URL)
3. Run: `npm test -- --run src/db/seed.test.ts`
4. **Expected**: All tests FAIL for the right reason (module cannot export `SeedRunner` yet)

### Task 2: Implement minimal code
**Files**: `src/db/seed.ts`
**Steps**:
1. Refactor `seed.ts` to export `SeedRunner` class with methods matching §3 Interface Contract
2. Implement `getAdapterDefaults()` returning static 11-item array per §4.6.4
3. Implement `resolveEnabled()` with env var presence check per §5 Algorithm
4. Implement `upsertConfig()` using Drizzle `onConflictDoUpdate` per §5 Algorithm
5. Implement `run()` orchestration method per §5 Algorithm
6. Keep `main()` as CLI entry point that creates `SeedRunner` and calls `run()`
7. Run: `npm test -- --run src/db/seed.test.ts`
8. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npm run test:cov -- --run src/db/seed.test.ts`
2. Check thresholds: line >= 90%, branch >= 80%. If below: return to Task 1.
3. Record coverage output as evidence.

### Task 4: Refactor
1. Ensure `AdapterDefault` type is exported for reuse by consuming features
2. Verify pino logger integration uses structured logging (JSON fields, not string interpolation)
3. Run full test suite: `npm test`
4. **Expected**: All tests PASS

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate=src/db/seed.ts`
2. Check threshold: mutation score >= 80%. If below: improve assertions in `seed.test.ts`.
3. Record mutation output as evidence.

## Verification Checklist
- [x] All SRS acceptance criteria (from srs_trace) traced to Interface Contract postconditions
  - AC-1 → `run()` postcondition "Exactly 11 source_config rows exist"
  - AC-2 → `resolveEnabled()` returns false when env var missing + `run()` calls `logger.warn`
  - AC-3 → `upsertConfig()` postcondition "if a row with same name already existed, it is updated"
  - AC-4 → `resolveEnabled()` returns true when all env vars present + `run()` postcondition
  - AC-5 → Integration surface; not directly testable in seed feature (pipeline feature responsibility)
- [x] All SRS acceptance criteria (from srs_trace) traced to Test Inventory rows
  - AC-1 → Test A
  - AC-2 → Tests C, D, E, H
  - AC-3 → Tests F, G
  - AC-4 → Test B, N
  - AC-5 → Requires pipeline feature (out of scope for unit/integration tests in this feature)
- [x] Algorithm pseudocode covers all non-trivial methods (run, resolveEnabled, upsertConfig, getAdapterDefaults)
- [x] Boundary table covers all algorithm parameters (requiredEnvVars length, env var values)
- [x] Error handling table covers all Raises entries (DB connection fail, query fail, table not exist)
- [x] Test Inventory negative ratio >= 40% (42%: 8/19)
- [x] Visual Rendering Contract: N/A — ui:false feature
- [x] Each Visual Rendering Contract element has >=1 UI/render Test Inventory row: N/A — ui:false
- [x] Every skipped section has explicit "N/A — [reason]"
- [x] All functions/methods named in §4.N have at least one Test Inventory row
  - `run()` → Tests A, B, I, J, M, F, G
  - `getAdapterDefaults()` → Tests K, R
  - `resolveEnabled()` → Tests C, D, E, L, N, P, S
  - `upsertConfig()` → Tests F, G, O

## Clarification Addendum

> No clarifications required — all specifications were unambiguous.

| # | Category | Original Ambiguity | Resolution | Authority |
|---|----------|--------------------|------------|-----------|
| — | — | — | — | — |
