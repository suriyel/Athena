# Feature Detailed Design: get_news MCP tool (FR-003, FR-004) (Feature #19)

**Date**: 2026-03-22
**Feature**: #19 — get_news MCP tool (FR-003, FR-004)
**Priority**: high
**Dependencies**: #5 (DB schema), #15 (ParameterValidator), #16 (ContentRepository), #17 (QueryService)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.1
**SRS Reference**: FR-003, FR-004

## Context

The `get_news` MCP tool enables the OpenClaw Agent to query collected news entries and AI model vendor updates. It accepts optional `type`, `source`, `limit`, and `offset` parameters, validates them via `ParameterValidator`, delegates to `QueryService.getNews()`, and returns a structured `NewsResult` containing `NewsItem[]` with a total count.

## Design Alignment

The system design (§4.1) defines `get_news` as one of three MCP tools registered on `McpServerSetup`. The tool validates parameters via `ParameterValidator`, delegates to `QueryService.getNews()`, which calls `ContentRepository.findNews()`.

- **Key classes**: `createGetNewsHandler` (new factory function in `mcp-tools.ts`), `QueryService.getNews()` (new method), `ContentRepository.findNews()` (already exists), `ParameterValidator` (existing static methods)
- **Interaction flow**: Agent -> MCP Handler -> ParameterValidator -> QueryService.getNews() -> ContentRepository.findNews() -> PostgreSQL
- **Third-party deps**: `@modelcontextprotocol/sdk` (MCP server framework), `drizzle-orm` (DB queries)
- **Deviations**: None. Implementation follows system design §4.1 exactly.

## SRS Requirement

### FR-003: News Query

**Priority**: Must
**EARS**: When the Agent requests latest news via the `get_news` MCP tool, the system shall return structured news entries filtered by date, optionally filtered by source.
**Acceptance Criteria**:
- Given collected news exists, when Agent calls `get_news()`, then system returns top 10 news entries sorted by date descending, each containing: title, url, source, summary, date, tags
- Given `get_news(source="hackernews")`, then system returns only HackerNews entries
- Given `get_news(limit=5, offset=10)`, then system returns news entries 11-15
- Given no news has been collected, when Agent calls `get_news()`, then system returns an empty list `[]`
- Given `get_news(source="nonexistent_source")`, then the system returns an MCP error response: `"invalid parameter: unknown source 'nonexistent_source'"`
- Given `get_news(limit=-1)`, then the system returns an MCP error response: `"invalid parameter: limit must be a positive integer"`

### FR-004: Model Updates Query

**Priority**: Must
**EARS**: When the Agent requests model updates via the `get_news` MCP tool with type filter, the system shall return updates from AI model vendor official blogs.
**Acceptance Criteria**:
- Given model update entries exist, when Agent calls `get_news(type="model_updates")`, then system returns entries from model vendor blogs (OpenAI, Anthropic, Google, Meta) sorted by date descending
- Given `get_news(type="model_updates", source="openai")`, then system returns only OpenAI blog entries
- Given `get_news(type="model_updates", source="unknown_vendor")`, then the system returns an MCP error response: `"invalid parameter: unknown source 'unknown_vendor'"`
- Given `get_news(type="invalid_type")`, then the system returns an MCP error response: `"invalid parameter: unknown type 'invalid_type'"`

## Component Data-Flow Diagram

```mermaid
flowchart LR
    Agent["OpenClaw Agent"]:::ext --> Handler["createGetNewsHandler"]
    Handler -- "GetNewsParams" --> PV["ParameterValidator"]
    PV -- "validated params" --> Handler
    Handler -- "type?, source?, limit, offset" --> QS["QueryService.getNews()"]
    QS -- "type?, source?, limit, offset" --> CR["ContentRepository.findNews()"]
    CR -- "SQL query" --> DB[("PostgreSQL")]:::ext
    DB -- "rows" --> CR
    CR -- "ContentItem[]" --> QS
    QS -- "countNews(type?, source?)" --> CR
    CR -- "total: number" --> QS
    QS -- "NewsResult" --> Handler
    Handler -- "McpToolResponse" --> Agent

    classDef ext stroke-dasharray: 5 5
```

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `createGetNewsHandler` | `createGetNewsHandler(queryService: QueryService, validSources: string[], validTypes: string[]): (params: GetNewsParams) => Promise<McpToolResponse>` | `queryService` is initialized; `validSources` and `validTypes` are non-empty arrays | Returns a handler function that processes `get_news` requests | N/A (factory) |
| handler (returned) | `(params: GetNewsParams) => Promise<McpToolResponse>` | Params conform to `GetNewsParams` shape | Returns `McpToolResponse` with JSON-stringified `NewsResult` containing `items` array and `total` count | `Error("invalid parameter: limit must be a positive integer")` when limit <= 0 or non-integer; `Error("invalid parameter: offset must be a non-negative integer")` when offset < 0 or non-integer; `Error("invalid parameter: unknown source '...'")` when source not in validSources; `Error("invalid parameter: unknown type '...'")` when type not in validTypes |
| `QueryService.getNews` | `getNews(type: string \| undefined, source: string \| undefined, limit: number, offset: number): Promise<NewsResult>` | `limit > 0`, `offset >= 0`, type/source already validated or undefined | Returns `NewsResult` with `items: NewsItem[]` sorted by date desc, `total: number` reflecting the count matching the filter criteria | N/A (delegates to repository; repository errors propagate) |
| `ContentRepository.countNews` | `countNews(type: string \| undefined, source: string \| undefined): Promise<number>` | Valid type/source or undefined | Returns total count of matching news entries | N/A (DB errors propagate) |

**Design rationale**:
- `validSources` and `validTypes` are injected into the handler factory so sources can be loaded from the `source_configs` table at startup, not hardcoded
- `type` defaults to `undefined` (all news); valid types are `['news', 'model_updates']`
- `source` defaults to `undefined` (all sources); valid sources loaded from DB
- `limit` defaults to 10, `offset` defaults to 0 — matching `get_trending` pattern
- When `type='model_updates'`, `ContentRepository.findNews` filters to `MODEL_VENDOR_SOURCES` (openai, anthropic, google, meta)
- When `source` is provided with `type='model_updates'`, the source must be a valid model vendor source

## Internal Sequence Diagram

```mermaid
sequenceDiagram
    participant H as Handler (getNewsHandler)
    participant PV as ParameterValidator
    participant QS as QueryService
    participant CR as ContentRepository

    H->>H: Extract params (defaults: limit=10, offset=0)
    H->>PV: validatePagination(limit, offset)
    alt Invalid pagination
        PV-->>H: throw Error("invalid parameter: limit/offset...")
        H-->>H: Error propagates to MCP framework
    end
    opt type provided
        H->>PV: validateType(type, validTypes)
        alt Invalid type
            PV-->>H: throw Error("invalid parameter: unknown type '...'")
        end
    end
    opt source provided
        H->>PV: validateSource(source, validSources)
        alt Invalid source
            PV-->>H: throw Error("invalid parameter: unknown source '...'")
        end
    end
    H->>QS: getNews(type, source, limit, offset)
    QS->>CR: findNews(type, source, limit, offset)
    CR-->>QS: ContentItem[]
    QS->>CR: countNews(type, source)
    CR-->>QS: total
    QS-->>H: NewsResult {items, total}
    H->>H: JSON.stringify(result)
    H-->>H: McpToolResponse {content: [{type:'text', text: json}]}
```

## Algorithm / Core Logic

### Handler: getNewsHandler

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: receive params] --> B[Extract limit default=10, offset default=0]
    B --> C{limit/offset valid?}
    C -->|No| D[Throw: invalid parameter limit/offset]
    C -->|Yes| E{type provided?}
    E -->|Yes| F{type in validTypes?}
    F -->|No| G[Throw: unknown type]
    F -->|Yes| H{source provided?}
    E -->|No| H
    H -->|Yes| I{source in validSources?}
    I -->|No| J[Throw: unknown source]
    I -->|Yes| K[Call queryService.getNews]
    H -->|No| K
    K --> L[Return McpToolResponse with JSON result]
```

#### Pseudocode

```
FUNCTION getNewsHandler(params: GetNewsParams) -> McpToolResponse
  // Step 1: Apply defaults
  limit = params.limit ?? 10
  offset = params.offset ?? 0

  // Step 2: Validate pagination
  ParameterValidator.validatePagination(limit, offset)

  // Step 3: Validate type if provided
  IF params.type IS defined THEN
    ParameterValidator.validateType(params.type, validTypes)
  END IF

  // Step 4: Validate source if provided
  IF params.source IS defined THEN
    ParameterValidator.validateSource(params.source, validSources)
  END IF

  // Step 5: Delegate to QueryService
  result = AWAIT queryService.getNews(params.type, params.source, limit, offset)

  // Step 6: Return MCP response
  RETURN { content: [{ type: 'text', text: JSON.stringify(result) }] }
END
```

### QueryService.getNews

#### Pseudocode

```
FUNCTION getNews(type?: string, source?: string, limit: number, offset: number) -> NewsResult
  // Step 1: Query filtered news from repository
  rows = AWAIT contentRepo.findNews(type, source, limit, offset)

  // Step 2: Get total count
  total = AWAIT contentRepo.countNews(type, source)

  // Step 3: Map ContentItem[] to NewsItem[]
  items = rows.map(row => ({
    title: row.title,
    url: row.url,
    source: row.source,
    summary: row.summary,
    date: row.date,
    tags: row.tags ?? []
  }))

  RETURN { items, total }
END
```

### ContentRepository.countNews

#### Pseudocode

```
FUNCTION countNews(type?: string, source?: string) -> number
  // Step 1: Build conditions (mirrors findNews logic)
  conditions = []
  IF type == 'model_updates' THEN
    conditions.push(source IN MODEL_VENDOR_SOURCES)
  END IF
  IF source IS defined THEN
    conditions.push(source == source)
  END IF

  // Step 2: Execute count query
  IF conditions.length > 0 THEN
    result = SELECT count(*) FROM contents WHERE AND(conditions...)
  ELSE
    result = SELECT count(*) FROM contents
  END IF

  RETURN Number(result)
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `limit` | 1 (validated: positive integer) | No upper cap in v1 | Uses default 10 when undefined | limit=1 returns single item |
| `offset` | 0 (validated: non-negative integer) | No upper cap | Uses default 0 when undefined | offset=0 returns from start; offset beyond total returns [] |
| `type` | N/A | N/A | undefined = all news types | Must be in validTypes when provided |
| `source` | N/A | N/A | undefined = all sources | Must be in validSources when provided |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| `limit <= 0` or non-integer | `ParameterValidator.validatePagination` | `Error("invalid parameter: limit must be a positive integer")` | Caller corrects parameter |
| `offset < 0` or non-integer | `ParameterValidator.validatePagination` | `Error("invalid parameter: offset must be a non-negative integer")` | Caller corrects parameter |
| Unknown source | `ParameterValidator.validateSource` | `Error("invalid parameter: unknown source '<value>'")` | Caller uses valid source |
| Unknown type | `ParameterValidator.validateType` | `Error("invalid parameter: unknown type '<value>'")` | Caller uses valid type |
| No news entries found | `findNews` returns empty array | Returns `{ items: [], total: 0 }` | Normal empty result, no error |
| Database connection error | Exception from drizzle query | Error propagates to MCP framework | MCP framework returns error response to agent |

## State Diagram

N/A — stateless feature. The `get_news` tool is a pure query with no object lifecycle or state transitions.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T01 | happy path | VS-1, FR-003 AC-1 | 3 news entries in DB with different dates; call `getNewsHandler({})` | Returns 3 items sorted by date desc, each with title/url/source/summary/date/tags; total=3 | Missing field mapping or wrong sort order |
| T02 | happy path | VS-2, FR-004 AC-2 | 2 OpenAI entries + 1 Anthropic entry + 1 HackerNews entry; call `getNewsHandler({type:'model_updates', source:'openai'})` | Returns only 2 OpenAI entries; total=2 | Missing AND condition on type+source filter |
| T03 | happy path | FR-003 AC-2 | 3 HackerNews + 2 other entries; call `getNewsHandler({source:'hackernews'})` | Returns only 3 HackerNews entries; total=3 | Source filter not applied |
| T04 | happy path | FR-004 AC-1 | 2 OpenAI + 1 Google + 1 HackerNews entries; call `getNewsHandler({type:'model_updates'})` | Returns 3 model vendor entries (OpenAI+Google), excludes HackerNews; total=3 | model_updates type filter not restricting to vendor sources |
| T05 | happy path | FR-003 AC-3 | 20 news entries; call `getNewsHandler({limit:5, offset:10})` | Returns items 11-15; total=20 | Pagination not applied or off-by-one |
| T06 | happy path | FR-003 AC-4 | Empty DB; call `getNewsHandler({})` | Returns `{items: [], total: 0}` | Missing empty-result handling |
| T07 | error | VS-3, FR-003 AC-5, §IC Raises | call `getNewsHandler({source:'nonexistent_source'})` | Throws `Error("invalid parameter: unknown source 'nonexistent_source'")` | Missing source validation |
| T08 | error | VS-4, FR-004 AC-4, §IC Raises | call `getNewsHandler({type:'invalid_type'})` | Throws `Error("invalid parameter: unknown type 'invalid_type'")` | Missing type validation |
| T09 | error | FR-003 AC-6, §IC Raises | call `getNewsHandler({limit:-1})` | Throws `Error("invalid parameter: limit must be a positive integer")` | Missing pagination validation |
| T10 | error | §IC Raises | call `getNewsHandler({offset:-5})` | Throws `Error("invalid parameter: offset must be a non-negative integer")` | Missing offset validation |
| T11 | error | FR-004 AC-3, §IC Raises | call `getNewsHandler({type:'model_updates', source:'unknown_vendor'})` | Throws `Error("invalid parameter: unknown source 'unknown_vendor'")` | Source validation skipped when type is provided |
| T12 | boundary | §Algo boundary table | call `getNewsHandler({limit:1})` | Returns exactly 1 item; total reflects full count | Off-by-one in limit |
| T13 | boundary | §Algo boundary table | call `getNewsHandler({offset:9999})` with only 3 entries | Returns `{items: [], total: 3}` | Offset beyond total not handled |
| T14 | boundary | §Algo boundary table | call `getNewsHandler({})` with no params | limit defaults to 10, offset defaults to 0 | Defaults not applied |
| T15 | error | §Algo boundary table | call `getNewsHandler({limit:0})` | Throws `Error("invalid parameter: limit must be a positive integer")` | Zero not caught as non-positive |
| T16 | error | §Algo boundary table | call `getNewsHandler({limit:1.5})` | Throws `Error("invalid parameter: limit must be a positive integer")` | Non-integer float not caught |
| T17 | happy path | FR-003 AC-1 | News entry with null summary and null tags | Returns item with `summary: null`, `tags: []` | Null fields not handled in mapping |

**Negative test ratio**: 7 negative tests (T07-T11, T15-T16) out of 17 total = 41.2% >= 40% threshold.

## Tasks

### Task 1: Write failing tests
**Files**: `src/server/mcp-tools-get-news.test.ts`
**Steps**:
1. Create test file with imports for `createGetNewsHandler`, `QueryService`, `ParameterValidator`, and test types
2. Write test code for each row in Test Inventory (T01-T17):
   - Mock `QueryService.getNews()` to return controlled data
   - Test T01: 3 entries, verify sorted response shape and field presence
   - Test T02: type+source filter, verify only matching entries returned
   - Test T03: source-only filter
   - Test T04: type-only filter for model_updates
   - Test T05: pagination with limit=5, offset=10
   - Test T06: empty DB returns empty result
   - Test T07: unknown source throws expected error
   - Test T08: unknown type throws expected error
   - Test T09: limit=-1 throws expected error
   - Test T10: offset=-5 throws expected error
   - Test T11: model_updates + unknown_vendor throws expected error
   - Test T12: limit=1 boundary
   - Test T13: offset beyond total
   - Test T14: default params
   - Test T15: limit=0 throws
   - Test T16: limit=1.5 throws
   - Test T17: null fields in response mapping
3. Run: `npx vitest run src/server/mcp-tools-get-news.test.ts`
4. **Expected**: All tests FAIL (handler function does not exist yet)

### Task 2: Implement minimal code
**Files**: `src/server/mcp-tools.ts`, `src/services/query-service.ts`, `src/repositories/content-repository.ts`
**Steps**:
1. Add `NewsItem` and `NewsResult` interfaces to `src/services/query-service.ts`
2. Add `getNews(type, source, limit, offset): Promise<NewsResult>` method to `QueryService` — per Algorithm §5 pseudocode: call `contentRepo.findNews()`, call `contentRepo.countNews()`, map rows to `NewsItem[]`, return `{items, total}`
3. Add `countNews(type, source): Promise<number>` method to `ContentRepository` — per Algorithm §5 pseudocode: build conditions mirroring `findNews`, execute count query
4. Add `GetNewsParams` interface and `createGetNewsHandler` factory function to `src/server/mcp-tools.ts` — per Algorithm §5 pseudocode: extract params with defaults, validate pagination/type/source, delegate to `queryService.getNews()`, return JSON response
5. Run: `npx vitest run src/server/mcp-tools-get-news.test.ts`
6. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/server/mcp-tools-get-news.test.ts src/services/query-service.ts src/repositories/content-repository.ts`
2. Check thresholds: line >= 90%, branch >= 80%. If below: return to Task 1.
3. Record coverage output as evidence.

### Task 4: Refactor
1. Extract shared response-building logic if `createGetNewsHandler` and `createGetTrendingHandler` share patterns
2. Ensure consistent naming between `NewsItem` fields and `ContentItem` fields
3. Run full test suite: `npx vitest run`. All tests PASS.

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate 'src/server/mcp-tools.ts,src/services/query-service.ts,src/repositories/content-repository.ts'`
2. Check threshold: mutation score >= 80%. If below: improve assertions.
3. Record mutation output as evidence.

### Task 6: Create example
1. Create `examples/03-get-news.ts` — demonstrates calling `get_news` with various parameter combinations
2. Update `examples/README.md` with get_news example entry
3. Run example to verify.

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions
- [x] All verification_steps traced to Test Inventory rows (VS-1->T01, VS-2->T02, VS-3->T07, VS-4->T08)
- [x] Algorithm pseudocode covers all non-trivial methods (handler, getNews, countNews)
- [x] Boundary table covers all algorithm parameters (limit, offset, type, source)
- [x] Error handling table covers all Raises entries (limit, offset, source, type, empty, DB error)
- [x] Test Inventory negative ratio >= 40% (41.2%)
- [x] Every skipped section has explicit "N/A — [reason]" (State Diagram: stateless feature)
