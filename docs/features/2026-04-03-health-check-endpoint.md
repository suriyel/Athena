# Feature Detailed Design: Health Check Endpoint (Feature #33)

**Date**: 2026-04-03
**Feature**: #33 — Health check endpoint (NFR-005)
**Priority**: low
**Dependencies**: #5 (DB connection / `getDb`), #7 (EmbeddingService), #15 (McpServerSetup)
**Design Reference**: docs/plans/2026-03-22-athena-design.md §3.1, §3.2, §3.3, §6.2
**SRS Reference**: NFR-005

## Context

The system must expose a `GET /health` HTTP endpoint that returns a JSON document reporting the operational status of each system component (database and embedding service). The endpoint is intended for use by container health-check probes and operational monitoring; it MUST always return HTTP 200 — even when a component is degraded — so that probes can distinguish "process is alive but partially degraded" from "process is dead". A `status` field of `'degraded'` (non-fatal) vs `'ok'` (fully healthy) communicates compound health to callers without triggering a false-positive restart.

## Design Alignment

The system design (§3.1, §3.2, §3.3) places the `/health` route in the MCP Server Layer alongside the MCP handler, served by the existing Express app created in `McpServerSetup`. Design driver table row "Health check endpoint" maps directly to NFR-005. §6.2 HTTP Endpoints table includes `GET /health → NFR-005`. The system design does not define a dedicated §4.N for this feature; the health check logic is attributed to the MCP Server Layer without a separate class diagram — this design document provides that detail.

- **Key classes**: `HealthChecker` (new — `src/server/health-checker.ts`), `McpServerSetup` (modify — inject `HealthChecker`, add `/health` route in `setupRoutes()`)
- **Interaction flow**: `GET /health` → `McpServerSetup.setupRoutes()` handler → `HealthChecker.check()` → parallel `DbProbe.ping()` + `EmbeddingProbe.ping()` → aggregate status → `res.status(200).json(result)`
- **Third-party deps**: `pg` (already present, `Pool.query` used for DB probe), `dotenv` (already present, `process.env.DASHSCOPE_API_KEY` checked for embedding probe)
- **Deviations**: none — the `/health` endpoint contract in §6.2 is satisfied as-is

## SRS Requirement

### NFR-005: Health Check Endpoint

**Category**: Reliability (ISO 25010)
**Requirement**: System exposes `/health` endpoint returning system status.
**Measurable Criterion**: HTTP GET `/health` returns 200 with component status JSON.
**Verification Method**: HTTP health check test.

**Acceptance Criteria (from verification_steps in feature object)**:
- **AC-1**: Given DB is connected and embedding service is reachable, when `GET /health` is called, then response is HTTP 200 with body `{status: 'ok', components: {db: 'ok', embedding: 'ok'}, uptime: <number>}`.
- **AC-2**: Given DB is disconnected, when `GET /health` is called, then response is HTTP 200 with body `{status: 'degraded', components: {db: 'error', embedding: 'ok'}}` (uptime field still present).

## Component Data-Flow Diagram

```mermaid
flowchart TD
    subgraph HTTP ["HTTP Layer"]
        REQ["GET /health\n(Express Request)"]
        RES["res.status(200).json(result)\n(Express Response)"]
    end

    subgraph MCP ["McpServerSetup (existing)"]
        ROUTE["setupRoutes() /health handler"]
    end

    subgraph HC ["HealthChecker (new)"]
        CHECK["check(): Promise<HealthResult>"]
        AGG["aggregate(db, embedding) → HealthResult"]
    end

    subgraph Probes ["Probes (HealthChecker internals)"]
        DBPROBE["checkDb(): Promise<ComponentStatus>"]
        EMBPROBE["checkEmbedding(): ComponentStatus"]
    end

    subgraph ExtDeps ["External Dependencies"]
        style ExtDeps stroke-dasharray: 5 5
        POOL[("pg.Pool\n(DB connection)")]
        ENV["process.env\nDASHSCOPE_API_KEY"]
    end

    REQ -->|"Request object"| ROUTE
    ROUTE -->|"awaits HealthResult"| CHECK
    CHECK -->|"Promise<ComponentStatus>"| DBPROBE
    CHECK -->|"ComponentStatus"| EMBPROBE
    DBPROBE -->|"SELECT 1"| POOL
    POOL -->|"success / error"| DBPROBE
    EMBPROBE -->|"reads key"| ENV
    ENV -->|"string | undefined"| EMBPROBE
    DBPROBE -->|"'ok' | 'error'"| AGG
    EMBPROBE -->|"'ok' | 'error'"| AGG
    AGG -->|"HealthResult\n{status, components, uptime}"| CHECK
    CHECK -->|"HealthResult"| ROUTE
    ROUTE -->|"HTTP 200 + JSON body"| RES
```

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `HealthChecker.check` | `check(): Promise<HealthResult>` | `HealthChecker` constructed with a `pg.Pool` instance | Returns `HealthResult` with `status` = `'ok'` if all components healthy; `status` = `'degraded'` if any component is `'error'`; `uptime` = `process.uptime()` in seconds (number) | Never throws — all probe errors are caught internally |
| `HealthChecker.checkDb` | `private checkDb(): Promise<ComponentStatus>` | Pool is not null | Returns `'ok'` if `SELECT 1` succeeds within timeout; returns `'error'` if query throws or times out | Never throws — errors caught and converted to `'error'` status |
| `HealthChecker.checkEmbedding` | `private checkEmbedding(): ComponentStatus` | `process.env` is accessible | Returns `'ok'` if `process.env.DASHSCOPE_API_KEY` is a non-empty string; returns `'error'` otherwise | Never throws |
| `McpServerSetup.setupRoutes` | `private setupRoutes(): void` (modified) | `this.healthChecker` is injected | Registers `GET /health` on Express app; handler calls `healthChecker.check()` and responds `res.status(200).json(result)` | Never throws from route registration; handler catches `healthChecker.check()` errors (defensive) |

**Types**:

```typescript
type ComponentStatus = 'ok' | 'error';

interface HealthComponents {
  db: ComponentStatus;
  embedding: ComponentStatus;
}

interface HealthResult {
  status: 'ok' | 'degraded';
  components: HealthComponents;
  uptime: number;
}
```

**Design rationale**:
- `/health` always returns HTTP 200: health-check proxies (Docker, Kubernetes) interpret 5xx as "container must restart". A degraded-but-alive process should not be restarted solely because the DB is temporarily unavailable. The `status: 'degraded'` field communicates partial failure to callers who inspect the body.
- DB probe uses `SELECT 1` (lightest possible query): avoids schema dependencies and completes in <5 ms under normal conditions.
- Embedding probe checks `DASHSCOPE_API_KEY` presence only (no real HTTP call): making a live API call on every health check would consume rate-limit quota and add latency. API key presence is a reliable proxy for configuration correctness.
- `HealthChecker` is injected into `McpServerSetup` as a dependency (not constructed internally) so it can be mocked in unit tests without patching module singletons.
- `uptime` uses `process.uptime()` which returns fractional seconds; the field is always present regardless of degraded status.
- **Cross-feature contract alignment**: `GET /health` is listed in Design §6.2 as `NFR-005`. This design produces the implementing class (`HealthChecker`) and the route registration. No IAPI contract deviation.

## Visual Rendering Contract

N/A — backend-only feature, no visual output (`CON-001`: no UI, system consumed only by OpenClaw Agent via MCP).

## Internal Sequence Diagram

```mermaid
sequenceDiagram
    participant Express as Express (req/res)
    participant Route as /health route handler
    participant HC as HealthChecker
    participant DB as checkDb()
    participant EMB as checkEmbedding()
    participant Pool as pg.Pool
    participant Env as process.env

    Express->>Route: GET /health
    Route->>HC: check()
    HC->>DB: checkDb()
    DB->>Pool: query('SELECT 1')
    alt DB query succeeds
        Pool-->>DB: result rows
        DB-->>HC: 'ok'
    else DB query throws / times out
        Pool-->>DB: Error
        DB-->>HC: 'error'
    end
    HC->>EMB: checkEmbedding()
    EMB->>Env: read DASHSCOPE_API_KEY
    alt Key is non-empty string
        Env-->>EMB: string value
        EMB-->>HC: 'ok'
    else Key missing or empty
        Env-->>EMB: undefined / ''
        EMB-->>HC: 'error'
    end
    HC->>HC: aggregate(dbStatus, embStatus)
    Note over HC: status='ok' if both 'ok';<br/>else 'degraded'
    HC-->>Route: HealthResult {status, components, uptime}
    Route-->>Express: res.status(200).json(HealthResult)
```

## Algorithm / Core Logic

### `HealthChecker.check()`

#### Flow Diagram

```mermaid
flowchart TD
    A([Start: check]) --> B["await checkDb()"]
    B --> C["checkEmbedding()"]
    C --> D{"dbStatus === 'ok'\nAND embStatus === 'ok'?"}
    D -->|Yes| E["status = 'ok'"]
    D -->|No| F["status = 'degraded'"]
    E --> G["uptime = process.uptime()"]
    F --> G
    G --> H["Return HealthResult\n{status, components: {db, embedding}, uptime}"]
    H --> I([End])
```

#### Pseudocode

```
FUNCTION check() -> Promise<HealthResult>
  // Step 1: Probe both components (DB is async; embedding is sync)
  dbStatus    = AWAIT checkDb()          // 'ok' | 'error'
  embStatus   = checkEmbedding()         // 'ok' | 'error'

  // Step 2: Compute aggregate status
  IF dbStatus === 'ok' AND embStatus === 'ok'
    THEN overallStatus = 'ok'
    ELSE overallStatus = 'degraded'

  // Step 3: Collect uptime
  uptime = process.uptime()              // fractional seconds since process start

  // Step 4: Return result — never throw
  RETURN {
    status:     overallStatus,
    components: { db: dbStatus, embedding: embStatus },
    uptime:     uptime
  }
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `dbStatus` return | N/A (enum) | N/A (enum) | N/A — always returns one of two values | Both values tested |
| `embStatus` return | N/A (enum) | N/A (enum) | N/A — always returns one of two values | Both values tested |
| `uptime` | 0.0 (fresh process) | unbounded (long-running) | N/A — `process.uptime()` never null | Value is `>= 0`, type `number` |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| DB query throws (e.g., `ECONNREFUSED`) | `try/catch` around `pool.query('SELECT 1')` | Return `'error'` as `dbStatus` | `check()` continues; `status` = `'degraded'` |
| DB query times out | Promise race with timeout guard (or rely on pg client timeout) | Return `'error'` as `dbStatus` | Same as above |
| `DASHSCOPE_API_KEY` not set or empty string | `!process.env.DASHSCOPE_API_KEY` check | Return `'error'` as `embStatus` | `check()` continues; `status` = `'degraded'` |
| `check()` itself unexpectedly throws | Defensive `try/catch` in route handler | Route responds `res.status(200).json({status:'degraded', ...})` | Endpoint never returns 5xx |

---

### `HealthChecker.checkDb()`

#### Flow Diagram

```mermaid
flowchart TD
    A([Start: checkDb]) --> B["try: pool.query('SELECT 1')"]
    B --> C{Query succeeds?}
    C -->|Yes| D["Return 'ok'"]
    C -->|No — throws| E["Catch error, log warn"]
    E --> F["Return 'error'"]
    D --> G([End])
    F --> G
```

#### Pseudocode

```
FUNCTION checkDb() -> Promise<ComponentStatus>
  TRY
    AWAIT this.pool.query('SELECT 1')
    RETURN 'ok'
  CATCH error
    this.logger.warn({ error }, 'DB health probe failed')
    RETURN 'error'
  END TRY
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `pool` | N/A (injected object) | N/A | If pool is null/undefined: `query()` will throw → caught → `'error'` returned | Must not be null in production; null case still handled |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| `pool.query` throws any Error | `try/catch` | Log warn + return `'error'` | Caller aggregates to `'degraded'` |

---

### `HealthChecker.checkEmbedding()`

#### Flow Diagram

```mermaid
flowchart TD
    A([Start: checkEmbedding]) --> B{"process.env.DASHSCOPE_API_KEY\nis truthy (non-empty string)?"}
    B -->|Yes| C["Return 'ok'"]
    B -->|No| D["Return 'error'"]
    C --> E([End])
    D --> E
```

#### Pseudocode

```
FUNCTION checkEmbedding() -> ComponentStatus
  IF process.env.DASHSCOPE_API_KEY AND process.env.DASHSCOPE_API_KEY.length > 0
    RETURN 'ok'
  ELSE
    RETURN 'error'
  END IF
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `DASHSCOPE_API_KEY` | N/A (string) | N/A (string) | `undefined` or `''` → `'error'` | Single-char string `'x'` → `'ok'` (truthy) |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Key is undefined | `!process.env.DASHSCOPE_API_KEY` | Return `'error'` | Aggregate `'degraded'` |
| Key is empty string | `process.env.DASHSCOPE_API_KEY === ''` | Return `'error'` | Aggregate `'degraded'` |

## State Diagram

N/A — stateless feature. `HealthChecker` holds no mutable state between calls; each invocation of `check()` independently probes and returns a fresh snapshot.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T01 | FUNC/happy | AC-1: both components healthy | Mock `pool.query` resolves; `DASHSCOPE_API_KEY='test-key'` | `HealthResult {status:'ok', components:{db:'ok', embedding:'ok'}, uptime: >=0}` | Incorrect status aggregation when both probes pass |
| T02 | FUNC/happy | AC-2: DB disconnected | Mock `pool.query` rejects with `ECONNREFUSED`; `DASHSCOPE_API_KEY='test-key'` | `HealthResult {status:'degraded', components:{db:'error', embedding:'ok'}, uptime: >=0}` | Wrong HTTP status (5xx) or missing `'degraded'` on DB failure |
| T03 | FUNC/error | AC-2 + §Algorithm Error Handling | Mock `pool.query` resolves; `DASHSCOPE_API_KEY=undefined` | `HealthResult {status:'degraded', components:{db:'ok', embedding:'error'}, uptime: >=0}` | Embedding probe falsely returns `'ok'` when key missing |
| T04 | FUNC/error | §Algorithm Error Handling — both degrade | Mock `pool.query` rejects; `DASHSCOPE_API_KEY=undefined` | `HealthResult {status:'degraded', components:{db:'error', embedding:'error'}, uptime: >=0}` | `check()` throws instead of returning gracefully when both fail |
| T05 | BNDRY/edge | §Algorithm Boundary — empty API key | `DASHSCOPE_API_KEY=''` | `checkEmbedding()` returns `'error'` | Empty string treated as truthy (falsy check missing) |
| T06 | BNDRY/edge | §Algorithm Boundary — API key single char | `DASHSCOPE_API_KEY='x'` | `checkEmbedding()` returns `'ok'` | Off-by-one in length check if `length > 1` used instead of truthy |
| T07 | FUNC/happy | NFR-005 HTTP — always 200 on healthy | Express test app, mock `check()` returns `{status:'ok',...}` | HTTP response status is 200; body JSON parses to HealthResult | Route handler incorrectly sends 500 when status is 'ok' |
| T08 | FUNC/happy | NFR-005 HTTP — always 200 on degraded | Express test app, mock `check()` returns `{status:'degraded',...}` | HTTP response status is 200 (not 503/500); body `status='degraded'` | Route incorrectly returns non-200 for degraded state |
| T09 | FUNC/error | §Interface Contract — route defensive catch | Express test app, mock `check()` rejects (unexpected error) | HTTP response status is still 200; body contains `status:'degraded'` | Unhandled promise rejection crashes route, returns 500 |
| T10 | FUNC/happy | NFR-005 — uptime field present | Mock healthy; call `check()` | `result.uptime` is a `number >= 0` | `uptime` field omitted from response |
| T11 | FUNC/happy | NFR-005 — response Content-Type | Express test, GET /health | Response `Content-Type` header is `application/json` | Route forgets to call `.json()` or sends plain text |
| T12 | INTG/db | §Interface Contract `checkDb` + real pg.Pool | Real `pg.Pool` connected to test DB; `SELECT 1` | `checkDb()` resolves to `'ok'` | Mock hides actual pool connection failure in real deployment |
| T13 | INTG/db | §Interface Contract `checkDb` + disconnected pool | `pg.Pool` with invalid connection string | `checkDb()` resolves to `'error'` (does not throw) | `checkDb` propagates error up stack instead of catching |

**Coverage note**: Feature #33 is category `non-functional` — exempt from line/branch/mutation coverage gates per feature-list.json quality gate rules.

**INTG category alignment**: Two INTG rows (T12, T13) cover the real `pg.Pool` dependency that unit mocks cannot exercise.

## Tasks

### Task 1: Write failing tests

**Files**:
- `src/server/health-checker.test.ts` (new)
- `src/server/mcp-server-setup.test.ts` (modify — add /health route tests)

**Steps**:
1. Create `src/server/health-checker.test.ts` with imports for `HealthChecker` (not yet implemented).
2. Write unit tests for `HealthChecker.check()`:
   - T01: Mock `pool.query` resolves; `DASHSCOPE_API_KEY='test-key'` → `{status:'ok', components:{db:'ok',embedding:'ok'}, uptime: expect.any(Number)}`
   - T02: Mock `pool.query` rejects → `{status:'degraded', components:{db:'error', embedding:'ok'}, ...}`
   - T03: `DASHSCOPE_API_KEY=undefined` → `{status:'degraded', components:{db:'ok', embedding:'error'}, ...}`
   - T04: Both fail → `{status:'degraded', components:{db:'error', embedding:'error'}, ...}`
3. Write unit tests for `HealthChecker.checkEmbedding()` (exposed via `check()` or tested via side-effect of check):
   - T05: `DASHSCOPE_API_KEY=''` → embedding `'error'`
   - T06: `DASHSCOPE_API_KEY='x'` → embedding `'ok'`
4. Add tests to `mcp-server-setup.test.ts` for the `/health` route:
   - T07: healthy mock → HTTP 200, `status='ok'`
   - T08: degraded mock → HTTP 200 (not 503), `status='degraded'`
   - T09: `check()` rejects → HTTP 200, `status='degraded'`
   - T10: uptime is number >= 0
   - T11: `Content-Type: application/json`
5. Run: `npx vitest run src/server/health-checker.test.ts src/server/mcp-server-setup.test.ts`
6. **Expected**: All tests FAIL with `Cannot find module '../health-checker'` or similar (Red phase)

### Task 2: Implement minimal code

**Files**:
- `src/server/health-checker.ts` (new)
- `src/server/mcp-server-setup.ts` (modify)

**Steps**:
1. Create `src/server/health-checker.ts`:
   - Define `ComponentStatus`, `HealthComponents`, `HealthResult` types (per Interface Contract §3)
   - Implement `HealthChecker` class with constructor `(pool: pg.Pool, logger: Logger)`
   - Implement `private async checkDb(): Promise<ComponentStatus>` per Algorithm §5 pseudocode
   - Implement `private checkEmbedding(): ComponentStatus` per Algorithm §5 pseudocode
   - Implement `async check(): Promise<HealthResult>` per Algorithm §5 pseudocode
2. Modify `src/server/mcp-server-setup.ts`:
   - Add `healthChecker?: HealthChecker` to `McpServerSetupConfig`
   - Add `private healthChecker: HealthChecker` field to `McpServerSetup`
   - In constructor, set `this.healthChecker = config.healthChecker ?? new HealthChecker(pool, logger)`
   - In `setupRoutes()`, add `GET /health` route per Interface Contract §3 postconditions (always 200, defensive catch)
3. Run: `npx vitest run src/server/health-checker.test.ts src/server/mcp-server-setup.test.ts`
4. **Expected**: All tests PASS

### Task 3: Coverage Gate

> **Exemption**: Feature #33 is category `non-functional`. Coverage gates (line ≥ 90%, branch ≥ 80%) do not apply. Run coverage for informational purposes only.

1. Run: `npx vitest run --coverage --coverage.include='src/server/health-checker.ts' --coverage.include='src/server/mcp-server-setup.ts'`
2. Record coverage output as evidence. No minimum threshold required for this feature.

### Task 4: Refactor

1. Ensure `HealthChecker` types are exported from `src/server/index.ts` if it exists.
2. Verify logger calls in `checkDb()` use structured pino format: `logger.warn({ err }, 'DB health probe failed')` (NFR-004 alignment).
3. Run full test suite: `npx vitest run`
4. All tests PASS.

### Task 5: Mutation Gate

> **Exemption**: Feature #33 is category `non-functional`. Mutation score gate (≥ 80%) does not apply. Skip this task.

## Verification Checklist

- [x] All SRS acceptance criteria (NFR-005 AC-1, AC-2) traced to Interface Contract postconditions (`check()` postcondition covers both)
- [x] All SRS acceptance criteria (AC-1, AC-2) traced to Test Inventory rows (T01 → AC-1; T02 → AC-2)
- [x] Algorithm pseudocode covers all non-trivial methods (`check()`, `checkDb()`, `checkEmbedding()`)
- [x] Boundary table covers all algorithm parameters (API key presence/absence; DB probe succeed/fail)
- [x] Error handling table covers all Raises entries (DB throw → `'error'`; key absent → `'error'`; unexpected `check()` throw → route-level catch)
- [x] Test Inventory negative ratio >= 40% (T02, T03, T04, T05, T09, T13 = 6 of 13 = 46%)
- [x] Visual Rendering Contract: N/A — backend-only feature (`CON-001`)
- [x] Each Visual Rendering Contract element has ≥1 UI/render Test Inventory row: N/A — no UI
- [x] Every skipped section has explicit "N/A — [reason]" (Visual Rendering Contract, State Diagram)
- [x] All functions/methods named in system design §3 (`/health` endpoint, `HealthChecker`) have at least one Test Inventory row
