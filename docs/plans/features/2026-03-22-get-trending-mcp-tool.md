# Feature Detailed Design: get_trending MCP tool (FR-002) (Feature #18)

**Date**: 2026-03-22
**Feature**: #18 — get_trending MCP tool (FR-002)
**Priority**: high
**Dependencies**: Feature #6 (TrendingRepository), #15 (McpServerSetup), #16 (ParameterValidator), #17 (QueryService)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.1
**SRS Reference**: FR-002

## Context

This feature registers the `get_trending` MCP tool with the MCP server and adds a `getTrending()` method to QueryService. The tool validates pagination parameters via ParameterValidator, delegates to `QueryService.getTrending()`, which fetches trending data from TrendingRepository and enriches each item with content details (name, description, topics) from ContentRepository.

## Design Alignment

### System Design § 4.1 — MCP Server + Query Engine

**Class diagram excerpt** (from § 4.1.2):

```mermaid
classDiagram
    class McpServerSetup {
        -server: McpServer
        -transport: NodeStreamableHTTPServerTransport
        +registerTools(): void
        +start(port: number): void
    }

    class QueryService {
        -contentRepo: ContentRepository
        -trendingRepo: TrendingRepository
        -embeddingService: EmbeddingService
        +searchContext(query, limit, offset): Promise~SearchResult~
        +getTrending(limit, offset): Promise~TrendingResult~
    }

    class TrendingRepository {
        -db: DrizzleInstance
        +findTrending(limit, offset): Promise~TrendingItem[]~
    }

    class ContentRepository {
        -db: DrizzleInstance
        +findByUrl(url): Promise~ContentItem | null~
    }

    class ParameterValidator {
        +validatePagination(limit, offset): void
    }

    McpServerSetup --> QueryService : delegates
    McpServerSetup --> ParameterValidator : validates
    QueryService --> ContentRepository : queries
    QueryService --> TrendingRepository : queries
```

- **Key classes**: QueryService (add `getTrending` method, extend constructor to accept TrendingRepository), McpServerSetup (register `get_trending` tool), ParameterValidator (reuse `validatePagination`)
- **Interaction flow**: Agent → MCP tool handler → ParameterValidator.validatePagination → QueryService.getTrending → TrendingRepository.findTrending → ContentRepository.findByUrl (per item) → enriched result
- **Third-party deps**: `@modelcontextprotocol/sdk` (MCP tool registration via `mcpServer.tool()`), `zod` (MCP tool input schema)
- **Deviations**: None. Design note § 4.1.4 says "get_trending joins contents with star_history"; implementation achieves this via QueryService enrichment rather than a SQL join, keeping repository responsibilities separate.

## SRS Requirement

### FR-002: GitHub Trending Projects Query

**Priority**: Must
**EARS**: When the Agent requests trending projects via the `get_trending` MCP tool, the system shall return repositories ranked by weekly star growth rate.
**Acceptance Criteria**:
- AC-1: Given a request for trending projects, when Agent calls `get_trending()`, then system returns top 10 repositories each containing: repo name, owner, description, stars count, weekly star growth count, category (GitHub topics), and repository URL
- AC-2: Given `get_trending(limit=5)`, then system returns exactly 5 repositories
- AC-3: Given `get_trending(offset=10, limit=10)`, then system returns repositories 11-20
- AC-4: Given GitHub data has not been collected yet (empty database), when Agent calls `get_trending()`, then system returns an empty list `[]`
- AC-5: Given `get_trending(limit=-1)`, then the system returns an MCP error response: `"invalid parameter: limit must be a positive integer"`
- AC-6: Given `get_trending(offset=-5)`, then the system returns an MCP error response: `"invalid parameter: offset must be a non-negative integer"`

**Related NFR**: NFR-003 (Modules independently testable — QueryService must be testable in isolation with mocked repositories)

## Component Data-Flow Diagram

```mermaid
flowchart LR
    subgraph MCP["MCP Tool Handler (get_trending)"]
        A["Input: {limit?, offset?}"]
        B["ParameterValidator"]
        C["QueryService.getTrending()"]
    end

    subgraph Repos["Repositories (external deps)"]
        direction TB
        D["TrendingRepository"]:::ext
        E["ContentRepository"]:::ext
    end

    A -- "limit: number, offset: number" --> B
    B -- "validated limit, offset" --> C
    C -- "findTrending(limit, offset)" --> D
    D -- "TrendingItem[]" --> C
    C -- "findByUrl(repoUrl) per item" --> E
    E -- "ContentItem | null" --> C
    C -- "TrendingResult" --> F["MCP Tool Response"]

    classDef ext stroke-dasharray: 5 5
```

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `getTrending` | `QueryService.getTrending(limit: number, offset: number): Promise<TrendingResult>` | `limit > 0`, `offset >= 0`, both integers (enforced by caller) | Returns `{results: TrendingResultItem[], total: number}` where each item has `name`, `description`, `url`, `stars`, `weeklyGrowth`, `topics`; results ordered by weeklyGrowth desc; `results.length <= limit` | N/A — does not throw; returns empty results if no data |
| `get_trending` (MCP tool) | MCP tool `get_trending({limit?: number, offset?: number})` | Agent sends valid MCP tool call | On success: returns `{results: TrendingResultItem[], total: number}`. On validation error: returns MCP error with descriptive message. Default `limit=10`, `offset=0` | `Error("invalid parameter: limit must be a positive integer")` when limit <= 0 or non-integer; `Error("invalid parameter: offset must be a non-negative integer")` when offset < 0 or non-integer |

**Verification step traceability**:
- VS-1 ("returns top 10 repos each with name, description, url, stars, weeklyGrowth, and topics") → `getTrending` postcondition (result shape + fields) + MCP tool default limit=10
- VS-2 ("MCP error 'invalid parameter: limit must be a positive integer'") → MCP tool Raises (limit validation)
- VS-3 ("returns {results: [], total: 0}") → `getTrending` postcondition (empty results when no data)

**Design rationale**:
- Default `limit=10` matches FR-002 AC-1 "top 10 repositories"
- Default `offset=0` standard pagination starting point
- `getTrending` does not throw on empty data — returns `{results: [], total: 0}` per AC-4
- Enrichment via `ContentRepository.findByUrl()` per item: if a content record is not found for a trending repo URL, that item is still included with fallback values (name extracted from URL, null description/topics) so trending data is never silently dropped

## Internal Sequence Diagram

```mermaid
sequenceDiagram
    participant Agent as OpenClaw Agent
    participant Tool as MCP get_trending handler
    participant Val as ParameterValidator
    participant QS as QueryService
    participant TR as TrendingRepository
    participant CR as ContentRepository

    Agent->>Tool: get_trending({limit?, offset?})
    Tool->>Tool: Apply defaults (limit=10, offset=0)
    Tool->>Val: validatePagination(limit, offset)
    alt Invalid params
        Val-->>Tool: throw Error("invalid parameter: ...")
        Tool-->>Agent: MCP Error Response
    end
    Tool->>QS: getTrending(limit, offset)
    QS->>TR: findTrending(limit, offset)
    TR-->>QS: TrendingItem[]
    alt Empty trending list
        QS-->>Tool: {results: [], total: 0}
        Tool-->>Agent: Tool Result {results: [], total: 0}
    end
    loop For each TrendingItem
        QS->>CR: findByUrl(item.repoUrl)
        CR-->>QS: ContentItem | null
    end
    QS-->>Tool: {results: TrendingResultItem[], total}
    Tool-->>Agent: Tool Result
```

## Algorithm / Core Logic

### QueryService.getTrending

#### Flow Diagram

```mermaid
flowchart TD
    A["Start: getTrending(limit, offset)"] --> B["Call trendingRepo.findTrending(limit, offset)"]
    B --> C{trendingItems.length === 0?}
    C -->|Yes| D["Return {results: [], total: 0}"]
    C -->|No| E["For each trendingItem: call contentRepo.findByUrl(repoUrl)"]
    E --> F{contentItem found?}
    F -->|Yes| G["Build TrendingResultItem from contentItem + trendingItem"]
    F -->|No| H["Build TrendingResultItem with fallback: extractNameFromUrl(repoUrl), null description, empty topics"]
    G --> I["Collect into results array"]
    H --> I
    I --> J["Compute total = results.length (same page; no separate count query needed for trending)"]
    J --> K["Return {results, total}"]
```

#### Pseudocode

```
FUNCTION getTrending(limit: number, offset: number) -> TrendingResult
  // Step 1: Fetch trending items from repository
  trendingItems = AWAIT trendingRepo.findTrending(limit, offset)

  // Step 2: Early return for empty
  IF trendingItems.length === 0 THEN
    RETURN { results: [], total: 0 }
  END IF

  // Step 3: Enrich each trending item with content details
  results = []
  FOR EACH item IN trendingItems
    content = AWAIT contentRepo.findByUrl(item.repoUrl)
    IF content IS NOT NULL THEN
      results.PUSH({
        name: content.title,
        description: content.summary ?? content.content.substring(0, 200),
        url: item.repoUrl,
        stars: item.latestStars,
        weeklyGrowth: item.weeklyGrowth,
        topics: content.tags ?? []
      })
    ELSE
      // Fallback: extract name from URL pattern "https://github.com/owner/repo"
      name = extractNameFromUrl(item.repoUrl)
      results.PUSH({
        name: name,
        description: null,
        url: item.repoUrl,
        stars: item.latestStars,
        weeklyGrowth: item.weeklyGrowth,
        topics: []
      })
    END IF
  END FOR

  // Step 4: total counts all items at this page
  total = results.length
  RETURN { results, total }
END
```

```
FUNCTION extractNameFromUrl(repoUrl: string) -> string
  // Extract "owner/repo" from "https://github.com/owner/repo"
  parts = repoUrl.split('/')
  IF parts.length >= 5 THEN
    RETURN parts[3] + '/' + parts[4]
  ELSE
    RETURN repoUrl
  END IF
END
```

### MCP Tool Handler (get_trending)

> Delegates to ParameterValidator + QueryService — see Features #16 and #17 for validator/service internals. Handler logic is: apply defaults → validate → delegate → return.

#### Pseudocode

```
MCP_TOOL "get_trending"
  SCHEMA: { limit?: z.number().optional(), offset?: z.number().optional() }

  HANDLER(params):
    limit = params.limit ?? 10
    offset = params.offset ?? 0
    ParameterValidator.validatePagination(limit, offset)  // throws on invalid
    result = AWAIT queryService.getTrending(limit, offset)
    RETURN { content: [{ type: "text", text: JSON.stringify(result) }] }
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `limit` | 1 (valid) | No upper bound enforced in v1 | undefined → default 10 | 0 → error; 1 → returns single item; -1 → error |
| `offset` | 0 (valid) | No upper bound enforced in v1 | undefined → default 0 | -1 → error; 0 → first page; very large → empty results |
| `repoUrl` (internal) | N/A | N/A | Empty string → extractNameFromUrl returns "" | Malformed URL → extractNameFromUrl returns full string |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| `limit` is non-positive or non-integer | `ParameterValidator.validatePagination` throws | MCP error: `"invalid parameter: limit must be a positive integer"` | Agent corrects parameter |
| `offset` is negative or non-integer | `ParameterValidator.validatePagination` throws | MCP error: `"invalid parameter: offset must be a non-negative integer"` | Agent corrects parameter |
| No trending data in database | `trendingItems.length === 0` | Return `{results: [], total: 0}` — not an error | Agent handles empty result |
| Content not found for trending URL | `contentRepo.findByUrl()` returns `null` | Fallback values: name from URL, null description, empty topics | Graceful degradation — item still included |
| Database connection failure | Exception propagates from repository call | MCP error (unhandled exception becomes MCP internal error) | Agent retries or reports failure |

## State Diagram

> N/A — stateless feature. The `get_trending` tool is a pure query: no object lifecycle, no state transitions.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T1 | happy path | VS-1, FR-002 AC-1 | TrendingRepo returns 3 items; ContentRepo returns matching ContentItem for each | `{results: [{name: "owner/repo1", description: "A tool...", url: "https://github.com/owner/repo1", stars: 1500, weeklyGrowth: 200, topics: ["typescript", "cli"]}, ...], total: 3}` | Missing field mapping or wrong field names |
| T2 | happy path | FR-002 AC-2 | Call getTrending(limit=5, offset=0); TrendingRepo returns 5 items | `results.length === 5` | Ignoring limit parameter |
| T3 | happy path | FR-002 AC-3 | Call getTrending(limit=10, offset=10); TrendingRepo returns items 11-20 | TrendingRepo.findTrending called with (10, 10) | Offset not passed through |
| T4 | happy path | VS-1 | MCP tool get_trending() called with no params | Defaults applied: getTrending called with (10, 0) | Missing defaults |
| T5 | error | VS-2, FR-002 AC-5, §Interface Contract Raises | MCP tool get_trending({limit: -1}) | MCP error: `"invalid parameter: limit must be a positive integer"` | Missing validation before delegation |
| T6 | error | FR-002 AC-6, §Interface Contract Raises | MCP tool get_trending({offset: -5}) | MCP error: `"invalid parameter: offset must be a non-negative integer"` | Missing offset validation |
| T7 | error | §Interface Contract Raises | MCP tool get_trending({limit: 0}) | MCP error: `"invalid parameter: limit must be a positive integer"` | Off-by-one: allowing 0 as valid limit |
| T8 | error | §Interface Contract Raises | MCP tool get_trending({limit: 1.5}) | MCP error: `"invalid parameter: limit must be a positive integer"` | Accepting float as valid integer |
| T9 | boundary | VS-3, FR-002 AC-4, §Algorithm boundary | TrendingRepo returns [] (empty DB) | `{results: [], total: 0}` | Not handling empty results |
| T10 | boundary | §Algorithm boundary | TrendingRepo returns 1 item; ContentRepo returns null for that URL | Result includes item with fallback name from URL, null description, empty topics | Skipping items without content record |
| T11 | boundary | §Algorithm boundary | limit=1, TrendingRepo returns 1 item | `results.length === 1, total === 1` | Boundary at minimum valid limit |
| T12 | boundary | §Algorithm boundary | offset very large (9999), TrendingRepo returns [] | `{results: [], total: 0}` | Crash on large offset with no results |
| T13 | error | §Error handling | TrendingRepo.findTrending throws DB error | Error propagates; MCP returns error response | Swallowing exceptions silently |
| T14 | happy path | VS-1 | Content has null tags; enrichment should map to empty topics array | `topics: []` for that item | Null tags not converted to empty array |
| T15 | boundary | §Algorithm boundary | repoUrl = "https://github.com/owner/repo" | extractNameFromUrl returns "owner/repo" | Wrong URL parsing logic |
| T16 | boundary | §Algorithm boundary | repoUrl = "malformed-url" | extractNameFromUrl returns "malformed-url" (full string) | Crash on malformed URL |

**Negative test ratio**: 8 negative (T5, T6, T7, T8, T9, T10, T12, T13) / 16 total = **50%** >= 40% threshold

## Tasks

### Task 1: Write failing tests
**Files**: `src/services/__tests__/query-service-get-trending.test.ts`, `src/server/__tests__/mcp-get-trending-tool.test.ts`
**Steps**:
1. Create test file `src/services/__tests__/query-service-get-trending.test.ts` with imports for QueryService, mock TrendingRepository, mock ContentRepository, mock EmbeddingService
2. Write unit tests for QueryService.getTrending:
   - Test T1: happy path — 3 trending items with content, verify all fields
   - Test T2: limit=5 returns 5 items
   - Test T3: offset=10 passed through to repo
   - Test T9: empty trending list → {results: [], total: 0}
   - Test T10: content not found → fallback values
   - Test T11: limit=1 boundary
   - Test T12: large offset, empty result
   - Test T13: repo throws → error propagates
   - Test T14: null tags → empty topics array
   - Test T15: extractNameFromUrl with valid URL
   - Test T16: extractNameFromUrl with malformed URL
3. Create test file `src/server/__tests__/mcp-get-trending-tool.test.ts` for MCP tool registration tests:
   - Test T4: no params → defaults (10, 0)
   - Test T5: limit=-1 → MCP error
   - Test T6: offset=-5 → MCP error
   - Test T7: limit=0 → MCP error
   - Test T8: limit=1.5 → MCP error
4. Run: `npx vitest run src/services/__tests__/query-service-get-trending.test.ts src/server/__tests__/mcp-get-trending-tool.test.ts`
5. **Expected**: All tests FAIL (getTrending method and tool registration do not exist yet)

### Task 2: Implement minimal code
**Files**: `src/services/query-service.ts`, `src/server/mcp-server-setup.ts`
**Steps**:
1. In `src/services/query-service.ts`:
   - Add `TrendingRepository` import and `trendingRepo` field to QueryService
   - Extend constructor to accept `trendingRepo: TrendingRepository` as third parameter
   - Add `TrendingResultItem` and `TrendingResult` interfaces
   - Add `extractNameFromUrl()` helper function
   - Implement `getTrending(limit, offset)` per Algorithm §5 pseudocode
2. In `src/server/mcp-server-setup.ts` (or a new tool registration module):
   - Add `registerGetTrendingTool(mcpServer, queryService)` function
   - Register `get_trending` tool with zod schema `{limit?: z.number().optional(), offset?: z.number().optional()}`
   - Handler: apply defaults → ParameterValidator.validatePagination → queryService.getTrending → return JSON
3. Run: `npx vitest run src/services/__tests__/query-service-get-trending.test.ts src/server/__tests__/mcp-get-trending-tool.test.ts`
4. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/services/__tests__/query-service-get-trending.test.ts src/server/__tests__/mcp-get-trending-tool.test.ts`
2. Check thresholds: line >= 90%, branch >= 80%. If below: return to Task 1.
3. Record coverage output as evidence.

### Task 4: Refactor
1. Review QueryService for:
   - Extract enrichment loop into a private `enrichTrendingItems` method if body is complex
   - Ensure consistent naming (TrendingResultItem fields match FR-002 spec exactly)
2. Run full test suite: `npx vitest run`. All tests PASS.

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate 'src/services/query-service.ts,src/server/mcp-server-setup.ts'`
2. Check threshold: mutation score >= 80%. If below: improve assertions in Task 1 tests.
3. Record mutation output as evidence.

### Task 6: Create example
1. Create `examples/18-get-trending-tool.ts` — standalone script showing how to call get_trending via MCP client
2. Update `examples/README.md` with entry for example 18
3. Run example to verify.

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1→getTrending postcondition, VS-2→MCP tool Raises, VS-3→getTrending postcondition empty case)
- [x] All verification_steps traced to Test Inventory rows (VS-1→T1/T4/T14, VS-2→T5, VS-3→T9)
- [x] Algorithm pseudocode covers all non-trivial methods (getTrending, extractNameFromUrl, MCP handler)
- [x] Boundary table covers all algorithm parameters (limit, offset, repoUrl)
- [x] Error handling table covers all Raises entries (invalid limit, invalid offset, empty DB, missing content, DB failure)
- [x] Test Inventory negative ratio >= 40% (50%)
- [x] Every skipped section has explicit "N/A — [reason]" (State Diagram: stateless feature)
