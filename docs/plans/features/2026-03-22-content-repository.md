# Feature Detailed Design: ContentRepository (CRUD + vector search) (Feature #5)

**Date**: 2026-03-22
**Feature**: #5 — ContentRepository (CRUD + vector search)
**Priority**: high
**Dependencies**: #2 (DB schema), #3 (Config), #4 (Logger)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.1, § 4.2
**SRS Reference**: FR-001 (semantic search), FR-006 (URL dedup), FR-003/FR-004 (news query)

## Context

ContentRepository provides the data access layer for the `contents` table, supporting CRUD operations and pgvector-based semantic search. It is consumed by QueryService (search, news) and PipelineService (insert, dedup), making it foundational to both query and collection paths.

## Design Alignment

**Key classes**: `ContentRepository` with methods `insert`, `findByUrl`, `semanticSearch`, `findBySource`, `findNews`, `countByQuery`
**Interaction flow**: QueryService → ContentRepository → PostgreSQL (for queries); PipelineService → ContentRepository (for inserts and URL dedup checks)
**Third-party deps**: `drizzle-orm` (ORM), `pg` (PostgreSQL driver), pgvector extension (cosine distance operator `<=>`)
**Deviations**: None

From design § 4.1.2 class diagram:
```
class ContentRepository {
    -db: DrizzleInstance
    +semanticSearch(embedding: number[], limit: number, offset: number): Promise~ContentItem[]~
    +findBySource(source: string, limit: number, offset: number): Promise~ContentItem[]~
    +findNews(type: string, source: string, limit: number, offset: number): Promise~ContentItem[]~
    +insert(item: NormalizedItem): Promise~void~
    +findByUrl(url: string): Promise~ContentItem | null~
    +countByQuery(embedding: number[]): Promise~number~
}
```

From design § 4.1.3 sequence diagram, the key SQL pattern for semantic search:
```sql
SELECT ... ORDER BY embedding <=> $1 LIMIT $2 OFFSET $3
```

## SRS Requirement

**FR-001: Unified Semantic Search** (Must):
- EARS: When the Agent submits a text query via the `search_context` MCP tool, the system shall return the top N most semantically relevant results across all data sources, ranked by embedding cosine similarity.
- Acceptance: top N results sorted by cosine similarity desc, empty list for no matches, pagination via offset/limit

**FR-006: URL-Level Deduplication** (Must):
- EARS: If a URL already exists in the database, the system shall not store a duplicate entry.
- ContentRepository provides `findByUrl()` used by the pipeline for URL dedup checks.

**FR-003/FR-004: News/Model Updates Query** (Must):
- ContentRepository provides `findNews()` for filtering by type and source.

## Component Data-Flow Diagram

N/A — single-class feature, see Interface Contract below. ContentRepository is a single class wrapping Drizzle ORM queries against the `contents` table.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `insert` | `insert(item: InsertContent): Promise<ContentItem>` | `item` has all required fields (title, url, source, content, date); url is unique in DB | Record stored in `contents` table; returned ContentItem has generated `id`, `createdAt`, `updatedAt` | `DatabaseError` if url violates UNIQUE constraint |
| `findByUrl` | `findByUrl(url: string): Promise<ContentItem \| null>` | `url` is a non-empty string | Returns the matching ContentItem if found, `null` otherwise | None |
| `semanticSearch` | `semanticSearch(embedding: number[], limit: number, offset: number): Promise<ContentItem[]>` | `embedding` is a number[] of dimension 1536; `limit` > 0; `offset` >= 0 | Returns up to `limit` items ordered by cosine similarity descending (closest first), skipping `offset` items; each item includes a `similarity` score | None (returns empty array if no data) |
| `findBySource` | `findBySource(source: string, limit: number, offset: number): Promise<ContentItem[]>` | `source` is a non-empty string; `limit` > 0; `offset` >= 0 | Returns up to `limit` items with matching `source`, ordered by `date` descending | None (returns empty array if no match) |
| `findNews` | `findNews(type: string \| undefined, source: string \| undefined, limit: number, offset: number): Promise<ContentItem[]>` | `limit` > 0; `offset` >= 0 | When type='all'/undefined and source=undefined: returns all items by date desc. When source provided: filters by source. When type='model_updates': filters to model vendor sources only. | None (returns empty array) |
| `countByQuery` | `countByQuery(embedding: number[]): Promise<number>` | `embedding` is number[] dim 1536 | Returns total count of items with embeddings (for pagination metadata) | None (returns 0 if no data) |

**Design rationale**:
- `semanticSearch` uses pgvector's `<=>` cosine distance operator; similarity = 1 - distance
- `findNews` type parameter distinguishes general news from model_updates; model vendor source types are `['openai', 'anthropic', 'google', 'meta']`
- `insert` returns the inserted item (including generated id) for pipeline use
- `countByQuery` counts all items with non-null embeddings, not filtered by similarity threshold — total is used for pagination metadata

## Internal Sequence Diagram

N/A — single-class implementation with direct Drizzle ORM calls per method. Error paths documented in Algorithm error handling table below.

## Algorithm / Core Logic

### semanticSearch

#### Flow Diagram

```mermaid
flowchart TD
    A["Start: semanticSearch(embedding, limit, offset)"] --> B["Build SQL: SELECT *, 1 - (embedding <=> $1) AS similarity"]
    B --> C["Add WHERE: embedding IS NOT NULL"]
    C --> D["Add ORDER BY: embedding <=> $1 ASC"]
    D --> E["Add LIMIT $2 OFFSET $3"]
    E --> F["Execute query via Drizzle"]
    F --> G{Results empty?}
    G -->|Yes| H["Return []"]
    G -->|No| I["Map rows to ContentItem[] with similarity score"]
    I --> J["Return ContentItem[]"]
```

#### Pseudocode

```
FUNCTION semanticSearch(embedding: number[], limit: number, offset: number) -> ContentItem[]
  // Step 1: Build cosine distance expression
  distanceExpr = sql`embedding <=> ${toVector(embedding)}`
  similarityExpr = sql`1 - (embedding <=> ${toVector(embedding)})`

  // Step 2: Query with pgvector cosine distance
  rows = db.select({
    ...contents fields,
    similarity: similarityExpr
  })
  .from(contents)
  .where(isNotNull(contents.embedding))
  .orderBy(asc(distanceExpr))
  .limit(limit)
  .offset(offset)

  // Step 3: Return mapped results
  RETURN rows.map(toContentItem)
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| embedding | dim=1536 (exact) | dim=1536 (exact) | Not allowed (precondition) | Exact 1536 elements required |
| limit | 1 | No hard max | N/A (precondition: > 0) | limit=1 returns single best match |
| offset | 0 | No hard max | N/A (precondition: >= 0) | offset=0 returns from start; offset > count returns [] |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| No items with embeddings | Query returns 0 rows | Return empty array `[]` | Caller handles empty result |
| Database connection failure | Drizzle throws error | Let error propagate | Caller (QueryService) wraps in appropriate error |

### findNews

#### Flow Diagram

```mermaid
flowchart TD
    A["Start: findNews(type, source, limit, offset)"] --> B{type == 'model_updates'?}
    B -->|Yes| C["Set sourceFilter = MODEL_VENDOR_SOURCES"]
    B -->|No| D{source provided?}
    C --> E{source provided?}
    E -->|Yes| F["Filter: source = $source AND source IN MODEL_VENDOR_SOURCES"]
    E -->|No| G["Filter: source IN MODEL_VENDOR_SOURCES"]
    D -->|Yes| H["Filter: source = $source"]
    D -->|No| I["No source filter"]
    F --> J["Execute: SELECT ... WHERE filters ORDER BY date DESC LIMIT/OFFSET"]
    G --> J
    H --> J
    I --> J
    J --> K["Return ContentItem[]"]
```

#### Pseudocode

```
FUNCTION findNews(type: string | undefined, source: string | undefined, limit: number, offset: number) -> ContentItem[]
  // Step 1: Build conditions array
  conditions = []

  // Step 2: Apply type filter
  IF type == 'model_updates' THEN
    modelSources = ['openai', 'anthropic', 'google', 'meta']
    conditions.push(contents.source IN modelSources)
  END

  // Step 3: Apply source filter
  IF source IS defined THEN
    conditions.push(contents.source == source)
  END

  // Step 4: Query
  rows = db.select()
    .from(contents)
    .where(and(...conditions))
    .orderBy(desc(contents.date))
    .limit(limit)
    .offset(offset)

  RETURN rows.map(toContentItem)
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| type | N/A | N/A | undefined = no type filter (return all) | 'model_updates' filters to vendor sources |
| source | N/A | N/A | undefined = no source filter | specific source narrows result set |
| limit | 1 | No hard max | N/A | limit=1 returns single item |
| offset | 0 | No hard max | N/A | offset > count returns [] |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| No matching items | Query returns 0 rows | Return `[]` | Caller handles empty result |

### insert

#### Pseudocode

```
FUNCTION insert(item: InsertContent) -> ContentItem
  // Step 1: Insert via Drizzle
  [inserted] = db.insert(contents).values({
    title: item.title,
    url: item.url,
    source: item.source,
    content: item.content,
    date: item.date,
    category: item.category,
    tags: item.tags,
    author: item.author,
    language: item.language,
    summary: item.summary,
    sourceSpecific: item.sourceSpecific,
    embedding: item.embedding,
    embeddingStatus: item.embeddingStatus ?? 'pending'
  }).returning()

  RETURN toContentItem(inserted)
END
```

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Duplicate URL (UNIQUE violation) | DB throws unique constraint error | Let error propagate as DatabaseError | Caller checks findByUrl first (pipeline URL dedup) |

### findByUrl / findBySource / countByQuery

Delegates to Drizzle ORM — simple query wrappers with no non-trivial algorithm.

- `findByUrl`: `SELECT * FROM contents WHERE url = $1 LIMIT 1`
- `findBySource`: `SELECT * FROM contents WHERE source = $1 ORDER BY date DESC LIMIT $2 OFFSET $3`
- `countByQuery`: `SELECT COUNT(*) FROM contents WHERE embedding IS NOT NULL`

## State Diagram

N/A — stateless feature. ContentRepository is a stateless data access class; the `contents` table rows have no lifecycle managed by this repository.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T1 | happy path | VS-1, FR-006 | Insert item {title:'Test', url:'https://example.com/1', source:'test', content:'hello', date:now}; then findByUrl('https://example.com/1') | insert returns ContentItem with id; findByUrl returns same item with all fields | Missing returning() on insert; wrong column mapping |
| T2 | happy path | VS-2, FR-001 | Insert 5 items with known embeddings at varying distances; semanticSearch(queryVector, 3, 0) | Returns 3 items sorted by cosine similarity descending | Wrong sort order (ASC vs DESC distance); missing similarity field |
| T3 | happy path | VS-3, FR-003 | Insert items from sources 'hackernews' and 'openai'; findNews(undefined, undefined, 10, 0) | All items returned, sorted by date desc | Missing date ordering |
| T4 | happy path | VS-3, FR-004 | Insert items from 'openai' (model vendor) and 'hackernews'; findNews('model_updates', 'openai', 10, 0) | Only 'openai' items returned | Missing model_updates type filter |
| T5 | happy path | FR-003 | findNews('model_updates', undefined, 10, 0) with items from multiple model vendor sources | Returns only model vendor source items | Missing IN clause for model vendor sources |
| T6 | happy path | FR-006 | findByUrl for non-existent URL | Returns null | Returns undefined instead of null |
| T7 | happy path | §Interface Contract | Insert item then findBySource('test', 10, 0) | Returns items matching source, date desc | findBySource doesn't filter correctly |
| T8 | happy path | §Interface Contract | Insert 3 items with embeddings; countByQuery(embedding) | Returns 3 | Counts items without embeddings |
| T9 | boundary | §Algorithm boundary | semanticSearch with offset > total items | Returns empty array [] | Missing offset handling |
| T10 | boundary | §Algorithm boundary | semanticSearch with limit=1 | Returns exactly 1 item (best match) | Off-by-one in limit |
| T11 | boundary | §Algorithm boundary | findNews with no items in DB | Returns empty array [] | Throws on empty result |
| T12 | boundary | §Algorithm boundary | countByQuery when no items have embeddings | Returns 0 | Returns null instead of 0 |
| T13 | error | §Insert error handling | Insert two items with same URL | Second insert throws (unique constraint violation) | Missing unique constraint enforcement |
| T14 | boundary | §Algorithm boundary | Insert item with null optional fields (author=null, category=null, summary=null) | Item stored successfully with null fields | Crashes on null optional fields |
| T15 | boundary | §findNews boundary | findNews with source filter but no type filter | Returns items matching source only | Source filter not applied when type is undefined |
| T16 | happy path | VS-2 | semanticSearch: verify similarity score is between 0 and 1 | Each result has 0 <= similarity <= 1 | Wrong similarity calculation (raw distance instead of 1-distance) |

**Negative ratio**: 7 negative (T9, T10, T11, T12, T13, T14, T15) / 16 total = 43.75% >= 40% ✓

## Tasks

### Task 1: Write failing tests
**Files**: `src/repositories/content-repository.test.ts`
**Steps**:
1. Create test file with imports for vitest, Drizzle mock setup
2. Define `ContentRepository` class type expectations (constructor takes DrizzleInstance)
3. Write tests for each row in Test Inventory (T1-T16):
   - T1: insert + findByUrl roundtrip
   - T2: semanticSearch ordering and limit
   - T3: findNews all items
   - T4: findNews model_updates + source filter
   - T5: findNews model_updates all vendors
   - T6: findByUrl returns null for missing
   - T7: findBySource filtering
   - T8: countByQuery counts correctly
   - T9-T16: boundary and error cases
4. Run: `npx vitest run src/repositories/content-repository.test.ts`
5. **Expected**: All tests FAIL (ContentRepository doesn't exist yet)

### Task 2: Implement minimal code
**Files**: `src/repositories/content-repository.ts`, `src/repositories/index.ts`
**Steps**:
1. Create `ContentItem` and `InsertContent` types
2. Implement `ContentRepository` class with constructor taking `DrizzleInstance`
3. Implement `insert()` using `db.insert(contents).values(...).returning()`
4. Implement `findByUrl()` using `db.select().from(contents).where(eq(url, $1)).limit(1)`
5. Implement `semanticSearch()` using pgvector `<=>` operator with similarity calculation
6. Implement `findBySource()` with source filter and date ordering
7. Implement `findNews()` with type/source conditional filtering
8. Implement `countByQuery()` counting items with non-null embeddings
9. Export from `src/repositories/index.ts`
10. Run: `npx vitest run src/repositories/content-repository.test.ts`
11. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage`
2. Check line >= 90%, branch >= 80%. If below: add tests.
3. Record coverage output.

### Task 4: Refactor
1. Extract common query patterns if duplicated
2. Ensure consistent return type mapping
3. Run: `npx vitest run` — all tests PASS

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate='src/repositories/content-repository.ts'`
2. Check mutation score >= 80%. If below: improve assertions.
3. Record mutation output.

### Task 6: Create example
1. Create `examples/05-content-repository.ts`
2. Update `examples/README.md`
3. Run example to verify.

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1→insert+findByUrl, VS-2→semanticSearch, VS-3→findNews)
- [x] All verification_steps traced to Test Inventory rows (VS-1→T1, VS-2→T2+T16, VS-3→T3+T4+T5)
- [x] Algorithm pseudocode covers all non-trivial methods (semanticSearch, findNews, insert)
- [x] Boundary table covers all algorithm parameters (embedding, limit, offset, type, source)
- [x] Error handling table covers all Raises entries (duplicate URL, DB connection, empty results)
- [x] Test Inventory negative ratio >= 40% (43.75%)
- [x] Every skipped section has explicit "N/A — [reason]"
