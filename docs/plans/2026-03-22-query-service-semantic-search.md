# Feature Detailed Design: QueryService + semantic search (Feature #17)

**Date**: 2026-03-22
**Feature**: #17 — QueryService + semantic search (FR-001, FR-010)
**Priority**: high
**Dependencies**: #5 ContentRepository, #7 EmbeddingService, #15 MCP Server setup, #16 Parameter validation
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.1
**SRS Reference**: FR-001, FR-010

## Context

QueryService is the business logic layer that bridges MCP tools to data repositories. For the `searchContext` method, it generates a query embedding via EmbeddingService, performs cosine similarity search via ContentRepository, and returns ranked results with a total count.

## Design Alignment

- **Key classes**: `QueryService` (new) — `searchContext(query, limit, offset)` method
- **Interaction flow**: MCP handler → QueryService.searchContext → EmbeddingService.generateEmbedding → ContentRepository.semanticSearch + countByQuery → return {results, total}
- **Third-party deps**: None new (EmbeddingService and ContentRepository already exist)
- **Deviations**: None

## SRS Requirement

### FR-001: Unified Semantic Search

**Priority**: Must
**EARS**: When the Agent submits a text query via the `search_context` MCP tool, the system shall return the top N most semantically relevant results across all data sources, ranked by embedding cosine similarity.
**Acceptance Criteria**:
- Given query="AI coding tools" and default limit, when Agent calls `search_context(query="AI coding tools")`, then system returns top 10 results sorted by cosine similarity descending
- Given query="AI coding tools" and limit=5, when Agent calls `search_context(query="AI coding tools", limit=5)`, then system returns exactly 5 results
- Given query="xyznonexistent12345", when Agent calls `search_context`, then system returns an empty list `[]`
- Given query with pagination parameters, when Agent calls `search_context(query="AI", offset=10, limit=10)`, then system returns results 11-20
- Given `search_context(query="AI", limit=-1)`, then the system returns an MCP error response: `"invalid parameter: limit must be a positive integer"`
- Given `search_context(query="AI", offset=-1)`, then the system returns an MCP error response: `"invalid parameter: offset must be a non-negative integer"`
- Given `search_context(query="")`, then the system returns an MCP error response: `"invalid parameter: query must be a non-empty string"`

### FR-010: Semantic Search Engine

**Priority**: Must
**EARS**: When semantic search is requested (by FR-001), the system shall retrieve results using cosine similarity search on stored embeddings.
**Acceptance Criteria**:
- Given a query text, when FR-001 invokes semantic search, then the system generates an embedding for the query text and performs a cosine similarity search against stored embeddings
- Given the query embedding is generated, when search executes, then results are returned in descending order of cosine similarity
- Given the embedding service is unavailable for query embedding, then the system returns an error response indicating "embedding service unavailable"

## Component Data-Flow Diagram

```mermaid
flowchart LR
    subgraph QueryService
        SC[searchContext]
    end

    ES["EmbeddingService<br/>(dependency)"]:::ext
    CR["ContentRepository<br/>(dependency)"]:::ext

    Input["query: string,<br/>limit: number,<br/>offset: number"] --> SC
    SC -->|"text: string"| ES
    ES -->|"number[]"| SC
    SC -->|"embedding: number[],<br/>limit, offset"| CR
    CR -->|"ContentItemWithSimilarity[]"| SC
    SC -->|"embedding: number[]"| CR2["ContentRepository.countByQuery"]:::ext
    CR2 -->|"total: number"| SC
    SC --> Output["SearchResult<br/>{results, total}"]

    classDef ext stroke-dasharray: 5 5;
```

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `searchContext` | `searchContext(query: string, limit: number, offset: number): Promise<SearchResult>` | `query` is a non-empty string; `limit` > 0 integer; `offset` >= 0 integer | Returns `{results: SearchResultItem[], total: number}` where results are sorted by cosine similarity descending; `results.length <= limit`; each result has title, url, source, summary, date, category, tags, similarity | `EmbeddingUnavailableError` when embedding service is down or errors |

**SearchResult type**:
```typescript
interface SearchResultItem {
  title: string;
  url: string;
  source: string;
  summary: string | null;
  date: Date;
  category: string | null;
  tags: string[] | null;
  similarity: number;
}

interface SearchResult {
  results: SearchResultItem[];
  total: number;
}
```

**Design rationale**:
- Parameter validation (query, limit, offset) is handled by the MCP layer (ParameterValidator, Feature #16), not by QueryService itself — QueryService trusts validated input
- `total` counts all contents with embeddings (not filtered by similarity threshold) — matches design note "no query caching in v1"
- Results are mapped from `ContentItemWithSimilarity` to `SearchResultItem` to avoid leaking repository internals (embedding vectors, full content text)

## Internal Sequence Diagram

> N/A — single-class implementation with one public method that delegates to two injected dependencies. Error paths documented in Algorithm error handling table.

## Algorithm / Core Logic

### searchContext

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: searchContext called] --> B[Call embeddingService.generateEmbedding query]
    B --> C{Embedding succeeded?}
    C -->|No| D[Throw EmbeddingUnavailableError]
    C -->|Yes| E[Call contentRepo.semanticSearch embedding limit offset]
    E --> F[Call contentRepo.countByQuery embedding]
    F --> G[Map ContentItemWithSimilarity to SearchResultItem]
    G --> H[Return SearchResult results total]
```

#### Pseudocode

```
FUNCTION searchContext(query: string, limit: number, offset: number) -> SearchResult
  // Step 1: Generate query embedding
  queryEmbedding = embeddingService.generateEmbedding(query)
  // EmbeddingUnavailableError propagates if service fails

  // Step 2: Perform semantic search
  rows = contentRepo.semanticSearch(queryEmbedding, limit, offset)

  // Step 3: Get total count of searchable items
  total = contentRepo.countByQuery(queryEmbedding)

  // Step 4: Map repository items to result DTOs
  results = rows.map(row => {
    title: row.title,
    url: row.url,
    source: row.source,
    summary: row.summary,
    date: row.date,
    category: row.category,
    tags: row.tags,
    similarity: row.similarity
  })

  RETURN { results, total }
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `query` | 1 char | unlimited (truncated by EmbeddingService at 32768 chars) | Rejected by ParameterValidator before reaching QueryService | min=1 char: valid, generates embedding |
| `limit` | 1 | unlimited (practical: DB row count) | Rejected by ParameterValidator | limit=1: returns at most 1 result |
| `offset` | 0 | unlimited (practical: DB row count) | Rejected by ParameterValidator | offset=0: start from first result; offset > total: returns empty results |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Embedding service unavailable | `generateEmbedding` throws `EmbeddingUnavailableError` | Propagate `EmbeddingUnavailableError` with message "embedding service unavailable" | MCP layer catches and returns error response to agent |
| No contents with embeddings | `semanticSearch` returns `[]`, `countByQuery` returns `0` | Return `{results: [], total: 0}` | Normal empty result — no error |
| DB connection error | Repository methods throw | Propagate error | MCP layer catches and returns error response |

## State Diagram

> N/A — stateless feature. QueryService holds no mutable state; each `searchContext` call is independent.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A | happy path | VS-1, FR-001 AC-1 | 10 stored contents with embeddings; embeddingService.generateEmbedding returns mock vector; contentRepo.semanticSearch returns 5 items sorted by similarity desc; contentRepo.countByQuery returns 10; call searchContext("AI tools", 5, 0) | {results: 5 SearchResultItems sorted by similarity desc with title/url/source/summary/date/category/tags/similarity, total: 10} | Wrong: not mapping fields or losing sort order |
| B | happy path | VS-1, FR-001 AC-2 | Same setup; call searchContext("AI tools", 5, 0) | results.length === 5, each result has all required fields | Wrong: returning more than limit items |
| C | happy path | VS-2, FR-001 AC-3 | embeddingService returns vector; contentRepo.semanticSearch returns []; countByQuery returns 0; call searchContext("xyznonexistent12345", 10, 0) | {results: [], total: 0} | Wrong: throwing error instead of returning empty |
| D | error | VS-3, FR-010 AC-3 | embeddingService.generateEmbedding throws EmbeddingUnavailableError("embedding service unavailable"); call searchContext("AI tools", 10, 0) | Throws EmbeddingUnavailableError with message containing "embedding service unavailable" | Wrong: swallowing error or returning empty instead of throwing |
| E | happy path | FR-001 AC-4 | contentRepo.semanticSearch called with (vector, 10, 10); returns items 11-20; call searchContext("AI", 10, 10) | offset=10 passed through to repo; results reflect items 11-20 | Wrong: ignoring offset parameter |
| F | boundary | §Algorithm boundary | contentRepo.semanticSearch returns []; countByQuery returns 5; call searchContext("AI", 10, 100) | {results: [], total: 5} — offset beyond results | Wrong: throwing when offset exceeds total |
| G | happy path | FR-010 AC-1 | call searchContext("AI tools", 5, 0) | embeddingService.generateEmbedding called with "AI tools" exactly once | Wrong: not generating embedding or calling with wrong text |
| H | boundary | §Interface Contract | contentRepo.semanticSearch returns 1 item; countByQuery returns 1; call searchContext("x", 1, 0) | {results: [1 item], total: 1} — minimal valid call | Wrong: off-by-one on limit=1 |
| I | error | §Error handling DB | contentRepo.semanticSearch throws Error("DB connection failed"); call searchContext("AI", 10, 0) | Error propagates to caller | Wrong: catching and swallowing DB errors |
| J | happy path | §Interface Contract mapping | searchContext returns items; verify each item has ONLY: title, url, source, summary, date, category, tags, similarity (no embedding, content, id, etc.) | Result items exclude repository-internal fields | Wrong: leaking embedding vectors or full content |

**Negative ratio**: 4 negative (D, F, H-boundary, I) / 10 total = 40% ✓

## Tasks

### Task 1: Write failing tests
**Files**: `src/services/query-service.test.ts`
**Steps**:
1. Create test file with imports for `QueryService`, mock `EmbeddingService` and `ContentRepository`
2. Write tests for each row A-J in Test Inventory:
   - Test A: searchContext returns ranked results with correct fields
   - Test B: results.length respects limit
   - Test C: empty results for no match
   - Test D: throws EmbeddingUnavailableError when embedding service fails
   - Test E: offset passed through to repository
   - Test F: offset beyond total returns empty results
   - Test G: generateEmbedding called with query text
   - Test H: limit=1 returns exactly 1 result
   - Test I: DB error propagates
   - Test J: result items only contain SearchResultItem fields
3. Run: `npx vitest run src/services/query-service.test.ts`
4. **Expected**: All tests FAIL (QueryService doesn't exist yet)

### Task 2: Implement minimal code
**Files**: `src/services/query-service.ts`
**Steps**:
1. Define `SearchResultItem` and `SearchResult` interfaces per Interface Contract
2. Implement `QueryService` class with constructor accepting `ContentRepository`, `EmbeddingService`
3. Implement `searchContext` per Algorithm pseudocode:
   - Call `embeddingService.generateEmbedding(query)` — let errors propagate
   - Call `contentRepo.semanticSearch(embedding, limit, offset)`
   - Call `contentRepo.countByQuery(embedding)`
   - Map results to `SearchResultItem` (exclude internal fields)
   - Return `{results, total}`
4. Run: `npx vitest run src/services/query-service.test.ts`
5. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage`
2. Check line >= 90%, branch >= 80% for `src/services/query-service.ts`
3. Record coverage output as evidence.

### Task 4: Refactor
1. Review QueryService for naming clarity, unnecessary complexity
2. Run full test suite: `npx vitest run`. All tests PASS.

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate='src/services/query-service.ts'`
2. Check mutation score >= 80%. If below: add targeted assertions.
3. Record mutation output as evidence.

### Task 6: Create example
1. Create `examples/07-query-service-search.ts`
2. Update `examples/README.md`
3. Run example to verify.

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions
- [x] All verification_steps traced to Test Inventory rows (VS-1→A,B; VS-2→C; VS-3→D)
- [x] Algorithm pseudocode covers all non-trivial methods (searchContext)
- [x] Boundary table covers all algorithm parameters (query, limit, offset)
- [x] Error handling table covers all Raises entries (EmbeddingUnavailableError, empty results, DB error)
- [x] Test Inventory negative ratio >= 40% (4/10 = 40%)
- [x] Every skipped section has explicit "N/A — [reason]"
