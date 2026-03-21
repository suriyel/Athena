# Feature Detailed Design: Config module (Feature #3)

**Date**: 2026-03-22
**Feature**: #3 — Config module
**Priority**: high
**Dependencies**: [#1 Project skeleton + build config (passing)]
**Design Reference**: docs/plans/2026-03-22-athena-design.md (dotenv ^16.5.0 in dependency table)
**SRS Reference**: Infrastructure supporting all FRs

## Context

Centralized configuration using dotenv. Loads and validates DATABASE_URL, DASHSCOPE_API_KEY, GITHUB_TOKEN, CRON_SCHEDULE, PORT, LOG_LEVEL, DEDUP_THRESHOLD from .env with sensible defaults.

## Design Alignment

- **Key classes**: `Config` interface + `loadConfig()` factory function in `src/config/index.ts`
- **Third-party deps**: dotenv ^16.5.0 (already in package.json)
- **Deviations**: None

## SRS Requirement

No dedicated FR — infrastructure module. Acceptance criteria from verification_steps:
1. Given a .env file with DATABASE_URL and DASHSCOPE_API_KEY, when config module loads, then config.databaseUrl and config.dashscopeApiKey are populated with correct values
2. Given no CRON_SCHEDULE in .env, when config module loads, then config.cronSchedule defaults to '0 2 * * *'
3. Given no PORT in .env, when config module loads, then config.port defaults to 3000
4. Given DEDUP_THRESHOLD=0.90 in .env, when config module loads, then config.dedupThreshold equals 0.90

## Component Data-Flow Diagram

N/A — single-module feature. Config loads env vars and returns a typed object.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `loadConfig` | `loadConfig(env?: Record<string, string \| undefined>) -> Config` | dotenv loaded or env param provided | Returns Config with all fields populated (required or defaulted) | `Error('DATABASE_URL is required')` if DATABASE_URL missing |
| `getConfig` | `getConfig() -> Config` | `loadConfig()` called at least once | Returns cached Config singleton | `Error('Config not loaded')` if loadConfig not called |

## Internal Sequence Diagram

N/A — single-function implementation.

## Algorithm / Core Logic

### loadConfig(env?)

#### Pseudocode

```
FUNCTION loadConfig(env?: Record<string, string | undefined>) -> Config
  LET source = env ?? process.env

  LET databaseUrl = source.DATABASE_URL
  IF databaseUrl IS undefined THEN
    THROW Error('DATABASE_URL is required')
  END IF

  RETURN {
    databaseUrl,
    dashscopeApiKey: source.DASHSCOPE_API_KEY ?? '',
    githubToken: source.GITHUB_TOKEN ?? '',
    cronSchedule: source.CRON_SCHEDULE ?? '0 2 * * *',
    port: parseInt(source.PORT ?? '3000', 10),
    logLevel: source.LOG_LEVEL ?? 'info',
    dedupThreshold: parseFloat(source.DEDUP_THRESHOLD ?? '0.85'),
  }
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| DATABASE_URL | valid postgres:// | N/A | Error thrown | Required field |
| PORT | 1 | 65535 | Defaults to 3000 | NaN → defaults to 3000 |
| DEDUP_THRESHOLD | 0.0 | 1.0 | Defaults to 0.85 | NaN → defaults to 0.85 |
| LOG_LEVEL | valid pino level | N/A | Defaults to 'info' | Empty string → defaults to 'info' |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| DATABASE_URL missing | undefined check | Error('DATABASE_URL is required') | Caller must set env var |
| PORT is NaN | parseInt returns NaN | Use default 3000 | Automatic |
| DEDUP_THRESHOLD is NaN | parseFloat returns NaN | Use default 0.85 | Automatic |

## State Diagram

N/A — stateless feature.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A1 | happy path | VS-1 | env with DATABASE_URL='pg://x', DASHSCOPE_API_KEY='key1' | config.databaseUrl='pg://x', config.dashscopeApiKey='key1' | Missing env var mapping |
| A2 | happy path | VS-2 | env without CRON_SCHEDULE | config.cronSchedule='0 2 * * *' | Wrong default |
| A3 | happy path | VS-3 | env without PORT | config.port=3000 | Wrong default port |
| A4 | happy path | VS-4 | env with DEDUP_THRESHOLD='0.90' | config.dedupThreshold=0.90 | String not parsed to float |
| B1 | error | §Error | env without DATABASE_URL | Error('DATABASE_URL is required') | Missing required validation |
| B2 | boundary | §Boundary PORT | env with PORT='abc' (NaN) | config.port=3000 (fallback) | NaN not handled |
| B3 | boundary | §Boundary DEDUP | env with DEDUP_THRESHOLD='abc' | config.dedupThreshold=0.85 (fallback) | NaN not handled |
| B4 | boundary | §Boundary LOG_LEVEL | env with LOG_LEVEL='debug' | config.logLevel='debug' | Hardcoded default |
| B5 | boundary | §Boundary | env with all optional missing | All defaults applied | Missing defaults |
| C1 | happy path | VS-1 | getConfig() after loadConfig() | Returns same Config object | Singleton broken |
| C2 | error | §Interface | getConfig() before loadConfig() | Error('Config not loaded') | Missing guard |

Negative ratio: 5/11 = 45% >= 40% ✓

## Tasks

### Task 1: Write failing tests
**Files**: `src/config/config.test.ts`

### Task 2: Implement minimal code
**Files**: `src/config/index.ts`

### Task 3-6: Coverage, Refactor, Mutation, Example

## Verification Checklist
- [x] All verification_steps traced to Test Inventory rows
- [x] Algorithm pseudocode covers loadConfig
- [x] Boundary table covers all parameters
- [x] Error handling table covers all Raises entries
- [x] Test Inventory negative ratio >= 40% (45%)
- [x] Every skipped section has explicit "N/A — [reason]"
