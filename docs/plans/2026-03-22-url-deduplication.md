# Feature Detailed Design: URL Deduplication (Feature #10)

**Date**: 2026-03-22
**Feature**: #10 — URL deduplication (FR-006)
**Priority**: high
**Dependencies**: Feature #5 (ContentRepository — passing)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.2
**SRS Reference**: FR-006

## Context

Before storing a new content item, check if its URL already exists in the `contents` table. If a duplicate is found, skip storage and log the event. This prevents redundant data from accumulating across daily pipeline runs. The feature is a standalone service class used by the pipeline (Feature #12).

## Design Alignment

From §4.2 (Data Collection Pipeline):

- **Key classes**: `PipelineService` has a private method `checkUrlDuplicate(url: string): Promise<boolean>` that delegates to `ContentRepository.findByUrl(url)`.
- **Interaction flow**: In the pipeline flow, after normalization, URL dedup check happens BEFORE embedding generation (saves API calls). If URL exists → skip item, log, increment `items_skipped`.
- **Third-party deps**: None beyond existing ContentRepository and pino logger.
- **Deviations**: None. Feature #10 implements the `UrlDeduplicationService` as a standalone service rather than embedding it directly in PipelineService. This allows independent testing and reuse. PipelineService (Feature #12) will call this service.

## SRS Requirement

### FR-006: URL-Level Deduplication

**Priority**: Must
**EARS**: If a URL already exists in the database, the system shall not store a duplicate entry.
**Acceptance Criteria**:
- Given URL "https://example.com/article-1" already exists in the database, when a new crawl fetches the same URL, then the system skips storage and logs "duplicate URL skipped"
- Given URL "https://example.com/article-2" does not exist, when crawled, then the system stores it as a new entry

## Component Data-Flow Diagram

N/A — single-class feature with one public method that delegates to ContentRepository. See Interface Contract below.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `checkDuplicate` | `checkDuplicate(url: string): Promise<DuplicateCheckResult>` | `url` is a non-empty string | Returns `{ isDuplicate: true, existingUrl: url }` if URL exists in DB; returns `{ isDuplicate: false }` if URL not found. Logs "duplicate URL skipped" with url context when duplicate found. | None — DB errors propagate to caller |
| `processItem` | `processItem(item: NormalizedItem, contentRepo: ContentRepository): Promise<ProcessItemResult>` | `item` has a valid `.url` string; `contentRepo` is connected | If URL is duplicate: returns `{ stored: false, reason: 'duplicate_url' }` and logs. If URL is new: calls `contentRepo.insert(...)`, returns `{ stored: true, id: <inserted-id> }`. | DB errors propagate to caller |

**Design rationale**:
- `checkDuplicate` is separated from `processItem` so the pipeline can check without storing (decoupled check vs. act)
- `processItem` combines check + store as a convenience for the common pipeline flow
- The service takes `ContentRepository` as a constructor dependency for testability

## Internal Sequence Diagram

N/A — single-class implementation with two methods. `processItem` calls `checkDuplicate` internally, then optionally calls `contentRepo.insert`. Error paths documented in Algorithm error handling table below.

## Algorithm / Core Logic

### checkDuplicate

#### Flow Diagram

```mermaid
flowchart TD
    A["checkDuplicate(url)"] --> B{url is empty?}
    B -->|Yes| C["Return { isDuplicate: false }"]
    B -->|No| D["existing = contentRepo.findByUrl(url)"]
    D --> E{existing !== null?}
    E -->|Yes| F["Log: 'duplicate URL skipped' with { url }"]
    F --> G["Return { isDuplicate: true, existingUrl: url }"]
    E -->|No| H["Return { isDuplicate: false }"]
```

#### Pseudocode

```
FUNCTION checkDuplicate(url: string) -> DuplicateCheckResult
  // Step 1: Guard against empty URL
  IF url is empty string THEN RETURN { isDuplicate: false }

  // Step 2: Look up URL in database
  existing = await contentRepo.findByUrl(url)

  // Step 3: Check result
  IF existing is not null THEN
    logger.info('duplicate URL skipped', { url })
    RETURN { isDuplicate: true, existingUrl: url }
  END

  RETURN { isDuplicate: false }
END
```

### processItem

#### Flow Diagram

```mermaid
flowchart TD
    A["processItem(item)"] --> B["result = checkDuplicate(item.url)"]
    B --> C{result.isDuplicate?}
    C -->|Yes| D["Return { stored: false, reason: 'duplicate_url' }"]
    C -->|No| E["inserted = contentRepo.insert(item)"]
    E --> F["Return { stored: true, id: inserted.id }"]
```

#### Pseudocode

```
FUNCTION processItem(item: NormalizedItem) -> ProcessItemResult
  // Step 1: Check for URL duplicate
  dupResult = await this.checkDuplicate(item.url)
  IF dupResult.isDuplicate THEN
    RETURN { stored: false, reason: 'duplicate_url' }
  END

  // Step 2: Store new item
  inserted = await this.contentRepo.insert({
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
  })
  RETURN { stored: true, id: inserted.id }
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `url` (checkDuplicate) | 1 char | No limit | Empty string → isDuplicate: false | Single char URL → valid lookup |
| `item.url` (processItem) | 1 char | No limit | Empty string → passes check, stored (URL uniqueness enforced by DB) | Valid URL → normal flow |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| DB connection error during findByUrl | Exception from Drizzle | Error propagates to caller (PipelineService) | Pipeline logs error, marks source as failed |
| DB connection error during insert | Exception from Drizzle | Error propagates to caller | Pipeline logs error, marks source as failed |
| Unique constraint violation on insert (race condition) | PostgreSQL error code 23505 | Error propagates to caller | Pipeline treats as duplicate, skips |

## State Diagram

N/A — stateless feature. Each call is independent with no lifecycle or state transitions.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A | happy path | VS-1, FR-006 AC-1 | URL "https://example.com/article-1" exists in DB | `checkDuplicate` returns `{ isDuplicate: true, existingUrl: "https://example.com/article-1" }` | Missing findByUrl call |
| B | happy path | VS-1, FR-006 AC-1 | Same setup as A | Logger called with "duplicate URL skipped" and `{ url }` | Missing log statement |
| C | happy path | VS-2, FR-006 AC-2 | URL "https://example.com/article-2" NOT in DB | `checkDuplicate` returns `{ isDuplicate: false }` | Always returning true |
| D | happy path | VS-2, FR-006 AC-2 | Item with new URL | `processItem` returns `{ stored: true, id: <uuid> }` and item exists in repo | Not calling insert |
| E | happy path | VS-1, FR-006 AC-1 | Item with existing URL | `processItem` returns `{ stored: false, reason: 'duplicate_url' }` and item NOT re-inserted | Inserting despite duplicate |
| F | boundary | §Algorithm boundary | Empty string URL | `checkDuplicate` returns `{ isDuplicate: false }` | Crash on empty string |
| G | error | §Error handling row 1 | contentRepo.findByUrl throws DB error | Error propagates to caller | Swallowed exception |
| H | error | §Error handling row 2 | contentRepo.insert throws DB error | Error propagates to caller | Swallowed exception |
| I | boundary | §Algorithm boundary | URL with special chars (query params, fragments) | Exact match lookup works correctly | URL normalization bug |
| J | error | §Error handling row 3 | Two concurrent inserts of same URL (race) | Second insert gets unique constraint error propagated | Silent data corruption |

Negative tests (F, G, H, I, J) = 5 out of 10 = 50% ≥ 40% ✓

## Tasks

### Task 1: Write failing tests
**Files**: `src/services/url-dedup-service.test.ts`
**Steps**:
1. Create test file with imports for vitest, mock ContentRepository
2. Write tests for each row in Test Inventory (§7):
   - Test A: checkDuplicate with existing URL → isDuplicate: true
   - Test B: checkDuplicate with existing URL → logger called with "duplicate URL skipped"
   - Test C: checkDuplicate with non-existing URL → isDuplicate: false
   - Test D: processItem with new URL → stored: true, item in repo
   - Test E: processItem with existing URL → stored: false, reason: 'duplicate_url'
   - Test F: checkDuplicate with empty string → isDuplicate: false
   - Test G: checkDuplicate when DB throws → error propagates
   - Test H: processItem when insert throws → error propagates
   - Test I: checkDuplicate with special-char URL → correct lookup
   - Test J: processItem when insert throws unique constraint → error propagates
3. Run: `npx vitest run src/services/url-dedup-service.test.ts`
4. **Expected**: All tests FAIL (module not found)

### Task 2: Implement minimal code
**Files**: `src/services/url-dedup-service.ts`, `src/services/index.ts`
**Steps**:
1. Create `UrlDeduplicationService` class with constructor taking `ContentRepository` and `Logger`
2. Implement `checkDuplicate(url)` per Algorithm §5 pseudocode
3. Implement `processItem(item)` per Algorithm §5 pseudocode
4. Export types: `DuplicateCheckResult`, `ProcessItemResult`
5. Re-export from `src/services/index.ts`
6. Run: `npx vitest run src/services/url-dedup-service.test.ts`
7. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage`
2. Check line ≥ 90%, branch ≥ 80%. If below: add tests.
3. Record coverage output as evidence.

### Task 4: Refactor
1. Review for naming consistency, remove any dead code
2. Run full test suite: `npx vitest run`
3. All tests PASS.

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate='src/services/url-dedup-service.ts'`
2. Check mutation score ≥ 80%. If below: improve assertions.
3. Record mutation output as evidence.

### Task 6: Create example
1. Create `examples/10-url-deduplication.ts`
2. Update `examples/README.md`
3. Run example to verify.

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1 → checkDuplicate/processItem duplicate path; VS-2 → checkDuplicate/processItem new path)
- [x] All verification_steps traced to Test Inventory rows (VS-1 → A, B, E; VS-2 → C, D)
- [x] Algorithm pseudocode covers all non-trivial methods (checkDuplicate, processItem)
- [x] Boundary table covers all algorithm parameters (url for both methods)
- [x] Error handling table covers all Raises entries (DB errors, unique constraint)
- [x] Test Inventory negative ratio >= 40% (50%)
- [x] Every skipped section has explicit "N/A — [reason]"
