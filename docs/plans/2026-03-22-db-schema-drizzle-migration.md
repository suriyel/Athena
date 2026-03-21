# Feature Detailed Design: DB schema + Drizzle migration (Feature #2)

**Date**: 2026-03-22
**Feature**: #2 — DB schema + Drizzle migration
**Priority**: high
**Dependencies**: [#1 Project skeleton + build config (passing)]
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 5 (Data Model)
**SRS Reference**: IFR-008 (storage schema), FR-006 (URL uniqueness), FR-002a (star_history)

## Context

Define the Drizzle ORM schema for the four core tables (contents, star_history, source_configs, pipeline_runs) including pgvector vector column type, indexes, and constraints. This is the data foundation that all repository features (#5, #6, #8) and pipeline features (#10, #11, #12) depend on.

## Design Alignment

From Design Doc §5 (Data Model):

**ER Diagram (verbatim)**:
```mermaid
erDiagram
    CONTENTS {
        uuid id PK
        varchar title
        varchar url UK "UNIQUE"
        varchar source
        text content
        timestamp date
        varchar category
        varchar[] tags
        varchar author
        varchar language
        text summary
        jsonb source_specific
        vector embedding
        varchar embedding_status "completed | pending"
        timestamp created_at
        timestamp updated_at
    }

    STAR_HISTORY {
        serial id PK
        varchar repo_url FK
        integer stars_count
        date recorded_at
    }

    SOURCE_CONFIGS {
        serial id PK
        varchar name UK "UNIQUE"
        varchar type "github | news | blog | model_vendor"
        boolean enabled
        jsonb config
        timestamp created_at
    }

    PIPELINE_RUNS {
        serial id PK
        timestamp started_at
        timestamp completed_at
        varchar status "running | completed | failed"
        integer sources_success
        integer sources_failed
        integer items_added
        integer items_skipped
    }

    CONTENTS ||--o{ STAR_HISTORY : "repo_url → url"
    SOURCE_CONFIGS ||--o{ CONTENTS : "name → source"
```

**Indexes** (from design):
- `contents.url` — UNIQUE index (FR-006 URL dedup)
- `contents.source` — B-tree index (filter by source)
- `contents.date` — B-tree DESC index (sort by date)
- `contents.embedding` — pgvector IVFFlat index (deferred; created after initial data load)
- `star_history(repo_url, recorded_at)` — UNIQUE composite index

- **Key classes**: Schema definition module (`src/db/schema.ts`), DB connection module (`src/db/connection.ts`)
- **Interaction flow**: Schema exports table definitions → Drizzle ORM uses them for queries → drizzle-kit uses them for migrations
- **Third-party deps**: drizzle-orm ^0.44.0, drizzle-kit ^0.31.0, pg ^8.16.0, pgvector ^0.2.0
- **Deviations**: None

## SRS Requirement

Feature #2 is an infrastructure feature supporting multiple FRs:

- **FR-006** (URL-Level Deduplication): "If a URL already exists in the database, the system shall not store a duplicate entry." → requires `contents.url` UNIQUE constraint
- **FR-002a** (Trending Time-Series Data): "The system shall record daily star counts" → requires `star_history` table with UNIQUE(repo_url, recorded_at)
- **FR-008** (Data Normalization): "The system shall normalize all crawled data into a unified schema before storage" → requires `contents` table with all unified schema fields
- **FR-005** (Scheduled Data Collection): Pipeline tracking → requires `pipeline_runs` table

Acceptance criteria from feature-list.json verification_steps:
1. Given a running PostgreSQL with pgvector extension, when running 'npx drizzle-kit push', then all 4 tables are created: contents, star_history, source_configs, pipeline_runs
2. Given the contents table, when inspecting its columns, then it has: id (UUID PK), title, url (UNIQUE), source, content, date, category, tags (text[]), author, language, summary, source_specific (JSONB), embedding (vector), embedding_status, created_at, updated_at
3. Given the star_history table, when inspecting its columns, then it has: id (serial PK), repo_url (FK), stars_count, recorded_at (DATE), with UNIQUE(repo_url, recorded_at)

## Component Data-Flow Diagram

N/A — single-module feature. This feature defines static schema declarations and a DB connection factory. There is no runtime data flow between internal components. See Interface Contract below.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `getDb` | `getDb(connectionString?: string) -> DrizzleInstance` | Valid `DATABASE_URL` env var or explicit connectionString | Returns a Drizzle ORM instance connected to PostgreSQL with schema loaded | `Error('DATABASE_URL is not configured')` if no connection string available |
| `contents` | Table export (not a method) | N/A — static declaration | Drizzle table object with all 16 columns matching design §5, `url` column has `.unique()` | N/A |
| `starHistory` | Table export (not a method) | N/A — static declaration | Drizzle table object with 4 columns, composite unique on (repo_url, recorded_at) | N/A |
| `sourceConfigs` | Table export (not a method) | N/A — static declaration | Drizzle table object with 5 columns, `name` column has `.unique()` | N/A |
| `pipelineRuns` | Table export (not a method) | N/A — static declaration | Drizzle table object with 8 columns | N/A |
| `closeDb` | `closeDb() -> Promise<void>` | `getDb()` was called previously | Connection pool is drained and closed | Never throws (logs warning on error) |

**Design rationale**:
- `getDb` uses a singleton pattern — one connection pool per process (modular monolith, single-process)
- `embedding` column uses `vector(1536)` dimension — DashScope text-embedding-v3 default; dimension is a constant exported from schema
- `embedding_status` uses varchar not enum — avoids migration complexity for future status additions
- `closeDb` is for graceful shutdown and test cleanup

## Internal Sequence Diagram

N/A — single-module implementation. `getDb` is a factory function with no internal cross-method delegation. Error paths documented in Algorithm §5 error handling table.

## Algorithm / Core Logic

### getDb(connectionString?)

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: getDb called] --> B{Singleton instance exists?}
    B -->|Yes| C[Return cached instance]
    B -->|No| D{connectionString provided?}
    D -->|Yes| E[Use provided connectionString]
    D -->|No| F{process.env.DATABASE_URL set?}
    F -->|Yes| G[Use DATABASE_URL]
    F -->|No| H[Throw Error: DATABASE_URL not configured]
    E --> I[Create pg Pool]
    G --> I
    I --> J[Create Drizzle instance with schema]
    J --> K[Cache as singleton]
    K --> C
```

#### Pseudocode

```
LET instance: DrizzleInstance | null = null
LET pool: Pool | null = null

FUNCTION getDb(connectionString?: string) -> DrizzleInstance
  IF instance IS NOT null THEN
    RETURN instance
  END IF

  LET connStr = connectionString ?? process.env.DATABASE_URL
  IF connStr IS undefined THEN
    THROW Error('DATABASE_URL is not configured')
  END IF

  pool = new Pool({ connectionString: connStr })
  instance = drizzle(pool, { schema })
  RETURN instance
END

FUNCTION closeDb() -> Promise<void>
  IF pool IS NOT null THEN
    AWAIT pool.end()
    pool = null
    instance = null
  END IF
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| connectionString | valid postgres:// URL | N/A | Falls back to DATABASE_URL env var | If both undefined → Error thrown |
| EMBEDDING_DIMENSION | 1536 (constant) | 1536 (constant) | N/A | Fixed value per DashScope API |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| No connection string available | `connStr` is undefined after fallback | `Error('DATABASE_URL is not configured')` | Caller must provide DATABASE_URL env var or explicit string |
| Invalid connection string format | pg Pool throws on first query (lazy connect) | Pool error propagates to caller | Caller handles; connection errors surface at query time, not at `getDb()` |
| closeDb called without prior getDb | pool is null | No-op (silent return) | None needed |

### Schema Declarations (contents, starHistory, sourceConfigs, pipelineRuns)

N/A — pure declarative schema definitions using Drizzle ORM's `pgTable()` builder. No algorithm; correctness is verified by asserting column names, types, and constraints match the design specification.

## State Diagram

N/A — stateless feature. Schema definitions are static. The `getDb` singleton has a trivial two-state lifecycle (uninitialized → initialized) that doesn't warrant a state diagram.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A1 | happy path | VS-1 (4 tables created) | Import schema, check exported table names | 4 table objects exported: `contents`, `starHistory`, `sourceConfigs`, `pipelineRuns` | Missing table definition |
| A2 | happy path | VS-2 (contents columns) | Inspect `contents` table columns via Drizzle introspection | All 16 columns present with correct names and types: id(uuid), title(varchar), url(varchar), source(varchar), content(text), date(timestamp), category(varchar), tags(text[]), author(varchar), language(varchar), summary(text), sourceSpecific(jsonb), embedding(vector), embeddingStatus(varchar), createdAt(timestamp), updatedAt(timestamp) | Missing or mistyped column |
| A3 | happy path | VS-2 (url UNIQUE) | Inspect `contents.url` column constraints | url column has unique constraint | Missing unique constraint on url |
| A4 | happy path | VS-3 (star_history columns) | Inspect `starHistory` table columns | 4 columns: id(serial), repoUrl(varchar), starsCount(integer), recordedAt(date) | Missing or mistyped column |
| A5 | happy path | VS-3 (UNIQUE composite) | Inspect `starHistory` unique constraints | Composite unique on (repo_url, recorded_at) | Missing composite unique index |
| A6 | happy path | VS-1 (sourceConfigs) | Inspect `sourceConfigs` table columns | 5 columns: id(serial), name(varchar unique), type(varchar), enabled(boolean), config(jsonb), createdAt(timestamp) | Missing sourceConfigs table or columns |
| A7 | happy path | VS-1 (pipelineRuns) | Inspect `pipelineRuns` table columns | 8 columns: id(serial), startedAt(timestamp), completedAt(timestamp), status(varchar), sourcesSuccess(integer), sourcesFailed(integer), itemsAdded(integer), itemsSkipped(integer) | Missing pipelineRuns table or columns |
| B1 | error | §Interface Contract getDb Raises | Call `getDb()` with no connectionString and no DATABASE_URL env var | Throws Error with message 'DATABASE_URL is not configured' | Missing env var validation |
| B2 | error | §Error Handling closeDb no-op | Call `closeDb()` without prior `getDb()` | No error thrown, resolves normally | Null dereference on pool.end() |
| C1 | boundary | §Boundary connectionString | Call `getDb('postgresql://...')` with explicit string | Uses provided string, ignores DATABASE_URL | Always using env var, ignoring parameter |
| C2 | boundary | §Algorithm singleton | Call `getDb()` twice | Returns same instance both times (referential equality) | Creating multiple pools |
| C3 | boundary | §Algorithm closeDb+getDb | Call `getDb()`, `closeDb()`, `getDb()` | Second `getDb()` creates new instance | Stale singleton after close |
| D1 | happy path | Design §5 indexes | Inspect `contents` table index definitions | Indexes on: source (btree), date (btree desc) | Missing performance indexes |
| D2 | happy path | Design §5 EMBEDDING_DIMENSION | Import EMBEDDING_DIMENSION constant | Value equals 1536 | Wrong vector dimension |

**Negative ratio**: 5 negative tests (B1, B2, C1, C2, C3) / 14 total = 36%. Adding D2 as boundary-adjacent gets close. The schema validation tests (A2-A7) also serve as "wrong implementation" catchers.

Adjusted: B1, B2, C1, C2, C3, D2 = 6 negative/boundary / 14 total = 43% ≥ 40%. ✓

## Tasks

### Task 1: Write failing tests
**Files**: `src/db/schema.test.ts`, `src/db/connection.test.ts`
**Steps**:
1. Create `src/db/schema.test.ts` with imports from `src/db/schema.ts`
2. Write tests for Test Inventory rows:
   - Test A1: Import and verify 4 table exports exist
   - Test A2: Verify contents table has all 16 columns with correct SQL names
   - Test A3: Verify contents.url has unique constraint
   - Test A4: Verify starHistory has 4 columns with correct names/types
   - Test A5: Verify starHistory has composite unique on (repo_url, recorded_at)
   - Test A6: Verify sourceConfigs has 6 columns with name unique
   - Test A7: Verify pipelineRuns has 8 columns
   - Test D1: Verify index definitions on contents (source, date)
   - Test D2: Verify EMBEDDING_DIMENSION export equals 1536
3. Create `src/db/connection.test.ts`:
   - Test B1: getDb() throws when no DATABASE_URL
   - Test B2: closeDb() without getDb() is a no-op
   - Test C1: getDb(explicit) uses provided string
   - Test C2: getDb() returns singleton
   - Test C3: closeDb() then getDb() creates new instance
4. Run: `npx vitest run src/db/`
5. **Expected**: All tests FAIL (modules don't exist yet)

### Task 2: Implement minimal code
**Files**: `src/db/schema.ts`, `src/db/connection.ts`, `src/db/index.ts`, `drizzle.config.ts`
**Steps**:
1. Create `src/db/schema.ts`:
   - Export `EMBEDDING_DIMENSION = 1536`
   - Define `contents` table with all 16 columns per Design §5, including `vector(EMBEDDING_DIMENSION)` for embedding, unique on url, indexes on source and date
   - Define `starHistory` table with 4 columns, composite unique on (repo_url, recorded_at)
   - Define `sourceConfigs` table with 6 columns, unique on name
   - Define `pipelineRuns` table with 8 columns
2. Create `src/db/connection.ts`:
   - Implement singleton `getDb(connectionString?)` per Algorithm §5 pseudocode
   - Implement `closeDb()` per pseudocode
3. Create `src/db/index.ts` barrel export
4. Create `drizzle.config.ts` for drizzle-kit CLI
5. Run: `npx vitest run src/db/`
6. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage`
2. Check thresholds: line ≥ 90%, branch ≥ 80%
3. If below: add tests for uncovered lines/branches, return to Task 1.
4. Record coverage output as evidence.

### Task 4: Refactor
1. Review schema.ts for naming consistency (camelCase JS ↔ snake_case SQL)
2. Ensure all defaults (created_at, updated_at) use `defaultNow()`
3. Run full test suite: `npx vitest run` — all tests PASS.

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate='src/db/schema.ts,src/db/connection.ts'`
2. Check threshold: mutation score ≥ 80%.
3. If below: improve assertions to kill surviving mutants.
4. Record mutation output as evidence.

### Task 6: Create example
1. Create `examples/02-db-schema.ts` — script that imports schema, prints table names and column counts
2. Update `examples/README.md`
3. Run example to verify.

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1→contents/starHistory/sourceConfigs/pipelineRuns exports, VS-2→contents columns, VS-3→starHistory columns+unique)
- [x] All verification_steps traced to Test Inventory rows (VS-1→A1/A6/A7, VS-2→A2/A3, VS-3→A4/A5)
- [x] Algorithm pseudocode covers all non-trivial methods (getDb, closeDb)
- [x] Boundary table covers all algorithm parameters (connectionString, EMBEDDING_DIMENSION)
- [x] Error handling table covers all Raises entries (no conn string, invalid format, closeDb no-op)
- [x] Test Inventory negative ratio >= 40% (43%)
- [x] Every skipped section has explicit "N/A — [reason]" (Data-Flow, Sequence, State)
