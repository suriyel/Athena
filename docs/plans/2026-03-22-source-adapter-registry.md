# Feature Detailed Design: SourceAdapter interface + Registry (Feature #8)

**Date**: 2026-03-22
**Feature**: #8 — SourceAdapter interface + Registry
**Priority**: high
**Dependencies**: #2 (DB schema), #3 (Config), #4 (Logger) — all passing
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.2, § 4.3
**SRS Reference**: FR-008 (Data Normalization — adapter interface aspect), NFR-002 (Data Source Extensibility)

## Context

This feature defines the `SourceAdapter` interface that all data source adapters must implement, and the `SourceAdapterRegistry` class that manages adapter registration and retrieval of enabled adapters from the `source_configs` database table. This is the foundation for the plugin-style adapter pattern that enables adding new data sources with only configuration changes (NFR-002).

## Design Alignment

From §4.2 Class Diagram:

```mermaid
classDiagram
    class SourceAdapterRegistry {
        -adapters: Map~string, SourceAdapter~
        -configRepo: SourceConfigRepository
        +register(adapter: SourceAdapter): void
        +getEnabledAdapters(): Promise~AdapterWithConfig[]~
    }

    class SourceAdapter {
        <<interface>>
        +name: string
        +type: SourceType
        +fetch(config: SourceConfig): Promise~RawItem[]~
    }

    class RawItem {
        +title: string
        +url: string
        +content: string
        +metadata: Record~string, unknown~
    }

    SourceAdapterRegistry --> SourceAdapter : manages
    SourceAdapter ..> RawItem : produces
```

From §4.3:
- Each data source has a dedicated adapter implementing `SourceAdapter`
- Configuration stored in `source_configs` table
- Adding a new source requires: (1) implementing adapter class, (2) adding row to `source_configs`
- Adapters use undici for HTTP and cheerio for HTML parsing

- **Key classes**: `SourceAdapter` (interface), `SourceAdapterRegistry` (class), `SourceConfigRepository` (new — data access for source_configs table), `RawItem` / `SourceConfig` / `AdapterWithConfig` / `SourceType` (types)
- **Interaction flow**: PipelineService → SourceAdapterRegistry.getEnabledAdapters() → queries source_configs → matches registered adapters → returns AdapterWithConfig[]
- **Third-party deps**: drizzle-orm (existing)
- **Deviations**: None

## SRS Requirement

### FR-008: Data Normalization (adapter interface aspect)

**Priority**: Must
**EARS**: The system shall normalize all crawled data into a unified schema before storage.

The `SourceAdapter` interface defines the `RawItem` output type that feeds into normalization (Feature #9). This feature establishes the contract that all adapters must produce `RawItem` objects.

### NFR-002: Data Source Extensibility

**EARS**: The system shall support adding new data sources through configuration only — implementing a new adapter class and adding a `source_configs` row, with no changes to pipeline or query code.

**Acceptance Criteria**:
- Given a new adapter implementing `SourceAdapter`, when registered and a source_configs row is enabled, then `getEnabledAdapters()` returns it
- Given source_configs has N entries (some enabled, some disabled), then only enabled adapters are returned

## Component Data-Flow Diagram

```mermaid
flowchart LR
    subgraph "SourceAdapterRegistry"
        REG["register(adapter)"]
        GET["getEnabledAdapters()"]
        MAP["adapters: Map&lt;string, SourceAdapter&gt;"]
    end

    subgraph "SourceConfigRepository"
        FE["findEnabled()"]
        FA["findAll()"]
    end

    subgraph external [" "]
        DB[("PostgreSQL\nsource_configs")]
    end

    CALLER(["PipelineService\n(caller)"]) -->|"calls"| GET
    ADAPTER(["SourceAdapter impl"]) -->|"adapter object"| REG
    REG -->|"stores in"| MAP
    GET -->|"reads"| MAP
    GET -->|"queries enabled configs"| FE
    FE -->|"SQL SELECT WHERE enabled=true"| DB
    FE -->|"SourceConfig[]"| GET
    GET -->|"AdapterWithConfig[]"| CALLER

    style external stroke-dasharray: 5 5
```

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `SourceAdapter.fetch` | `fetch(config: SourceConfig): Promise<RawItem[]>` | config is a valid SourceConfig with url and optional selectors | Returns RawItem[] where each item has non-empty title, url, content | Adapter-specific errors (network, parse) |
| `SourceAdapterRegistry.register` | `register(adapter: SourceAdapter): void` | adapter has non-empty `name` and valid `type` | adapter is stored in internal map keyed by `name`; duplicate name overwrites | — |
| `SourceAdapterRegistry.getEnabledAdapters` | `getEnabledAdapters(): Promise<AdapterWithConfig[]>` | Registry has been populated with at least 0 adapters | Returns only adapters whose `name` matches an enabled source_configs row; each result pairs the adapter with its config | — (returns empty array if no matches) |
| `SourceConfigRepository.findEnabled` | `findEnabled(): Promise<SourceConfig[]>` | Database connection available | Returns all source_configs rows where `enabled = true` | Error if DB unavailable |
| `SourceConfigRepository.findAll` | `findAll(): Promise<SourceConfig[]>` | Database connection available | Returns all source_configs rows | Error if DB unavailable |

**Design rationale**:
- `register` overwrites on duplicate name to allow adapter hot-replacement in tests
- `getEnabledAdapters` joins in-memory adapter map with DB configs — adapter must be both registered AND enabled in DB to be returned
- `SourceConfigRepository` is a thin data-access layer over the existing `sourceConfigs` schema table

## Internal Sequence Diagram

```mermaid
sequenceDiagram
    participant PS as PipelineService
    participant SAR as SourceAdapterRegistry
    participant SCR as SourceConfigRepository
    participant DB as PostgreSQL

    Note over PS,DB: Happy Path
    PS->>SAR: getEnabledAdapters()
    SAR->>SCR: findEnabled()
    SCR->>DB: SELECT * FROM source_configs WHERE enabled = true
    DB-->>SCR: rows[]
    SCR-->>SAR: SourceConfig[]
    SAR->>SAR: Match configs to registered adapters by name
    SAR-->>PS: AdapterWithConfig[]

    Note over PS,DB: No matching adapters
    PS->>SAR: getEnabledAdapters()
    SAR->>SCR: findEnabled()
    SCR->>DB: SELECT * FROM source_configs WHERE enabled = true
    DB-->>SCR: rows[] (names not in registry)
    SCR-->>SAR: SourceConfig[]
    SAR->>SAR: Filter: no matches found
    SAR-->>PS: [] (empty array)
```

## Algorithm / Core Logic

### getEnabledAdapters

#### Flow Diagram

```mermaid
flowchart TD
    A["Start: getEnabledAdapters()"] --> B["Query enabled configs from DB"]
    B --> C{"configs.length == 0?"}
    C -->|Yes| D["Return []"]
    C -->|No| E["For each config"]
    E --> F{"adapters.has(config.name)?"}
    F -->|Yes| G["Add {adapter, config} to results"]
    F -->|No| H["Log warning: config has no registered adapter"]
    G --> I{"More configs?"}
    H --> I
    I -->|Yes| E
    I -->|No| J["Return results: AdapterWithConfig[]"]
```

#### Pseudocode

```
FUNCTION getEnabledAdapters() -> AdapterWithConfig[]
  // Step 1: Query all enabled source configs from DB
  configs = await configRepo.findEnabled()

  // Step 2: Match each config to a registered adapter
  results = []
  FOR EACH config IN configs
    adapter = adapters.get(config.name)
    IF adapter IS NOT NULL
      results.push({ adapter, config })
    ELSE
      logger.warn("No registered adapter for enabled config", { name: config.name })
    END IF
  END FOR

  // Step 3: Return matched pairs
  RETURN results
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| registered adapters count | 0 | unbounded | Returns [] (no matches possible) | 0 adapters → always empty result |
| enabled configs count | 0 | unbounded | Returns [] | 0 configs → immediate empty return |
| config.name match | exact string match | — | N/A | Name mismatch → adapter skipped with warning |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| DB unavailable during findEnabled | Drizzle/pg throws connection error | Error propagates to caller | PipelineService handles via retry policy |
| Config name has no registered adapter | `adapters.get(name)` returns undefined | Log warning, skip this config | No action needed — config is orphaned |
| Adapter registered but not in DB | Not detected during getEnabledAdapters | Adapter simply not returned | Admin adds source_configs row |

### register

> Simple Map.set — no algorithm needed. `this.adapters.set(adapter.name, adapter)`.

### SourceConfigRepository.findEnabled

> Delegates to Drizzle ORM — `db.select().from(sourceConfigs).where(eq(sourceConfigs.enabled, true))`. See Feature #2 for DB connection.

## State Diagram

> N/A — stateless feature. The registry is a simple in-memory map populated at startup; source_configs rows are static configuration.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A1 | happy path | VS-1 | Register adapter name='test-adapter' type='news'; DB has enabled row for 'test-adapter' | getEnabledAdapters() returns [{adapter, config}] with adapter.name='test-adapter' | Adapter not matched to config by name |
| A2 | happy path | VS-2 | DB has 3 source_configs: 2 enabled, 1 disabled; all 3 adapters registered | getEnabledAdapters() returns exactly 2 items (only enabled ones) | Disabled configs not filtered out |
| A3 | happy path | VS-3 | Register adapter with fetch() returning [{title, url, content, metadata}] | adapter.fetch(config) returns RawItem[] with all required fields | RawItem contract violated |
| B1 | error | §Error Handling row 1 | DB connection fails during findEnabled | Error propagates (not swallowed) | Silent failure hides DB issues |
| B2 | error | §Error Handling row 2 | DB has enabled config 'orphan' but no adapter registered for it | getEnabledAdapters() returns [] and logs warning | Crash on missing adapter |
| C1 | boundary | §Boundary: 0 adapters | No adapters registered, DB has enabled configs | getEnabledAdapters() returns [] | Crash on empty adapter map |
| C2 | boundary | §Boundary: 0 configs | 3 adapters registered, DB has no enabled configs | getEnabledAdapters() returns [] | Error on empty DB result |
| C3 | boundary | §Boundary: name match | Register adapter name='a'; DB has enabled config name='A' (case diff) | getEnabledAdapters() returns [] (exact match required) | Case-insensitive matching bug |
| D1 | happy path | VS-1 | Register overwrites: register adapter1 name='x', then register adapter2 name='x' | adapters map has adapter2 for key 'x' | Duplicate registration crashes |
| E1 | happy path | SourceConfigRepository | DB has 2 enabled, 1 disabled rows | findEnabled() returns exactly 2 SourceConfig objects | WHERE clause wrong |
| E2 | happy path | SourceConfigRepository | DB has 0 rows | findEnabled() returns [] | Error on empty table |
| E3 | happy path | SourceConfigRepository | DB has rows with JSONB config field | findAll() returns all rows with parsed config | JSONB not parsed |

**Negative ratio**: 5 negative tests (B1, B2, C1, C2, C3) / 12 total = 42% ≥ 40% ✓

## Tasks

### Task 1: Write failing tests
**Files**: `src/adapters/source-adapter.test.ts`, `src/repositories/source-config-repository.test.ts`
**Steps**:
1. Create type definitions file `src/adapters/types.ts` (SourceAdapter interface, RawItem, SourceType, SourceConfig, AdapterWithConfig)
2. Create test file `src/adapters/source-adapter.test.ts` with:
   - Test A1: Register adapter, mock DB returns enabled config, assert getEnabledAdapters returns it
   - Test A2: Register 3 adapters, mock DB returns 2 enabled + 1 disabled, assert only 2 returned
   - Test A3: Create mock adapter with fetch(), verify RawItem contract
   - Test B1: Mock DB throws error, assert error propagates from getEnabledAdapters
   - Test B2: No adapter registered for enabled config, assert empty result + warning logged
   - Test C1: No adapters registered, assert empty result
   - Test C2: Adapters registered but no enabled configs, assert empty result
   - Test C3: Case-sensitive name matching
   - Test D1: Register twice with same name, assert overwrite
3. Create test file `src/repositories/source-config-repository.test.ts` with:
   - Test E1: Insert 2 enabled + 1 disabled, findEnabled returns 2
   - Test E2: Empty table, findEnabled returns []
   - Test E3: Rows with JSONB config, findAll returns all
4. Run: `npx vitest run src/adapters/source-adapter.test.ts src/repositories/source-config-repository.test.ts`
5. **Expected**: All tests FAIL (no implementation yet)

### Task 2: Implement minimal code
**Files**: `src/adapters/types.ts`, `src/adapters/source-adapter-registry.ts`, `src/adapters/index.ts`, `src/repositories/source-config-repository.ts`, `src/repositories/index.ts`
**Steps**:
1. Create `src/adapters/types.ts` — define SourceAdapter interface, RawItem type, SourceType union, SourceConfig type, AdapterWithConfig type
2. Create `src/repositories/source-config-repository.ts` — implement findEnabled() and findAll() using Drizzle ORM against sourceConfigs table
3. Create `src/adapters/source-adapter-registry.ts` — implement register() and getEnabledAdapters() per Algorithm §5
4. Export from barrel files `src/adapters/index.ts` and update `src/repositories/index.ts`
5. Run: `npx vitest run src/adapters/source-adapter.test.ts src/repositories/source-config-repository.test.ts`
6. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage`
2. Check: line ≥ 90%, branch ≥ 80%
3. Record coverage output as evidence.

### Task 4: Refactor
1. Review naming consistency (SourceConfig type vs schema sourceConfigs)
2. Ensure logger usage matches Feature #4 patterns
3. Run full test suite: `npx vitest run`. All tests PASS.

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate='src/adapters/source-adapter-registry.ts,src/repositories/source-config-repository.ts,src/adapters/types.ts'`
2. Check: mutation score ≥ 80%
3. If below: improve assertions in tests targeting surviving mutants.

### Task 6: Create example
1. Create `examples/08-source-adapter-registry.ts`
2. Update `examples/README.md`
3. Run example to verify.

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions
  - VS-1 → SourceAdapterRegistry.register + getEnabledAdapters postconditions
  - VS-2 → getEnabledAdapters postcondition (only enabled)
  - VS-3 → SourceAdapter.fetch postcondition (RawItem fields)
- [x] All verification_steps traced to Test Inventory rows
  - VS-1 → A1, D1
  - VS-2 → A2
  - VS-3 → A3
- [x] Algorithm pseudocode covers all non-trivial methods (getEnabledAdapters)
- [x] Boundary table covers all algorithm parameters
- [x] Error handling table covers all Raises entries
- [x] Test Inventory negative ratio = 42% ≥ 40%
- [x] Every skipped section has explicit "N/A — [reason]"
