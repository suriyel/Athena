# Feature Detailed Design: Star Time-Series (Feature #31)

**Date**: 2026-04-03
**Feature**: #31 — Star time-series (FR-002a)
**Priority**: medium
**Dependencies**: #6 (TrendingRepository), #12 (PipelineService), #14 (GitHubApiAdapter)
**Design Reference**: docs/plans/2026-03-22-athena-design.md §4.1 + §4.2
**SRS Reference**: FR-002a

## Context

During the GitHub data collection phase, the pipeline must record the current star count for each crawled GitHub repository into the `star_history` table. This enables weekly growth rate calculations used by the `get_trending` MCP tool. Feature #31 wires the already-implemented `TrendingRepository.recordStarCount()` (Feature #6) into the already-implemented `PipelineService.processSource()` (Feature #12) by injecting `TrendingRepository` as a dependency and calling it for every GitHub-typed adapter item after normalization, regardless of deduplication outcome.

## Design Alignment

The system design defines `PipelineService` in §4.2 and `TrendingRepository` in §4.1. The class diagram shows `PipelineService` depends on `ContentRepository` and `EmbeddingService` but does not yet show `TrendingRepository` as a collaborator — this feature adds that dependency. The `TrendingRepository.recordStarCount()` method (§4.1 class diagram) already exists and performs an UPSERT on the `star_history` table keyed on `(repo_url, recorded_at)`.

- **Key classes**: `PipelineService` (modify — add `trendingRepo` field), `TrendingRepository` (use existing — no change), `PipelineServiceOptions` (modify — add `trendingRepo` field)
- **Interaction flow**: `processSource()` iterates raw items → `normalizeItem()` → for GitHub-typed adapters, call `trendingRepo.recordStarCount(item.url, stars)` with a fire-and-forget catch → then `processItem()` for dedup/storage
- **Third-party deps**: none new (drizzle-orm already present)
- **Deviations**: none — this feature extends existing wiring per system design intent

## SRS Requirement

### FR-002a: Trending Time-Series Data

**Priority**: Should
**EARS**: When trend data is stored, the system shall record daily star counts to enable weekly growth rate calculation.
**Acceptance Criteria**:
- **AC-1**: Given a repository is tracked, when daily collection runs, then the system stores the current star count with a timestamp
- **AC-2**: Given a repository has 7+ days of history, when growth rate is calculated, then it equals `(stars_today - stars_7_days_ago)`
- **AC-3**: Given a repository has only 3 days of history, when growth rate is calculated, then it equals `(stars_today - stars_3_days_ago)` (computed from available data)

> Note: AC-2 and AC-3 are already covered by `TrendingRepository.getGrowth()` (Feature #6). Feature #31 covers AC-1 — the pipeline side that creates the `star_history` record.

**Verification Steps (from feature object)**:
- **VS-1**: Given `GitHubApiAdapter` returns repo with `stars=1500`, when pipeline processes it, then `TrendingRepository.recordStarCount(repoUrl, 1500)` is called and a `star_history` record with today's date is created
- **VS-2**: Given a repo already has a `star_history` entry for today, when `recordStarCount` is called again, then it updates the existing entry (UPSERT) rather than creating a duplicate

## Component Data-Flow Diagram

```mermaid
flowchart TD
    subgraph Pipeline ["PipelineService (existing)"]
        PS["processSource(adapter, config)"]
        PI["processItem(normalized)"]
    end

    subgraph Deps ["External Dependencies (dashed)"]
        style Deps stroke-dasharray: 5 5
        GA["GitHubApiAdapter\n(adapter.type = 'github')"]
        NI["normalizeItem(raw, type)"]
        TR["TrendingRepository\n.recordStarCount(url, stars)"]
        CR["ContentRepository\n.insert(item)"]
    end

    GA -->|"RawItem[]\n(metadata.stars: number)"| PS
    PS -->|"RawItem + source type"| NI
    NI -->|"NormalizedItem\n(sourceSpecific.stars: number|null)"| PS
    PS -->|"adapter.type === 'github' ?\nitem.url, stars as number"| TR
    TR -->|"UPSERT star_history\n(repo_url, stars_count, recorded_at=today)"| DB[("PostgreSQL\nstar_history")]
    PS -->|"NormalizedItem"| PI
    PI -->|"InsertContent"| CR
```

**Data flow notes**:
- `sourceSpecific.stars` is `number | null`; the call to `recordStarCount` is only made when `stars` is not null
- `recordStarCount` is called BEFORE `processItem()` — star recording is independent of dedup outcome
- Errors from `recordStarCount` are caught and logged; they do not propagate to `processItem()`

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `PipelineService` constructor | `constructor(options: PipelineServiceOptions)` | `options.trendingRepo` is a valid `TrendingRepository` instance with DB connection; all other existing fields valid | `this.trendingRepo` is assigned; all prior fields assigned as before | — |
| `processSource` (modified) | `private async processSource(adapter: SourceAdapter, config: SourceConfig): Promise<SourceResult>` | `adapter` is a registered `SourceAdapter`; `config` is the corresponding `SourceConfig` | For each normalized item where `adapter.type === 'github'` and `sourceSpecific.stars` is a number, `trendingRepo.recordStarCount(item.url, stars)` is called exactly once regardless of dedup outcome; errors from `recordStarCount` are swallowed and logged; `processItem()` is called for all items as before | — (errors caught internally) |
| `recordStarCount` (existing — called by this feature) | `async recordStarCount(repoUrl: string, stars: number): Promise<void>` | `repoUrl` is a non-empty string; `stars` is a non-negative integer | A row in `star_history` with `(repoUrl, todayDate())` exists; if a row for today already existed its `stars_count` is updated (UPSERT); net result is exactly one row per `(repoUrl, date)` | DB error propagates to caller; caller (processSource) catches and logs |

**Design rationale**:
- `recordStarCount` is called BEFORE `processItem()` so that star counts are recorded even for URL-duplicate items (stars change daily even when content is unchanged)
- The `adapter.type === 'github'` guard ensures only GitHub adapter items trigger star recording; other source types (`news`, `model_vendor`) have no `stars` field
- The `sourceSpecific.stars != null` guard prevents calling `recordStarCount` with `NaN` or invalid values when the adapter omits star data
- Fire-and-forget error handling (catch + log) prevents a transient DB write failure from blocking content ingestion for an entire source batch
- `trendingRepo` is injected via `PipelineServiceOptions` (not constructed internally) to maintain testability and follow the existing DI pattern
- **Cross-feature contract alignment**: §6.2 HTTP Endpoints table has no internal API contract (§6.2 is HTTP-only). No IAPI contract applies. `TrendingRepository.recordStarCount()` signature `(repoUrl: string, stars: number): Promise<void>` is consumed exactly as defined in the existing Feature #6 implementation.

## Visual Rendering Contract

N/A — backend-only feature (`ui: false`). No visual output.

## Internal Sequence Diagram

```mermaid
sequenceDiagram
    participant PS as PipelineService
    participant NM as normalizeItem()
    participant TR as TrendingRepository
    participant PI as processItem()

    Note over PS: processSource(adapter, config) called
    PS->>NM: normalizeItem(raw, adapter.type, logger)
    NM-->>PS: normalized: NormalizedItem

    alt adapter.type === 'github' AND sourceSpecific.stars != null
        PS->>TR: recordStarCount(normalized.url, stars as number)
        alt recordStarCount succeeds
            TR-->>PS: void
        else recordStarCount throws DB error
            TR-->>PS: throws Error
            PS->>PS: logger.warn({ url, error }, 'recordStarCount failed')
            Note over PS: error swallowed — continue to processItem
        end
    else adapter.type !== 'github' OR stars is null
        Note over PS: skip recordStarCount
    end

    PS->>PI: processItem(normalized)
    PI-->>PS: ItemResult
```

## Algorithm / Core Logic

### processSource (modified star-recording logic)

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: processSource called] --> B[RetryPolicy.execute: adapter.fetch]
    B --> C{Fetch success?}
    C -- NO --> Z[Return error SourceResult]
    C -- YES --> D[For each RawItem in rawItems]
    D --> E["normalizeItem(raw, adapter.type, logger)"]
    E --> F{"adapter.type === 'github'?"}
    F -- NO --> I[processItem: dedup + store]
    F -- YES --> G{"sourceSpecific.stars != null?"}
    G -- NO --> I
    G -- YES --> H["trendingRepo.recordStarCount(item.url, stars)"]
    H --> H2{recordStarCount throws?}
    H2 -- YES --> H3["logger.warn({ url, error }, 'recordStarCount failed')"]
    H3 --> I
    H2 -- NO --> I
    I --> J{More items?}
    J -- YES --> D
    J -- NO --> K[Return SourceResult]
```

#### Pseudocode

```
FUNCTION processSource(adapter: SourceAdapter, config: SourceConfig) -> Promise<SourceResult>
  TRY
    rawItems = await retryPolicy.execute(() => adapter.fetch(config))
    result = { itemsAdded: 0, itemsSkipped: 0, error: null }

    FOR EACH raw IN rawItems
      // Step 1: Normalize
      normalized = normalizeItem(raw, adapter.type, logger)

      // Step 2: Record star count for GitHub items (fire-and-forget)
      IF adapter.type === 'github' THEN
        stars = normalized.sourceSpecific.stars
        IF stars IS NOT null THEN
          TRY
            await trendingRepo.recordStarCount(normalized.url, stars as number)
          CATCH error
            logger.warn({ url: normalized.url, error }, 'recordStarCount failed, continuing')
          END TRY
        END IF
      END IF

      // Step 3: Dedup + store (unchanged)
      itemResult = await processItem(normalized)
      IF itemResult.status === 'added' OR itemResult.status === 'added_pending_embedding' THEN
        result.itemsAdded++
      ELSE
        result.itemsSkipped++
      END IF
    END FOR

    RETURN result
  CATCH error
    logger.error({ source: adapter.name, error }, 'Source failed after retries')
    RETURN { itemsAdded: 0, itemsSkipped: 0, error: error.message }
  END TRY
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `stars` (from `sourceSpecific.stars`) | 0 (new repo) | unbounded integer | null → skip `recordStarCount` | 0 is valid; call `recordStarCount(url, 0)` |
| `adapter.type` | — | — | never null (SourceType enum) | non-github types → skip star recording |
| `rawItems` array | 0 items | unbounded | empty array → no iterations, return `{0,0,null}` | single item → one iteration |
| `normalized.url` | non-empty string | — | empty string propagated as-is from normalizer | passed directly to `recordStarCount` |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| `recordStarCount` throws DB error (e.g., connection lost) | `catch` around `await trendingRepo.recordStarCount()` | `logger.warn({ url, error }, 'recordStarCount failed, continuing')` | Pipeline continues to `processItem()` for the same item; no star recorded for this run |
| `sourceSpecific.stars` is null (adapter did not provide stars) | `stars != null` guard before calling | Skip `recordStarCount` silently | No star count stored; normal content processing continues |
| `adapter.fetch()` throws after retries | `catch` in outer try-catch (existing) | Return `{ error: error.message }` | `runDaily()` marks source as failed; star recording not reached |
| `adapter.type` is not `'github'` | `adapter.type === 'github'` guard | Skip `recordStarCount` | Not applicable — non-GitHub sources never have `stars` |

## State Diagram

N/A — stateless feature. `processSource()` is a pure pipeline step with no object lifecycle. The `star_history` row is managed by `TrendingRepository` (Feature #6).

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T01 | FUNC/happy | FR-002a AC-1, VS-1 | GitHub adapter item with `stars=1500`; `trendingRepo.recordStarCount` mocked; pipeline processes item | `recordStarCount('https://github.com/owner/repo', 1500)` called exactly once | Missing call to `recordStarCount` entirely |
| T02 | FUNC/happy | FR-002a AC-1, VS-1 | GitHub adapter item with `stars=1500`; star count called before `processItem` dedup | `recordStarCount` is called even when URL is a duplicate (dedup returns true) | `recordStarCount` gated behind URL-dedup check — URL dups lose star updates |
| T03 | FUNC/happy | FR-002a VS-2, §Interface Contract postcondition | GitHub adapter item; `recordStarCount` called twice for same repo on same day | Second call performs UPSERT (mock verifies called twice, DB integration verifies single row) | UPSERT not implemented — duplicate key error on second call |
| T04 | FUNC/happy | §5 Algorithm boundary — stars=0 | GitHub adapter item with `stars=0` | `recordStarCount('url', 0)` called (zero is valid) | Guard `stars > 0` incorrectly skips zero-star repos |
| T05 | FUNC/error | §5 Error Handling — recordStarCount throws | `trendingRepo.recordStarCount` mock throws `new Error('DB error')`; GitHub item with stars | `processItem()` is still called for the same item; `logger.warn` called with error details; `processSource` returns non-error `SourceResult` | DB error propagates and kills entire source batch |
| T06 | FUNC/error | §Interface Contract — null stars guard | GitHub adapter item where `metadata.stars` is absent (normalizer sets `sourceSpecific.stars = null`) | `recordStarCount` NOT called; `processItem()` still called normally | Null stars passed to `recordStarCount`, causing invalid DB write |
| T07 | FUNC/error | §5 Algorithm — non-GitHub type guard | News adapter item (`adapter.type = 'news'`) with `metadata.publisher = 'TechCrunch'` | `recordStarCount` NOT called; item processed normally by `processItem()` | Star recording triggered for non-GitHub sources |
| T08 | FUNC/error | §5 Algorithm — non-GitHub type guard | Model vendor adapter item (`adapter.type = 'model_vendor'`) | `recordStarCount` NOT called; item processed normally | Star recording triggered for model_vendor sources |
| T09 | BNDRY/edge | §5 Boundary — empty rawItems | GitHub adapter returns `[]` (no items) | `recordStarCount` never called; `SourceResult = { itemsAdded: 0, itemsSkipped: 0, error: null }` | Off-by-one: iterator attempts to process undefined item |
| T10 | BNDRY/edge | §5 Boundary — stars=0 (zero boundary) | GitHub adapter item with `metadata.stars = 0` | `recordStarCount(url, 0)` called exactly once | Guard `if (stars)` (falsy check) skips zero-star repos |
| T11 | BNDRY/edge | §5 Boundary — multiple GitHub items | GitHub adapter returns 3 items each with distinct URLs and stars | `recordStarCount` called 3 times with correct (url, stars) pairs | Loop counter off-by-one; only first/last item recorded |
| T12 | BNDRY/edge | §PipelineServiceOptions constructor | `PipelineServiceOptions` constructed without `trendingRepo` field | TypeScript compile error (build-time) OR runtime TypeError if field absent | Missing field not detected until first GitHub item processed |
| T13 | INTG/db | §Interface Contract — TrendingRepository.recordStarCount + real DB | Real PostgreSQL DB; call pipeline with GitHub adapter returning `stars=2000` for a new repo | `star_history` table has exactly one row: `(repoUrl, 2000, today)` | Unit mock hides wrong table name, wrong column name, or missing UPSERT constraint |
| T14 | INTG/db | FR-002a VS-2 — UPSERT behaviour + real DB | Real DB; call `recordStarCount(url, 1000)` then `recordStarCount(url, 1200)` for same repo on same day | `star_history` has exactly 1 row with `stars_count=1200` | Duplicate insert throws unique constraint error; or first value retained instead of updated |
| T15 | FUNC/happy | §4.2 — PipelineServiceOptions DI contract | `PipelineService` constructed with `trendingRepo` in options; `runDaily()` invoked with GitHub adapter | `trendingRepo.recordStarCount` called during pipeline run; no TypeError on missing field | `trendingRepo` not wired into `PipelineService` constructor |

**Negative test ratio**: T05, T06, T07, T08, T09, T10, T12 = 7 negative tests out of 15 total = **46.7%** ≥ 40% ✓

**Design Interface Coverage Gate**:

From §4.2 class diagram, named methods in scope for this feature:
- `PipelineService.processSource()` → covered by T01, T02, T05, T06, T07, T09, T11
- `TrendingRepository.recordStarCount()` → covered by T01, T03, T04, T13, T14
- `PipelineServiceOptions` constructor field `trendingRepo` → covered by T12, T15

All named design items have ≥1 Test Inventory row. ✓

## Tasks

### Task 1: Write failing tests
**Files**: `src/services/__tests__/pipeline-service-star-recording.test.ts`
**Steps**:
1. Create test file with imports:
   ```typescript
   import { describe, it, expect, vi, beforeEach } from 'vitest';
   import { PipelineService } from '../pipeline-service.js';
   ```
2. Write mocks for `TrendingRepository`, `ContentRepository`, `EmbeddingService`, `UrlDeduplicationService`, `SemanticDeduplicationService`, `SourceAdapterRegistry`, `DrizzleInstance`
3. Write test code for each row:
   - Test T01: GitHub adapter item stars=1500 → `recordStarCount` called once
   - Test T02: URL-dup item → `recordStarCount` still called
   - Test T03: `recordStarCount` called twice same repo (mock verifies 2 calls)
   - Test T04: stars=0 → `recordStarCount(url, 0)` called
   - Test T05: `recordStarCount` throws → `processItem` still called, warn logged
   - Test T06: `sourceSpecific.stars = null` → `recordStarCount` not called
   - Test T07: news adapter → `recordStarCount` not called
   - Test T08: model_vendor adapter → `recordStarCount` not called
   - Test T09: empty rawItems → `recordStarCount` never called
   - Test T10: stars=0 falsy-guard check (same as T04 but explicit assertion)
   - Test T11: 3 GitHub items → `recordStarCount` called 3 times with correct args
   - Test T12: TypeScript types — verified at compile time (add type-level test or note)
   - Test T15: Constructor DI wiring — `runDaily()` invokes `trendingRepo.recordStarCount`
4. Run: `npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts`
5. **Expected**: All tests FAIL with "recordStarCount is not a function" or "cannot read property of undefined" (field not yet wired)

### Task 2: Implement minimal code
**Files**: `src/services/pipeline-service.ts`
**Steps**:
1. Add `trendingRepo: TrendingRepository` to `PipelineServiceOptions` interface
2. Add `private trendingRepo: TrendingRepository` field to `PipelineService` class
3. Assign `this.trendingRepo = options.trendingRepo` in constructor
4. In `processSource()`, after `normalizeItem()` call and before `processItem()` call, insert the star-recording block per Algorithm §5 pseudocode:
   ```typescript
   if (adapter.type === 'github') {
     const stars = normalized.sourceSpecific.stars;
     if (stars != null) {
       try {
         await this.trendingRepo.recordStarCount(normalized.url, stars as number);
       } catch (error) {
         this.logger.warn({ url: normalized.url, error }, 'recordStarCount failed, continuing');
       }
     }
   }
   ```
5. Add `import type { TrendingRepository } from '../repositories/trending-repository.js';` at top
6. Run: `npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts`
7. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx c8 --reporter=text --reporter=lcov npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts`
2. Check thresholds: line ≥ 90%, branch ≥ 80%
3. If below thresholds: add tests for uncovered branches (e.g., stars=null path, non-github path)
4. Record coverage output as evidence

### Task 4: Refactor
1. Verify no magic strings — `'github'` type guard and `'recordStarCount failed, continuing'` log message are clear and intentional
2. Consider extracting the star-recording block into a private `maybeRecordStarCount(adapter: SourceAdapter, item: NormalizedItem): Promise<void>` helper if it improves readability
3. Run full test suite: `npx vitest run`
4. **Expected**: All tests PASS

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate "src/services/pipeline-service.ts"`
2. Check threshold: mutation score ≥ 80%
3. If below: add targeted assertions — especially for the `adapter.type === 'github'` guard (T07, T08), the `stars != null` guard (T06, T10), and the error-swallow path (T05)
4. Record mutation output as evidence

## Verification Checklist

- [x] All SRS acceptance criteria (from srs_trace) traced to Interface Contract postconditions — AC-1/VS-1/VS-2 traced to `processSource` postcondition
- [x] All SRS acceptance criteria (from srs_trace) traced to Test Inventory rows — T01 (AC-1/VS-1), T03 (VS-2), T14 (VS-2 UPSERT)
- [x] Algorithm pseudocode covers all non-trivial methods — `processSource` star-recording logic covered
- [x] Boundary table covers all algorithm parameters — `stars`, `adapter.type`, `rawItems`, `url` all covered
- [x] Error handling table covers all Raises entries — DB error, null stars, non-GitHub type, fetch failure all covered
- [x] Test Inventory negative ratio >= 40% — 46.7% (7/15)
- [x] Visual Rendering Contract complete for ui:true features — N/A (ui: false)
- [x] Each Visual Rendering Contract element has ≥1 UI/render Test Inventory row — N/A (ui: false)
- [x] Every skipped section has explicit "N/A — [reason]" — State Diagram (N/A stateless), Visual Rendering Contract (N/A backend-only)
- [x] All functions/methods named in §4.N have at least one Test Inventory row — `processSource`, `recordStarCount`, `PipelineServiceOptions` all covered
