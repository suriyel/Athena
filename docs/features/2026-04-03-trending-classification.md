# Feature Detailed Design: Trending Classification (Feature #32)

**Date**: 2026-04-03
**Feature**: #32 — Trending classification (FR-002b)
**Priority**: medium
**Dependencies**: #6 (data-normalization), #14 (github-api-adapter), #18 (get-trending-mcp-tool)
**Design Reference**: docs/plans/2026-03-22-athena-design.md §4.1
**SRS Reference**: FR-002b

## Context

GitHub repos fetched by `GitHubApiAdapter` carry topic labels in `metadata.topics`, but `normalizeItem()` reads `metadata.tags` for the `NormalizedItem.tags` field — a field name mismatch that leaves `tags = []` for every GitHub item. As a result, `QueryService.getTrending()` returns `topics: []` for all repos instead of the actual topic labels. This feature fixes the mismatch so GitHub topics flow correctly from adapter → normalizer → DB → `get_trending` MCP response.

## Design Alignment

The system design §4.1 covers the full Query Engine. Key classes relevant here:

- **`normalizeItem`** (pure function, `src/services/normalizer.ts`) — transforms `RawItem` into `NormalizedItem`. Currently calls `extractTags(metadata, url, log)` which reads `metadata.tags`. For GitHub source items the adapter sets `metadata.topics`, not `metadata.tags`.
- **`extractGithubSpecific`** (private function, same file) — already reads `metadata.topics` to populate `sourceSpecific.topics`. This data is stored in `sourceSpecific` only; it does not flow into `NormalizedItem.tags`.
- **`ContentRepository.insert`** — persists `NormalizedItem.tags` into the `contents.tags` (text[]) column.
- **`QueryService.getTrending`** — reads `content.tags ?? []` as the `topics` field in `TrendingResultItem`.

The §6.1 MCP contract for `get_trending` requires:
```typescript
results: Array<{ name, description, url, stars, weeklyGrowth, topics: string[] }>
```
`topics` must contain the GitHub topic labels. Today the pipeline breaks at `normalizeItem` — fixing `extractTags` for the `github` source type is the single change required.

**Key classes**: `normalizeItem` (modify), `extractTags` (modify or add github-aware path)
**Interaction flow**: `GitHubApiAdapter.fetch` → `normalizeItem('github')` → `NormalizedItem.tags = metadata.topics` → `ContentRepository.insert` → `QueryService.getTrending` → `topics: string[]`
**Third-party deps**: none beyond existing stack
**Deviations**: none

## SRS Requirement

### FR-002b: Trending Category Classification

**Priority**: Should
**EARS**: When trend data is returned, the system shall classify each repository using its GitHub topic labels.
**Acceptance Criteria**:
- AC-1: Given a repository has GitHub topics ["machine-learning", "python"], when included in trending results, then its category field contains `["machine-learning", "python"]`
- AC-2: Given a repository has no GitHub topics, when included in trending results, then its category field is an empty list `[]`

## Component Data-Flow Diagram

```mermaid
flowchart TD
    subgraph GitHubApiAdapter ["GitHubApiAdapter (external — dashed)"]
        style GitHubApiAdapter stroke-dasharray: 5 5
        A["fetch(config)\nreturns RawItem[]\nmetadata.topics: string[]"]
    end

    subgraph Normalizer ["normalizer.ts"]
        B["normalizeItem(raw, 'github')"]
        C{source === 'github'?}
        D["read metadata.topics\nas tags source"]
        E["extractTags(metadata) — other sources\nreads metadata.tags"]
        F["NormalizedItem\ntags: string[]"]
    end

    subgraph ContentRepository ["ContentRepository (external — dashed)"]
        style ContentRepository stroke-dasharray: 5 5
        G["insert(item)\ncontents.tags = item.tags"]
    end

    subgraph QueryService ["QueryService (external — dashed)"]
        style QueryService stroke-dasharray: 5 5
        H["getTrending()\ntopics: content.tags ?? []"]
    end

    A -- "RawItem (metadata.topics: string[])" --> B
    B --> C
    C -- "yes" --> D
    C -- "no" --> E
    D -- "string[]" --> F
    E -- "string[]" --> F
    F -- "NormalizedItem (tags: string[])" --> G
    G -- "contents.tags persisted" --> H
    H -- "TrendingResultItem (topics: string[])" --> I["MCP get_trending response"]
```

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `normalizeItem` | `normalizeItem(raw: RawItem, source: SourceType, log?: pino.Logger): NormalizedItem` | `source` is one of `'github' \| 'news' \| 'model_vendor'`; `raw.url` is a non-empty string | When `source === 'github'`: `result.tags` equals `metadata.topics` (string array) if present, or `[]` if absent/invalid. When `source !== 'github'`: `result.tags` equals `metadata.tags` (unchanged). `result.sourceSpecific.topics` always mirrors `metadata.topics` for github source. | `Error('Unknown source type: ${source}')` if source is not in VALID_SOURCE_TYPES |
| `extractTags` (internal, modified) | `extractTags(metadata: Record<string, unknown>, url: string, log: pino.Logger, sourceType?: SourceType): string[]` | Called from `normalizeItem` after source is validated | When `sourceType === 'github'`: reads `metadata.topics`; returns string array or `[]` if absent/invalid. When `sourceType` is absent or not `'github'`: reads `metadata.tags` (existing behaviour). No warning is emitted for missing `metadata.tags` when using the github path. | None — always returns string[] |

**Design rationale**:
- The minimal fix is to make `extractTags` source-aware. This preserves all existing test behaviour for non-github sources (news, model_vendor) which legitimately use `metadata.tags`.
- Alternatively, `normalizeItem` could inline the branch and call a new `extractGithubTags` helper — equivalent complexity. Source-aware parameter approach chosen as it keeps a single extraction function and avoids duplication.
- `extractGithubSpecific` already reads `metadata.topics` for `sourceSpecific`; after this fix both `tags` and `sourceSpecific.topics` are sourced from the same field, which removes the inconsistency.
- No warning is emitted for a missing `metadata.tags` field on github items — the topics field is the canonical source for github and its absence (empty repo, no topics) is a normal, non-erroneous state.
- **Cross-feature contract alignment**: This feature is a Provider for the `get_trending` MCP tool (§6.1). `NormalizedItem.tags` feeds `ContentRepository.insert` → `contents.tags` column → `QueryService.getTrending` → `TrendingResultItem.topics`. The §6.1 response schema requires `topics: string[]`; postconditions above guarantee this is always a string array (never null or undefined). Contract ID: IAPI-001 (get_trending output schema). No deviation.

## Visual Rendering Contract

N/A — backend-only feature (`ui: false`). No visual output.

## Internal Sequence Diagram

N/A — single-class implementation. `normalizeItem` is a pure function with one internal branch; error paths are fully documented in the Algorithm error handling table below.

## Algorithm / Core Logic

### `normalizeItem` (modified source-dispatch for tags)

#### Flow Diagram

```mermaid
flowchart TD
    START([normalizeItem called]) --> VALID{source in VALID_SOURCE_TYPES?}
    VALID -- "no" --> ERR[throw Error 'Unknown source type']
    VALID -- "yes" --> SWITCH{source?}
    SWITCH -- "github" --> GHSPEC[extractGithubSpecific: build sourceSpecific]
    SWITCH -- "news" --> NEWSSPEC[extractNewsSpecific: build sourceSpecific]
    SWITCH -- "model_vendor" --> MVSPEC[extractModelVendorSpecific: build sourceSpecific]
    GHSPEC --> GHTAGS[extractTags with sourceType='github'\nreads metadata.topics]
    NEWSSPEC --> OTHERTAGS[extractTags without sourceType\nreads metadata.tags]
    MVSPEC --> OTHERTAGS
    GHTAGS --> BUILD[assemble NormalizedItem\ntags = result of extractTags]
    OTHERTAGS --> BUILD
    BUILD --> RETURN([return NormalizedItem])
```

#### Flow Diagram — `extractTags` (modified)

```mermaid
flowchart TD
    START([extractTags called]) --> GHCHECK{sourceType === 'github'?}
    GHCHECK -- "yes" --> READTOPICS["value = metadata.topics"]
    GHCHECK -- "no" --> READTAGS["value = metadata.tags"]
    READTOPICS --> TOPICSNULL{value == null?}
    TOPICSNULL -- "yes" --> RETURNGHEMPTY[return []]
    TOPICSNULL -- "no" --> TOPICSARR{Array.isArray(value)?}
    TOPICSARR -- "no" --> WARNGH[log.warn invalid type\nreturn []]
    TOPICSARR -- "yes" --> RETURNTOPICS[return value as string[]]
    READTAGS --> TAGSNULL{value == null?}
    TAGSNULL -- "yes" --> WARNTAGS[log.warn missing field\nreturn []]
    TAGSNULL -- "no" --> TAGSARR{Array.isArray(value)?}
    TAGSARR -- "no" --> WARNTYPE[log.warn invalid type\nreturn []]
    TAGSARR -- "yes" --> RETURNTAGS[return value as string[]]
```

#### Pseudocode

```
FUNCTION extractTags(
    metadata: Record<string, unknown>,
    url: string,
    log: pino.Logger,
    sourceType?: SourceType
) -> string[]

  // Step 1: Choose source field based on source type
  IF sourceType === 'github' THEN
    value = metadata.topics
    // Note: no warning for missing topics — absence means "no topics assigned"
    IF value == null THEN
      RETURN []
    END
    IF NOT Array.isArray(value) THEN
      log.warn({ field: 'topics', url, value }, 'Invalid type for topics in raw item')
      RETURN []
    END
    RETURN value as string[]
  END

  // Step 2: Default path — read metadata.tags (news, model_vendor)
  value = metadata.tags
  IF value == null THEN
    log.warn({ field: 'tags', url }, 'Missing optional field in raw item')
    RETURN []
  END
  IF NOT Array.isArray(value) THEN
    log.warn({ field: 'tags', url, value }, 'Invalid type for tags in raw item')
    RETURN []
  END
  RETURN value as string[]

END

FUNCTION normalizeItem(raw: RawItem, source: SourceType, log?: pino.Logger) -> NormalizedItem

  // (unchanged preamble — validate source, build sourceSpecific)
  ...

  RETURN {
    ...existing fields...
    // Step 3: Pass sourceType to extractTags so github path reads metadata.topics
    tags: extractTags(metadata, raw.url, _log, source),
    ...
  }

END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `metadata.topics` (github path) | `[]` (0 topics) | unconstrained | `null` / absent → return `[]`, no warning | `[]` → return `[]` without warning (valid state) |
| `metadata.tags` (non-github path) | `[]` | unconstrained | `null` / absent → return `[]`, emit warning | `[]` → return `[]` without warning |
| `sourceType` parameter | N/A | N/A | `undefined` → falls through to tags path | `'github'` exactly → topics path |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| `metadata.topics` is not an array (e.g., string or number) — github path | `!Array.isArray(value)` | `log.warn` with field='topics', return `[]` | Caller receives empty topics; item still normalises |
| `metadata.tags` is not an array — non-github path | `!Array.isArray(value)` | `log.warn` with field='tags', return `[]` | Existing behaviour preserved |
| `metadata.topics` is `null` or absent — github path | `value == null` | return `[]` silently (no topics = valid) | Empty topics array in result |
| `source` is unknown | `!VALID_SOURCE_TYPES.includes(source)` | throw `Error('Unknown source type: ${source}')` | Caller must not pass invalid source |

## State Diagram

N/A — stateless feature. `normalizeItem` is a pure function with no object lifecycle.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T-32-01 | FUNC/happy | FR-002b AC-1 | GitHub RawItem with `metadata.topics: ['machine-learning', 'python']`; no `metadata.tags`; source='github' | `result.tags === ['machine-learning', 'python']`; no warning logged for topics/tags | normalizer reads `metadata.tags` (missing) instead of `metadata.topics` → returns `[]` |
| T-32-02 | FUNC/happy | FR-002b AC-2 | GitHub RawItem with `metadata.topics: []`; source='github' | `result.tags === []`; no warning logged | wrong path treats empty topics as missing → spurious warning |
| T-32-03 | FUNC/happy | FR-002b AC-1 + §6.1 get_trending contract | GitHub RawItem with `metadata.topics: ['nlp']`; no `metadata.tags` | `result.sourceSpecific.topics === ['nlp']` AND `result.tags === ['nlp']` (both fields consistent) | fix only updates one field, leaving sourceSpecific inconsistent with tags |
| T-32-04 | FUNC/happy | §Interface Contract — non-github path unchanged | News RawItem with `metadata.tags: ['ai', 'llm']`; source='news' | `result.tags === ['ai', 'llm']`; no regression in non-github path | change accidentally breaks news/model_vendor tag extraction |
| T-32-05 | FUNC/happy | §Interface Contract — model_vendor unchanged | model_vendor RawItem with `metadata.tags: ['llm']`; source='model_vendor' | `result.tags === ['llm']` | regression: model_vendor also reads metadata.tags |
| T-32-06 | FUNC/error | §Algorithm error handling — non-array topics | GitHub RawItem with `metadata.topics: 'not-an-array'`; source='github' | `result.tags === []`; `log.warn` called with `{ field: 'topics', ... }` | invalid topics silently passed through as non-array |
| T-32-07 | FUNC/error | §Algorithm error handling — absent topics | GitHub RawItem with no `metadata.topics` key at all; source='github' | `result.tags === []`; no warning emitted | absent topics emits spurious warning or crashes |
| T-32-08 | FUNC/error | §Algorithm error handling — null topics | GitHub RawItem with `metadata.topics: null`; source='github' | `result.tags === []`; no warning emitted | null topics treated as error instead of valid empty state |
| T-32-09 | BNDRY/edge | §Algorithm boundary table — empty topics array | GitHub RawItem with `metadata.topics: []`; source='github' | `result.tags === []`; no warning emitted | empty array triggers missing-field warning incorrectly |
| T-32-10 | BNDRY/edge | §Algorithm boundary table — single topic | GitHub RawItem with `metadata.topics: ['python']`; source='github' | `result.tags === ['python']` | off-by-one: first element dropped or duplicated |
| T-32-11 | BNDRY/edge | §Algorithm boundary table — github with metadata.tags also present | GitHub RawItem with BOTH `metadata.topics: ['a']` AND `metadata.tags: ['b']`; source='github' | `result.tags === ['a']` (topics take precedence; tags ignored for github) | ambiguity: code falls through to tags path when both keys exist |
| T-32-12 | FUNC/error | §Interface Contract Raises — unknown source | RawItem with source='unknown' | throws `Error('Unknown source type: unknown')` | regression: early guard removed |
| T-32-13 | INTG/db | §Interface Contract `normalizeItem` → `ContentRepository.insert` flow | Full pipeline: GitHubApiAdapter mock returns repo with topics ['rl']; PipelineService normalizes + inserts; then ContentRepository.findByUrl retrieves item | Retrieved `content.tags === ['rl']` in DB | DB insert uses different field mapping that ignores tags |

> Notes:
> - Rows T-32-06 through T-32-12 are negative tests (7 of 13 = 54% — exceeds 40% threshold).
> - INTG row T-32-13 covers the external DB dependency (PostgreSQL via ContentRepository).
> - No HTTP/API INTG row needed: `normalizeItem` itself has no network I/O; GitHub API is covered in Feature #14 tests.

## Tasks

### Task 1: Write failing tests

**Files**: `src/services/normalizer.test.ts`

**Steps**:
1. Open the existing test file. Add a new `describe` block `'normalizeItem — Feature #32 trending classification'` after the existing tests.
2. Write tests for each Test Inventory row:
   - **T-32-01**: `makeRawItem({ metadata: { topics: ['machine-learning', 'python'], date: '2026-01-01' } })`, `normalizeItem(raw, 'github', mockLogger)` → `result.tags` deep equals `['machine-learning', 'python']`, no warn call contains 'tags' or 'topics'.
   - **T-32-02**: `metadata: { topics: [], date: '2026-01-01' }` → `result.tags` equals `[]`, no warn.
   - **T-32-03**: `metadata: { topics: ['nlp'], date: '2026-01-01' }` → `result.tags === ['nlp']` AND `result.sourceSpecific.topics === ['nlp']`.
   - **T-32-04**: news RawItem `metadata: { tags: ['ai', 'llm'], date: '2026-01-01' }` → `result.tags === ['ai', 'llm']`.
   - **T-32-05**: model_vendor RawItem `metadata: { tags: ['llm'], date: '2026-01-01' }` → `result.tags === ['llm']`.
   - **T-32-06**: `metadata: { topics: 'not-an-array', date: '2026-01-01' }` → `result.tags === []`, `mockLogger.warn` called with `{ field: 'topics', url: '...', value: 'not-an-array' }`.
   - **T-32-07**: `metadata: { date: '2026-01-01' }` (no topics key) → `result.tags === []`, `mockLogger.warn` NOT called with field='tags' or field='topics'.
   - **T-32-08**: `metadata: { topics: null, date: '2026-01-01' }` → `result.tags === []`, no warn.
   - **T-32-09**: `metadata: { topics: [], date: '2026-01-01' }` → `result.tags === []`, no warn (already covered by T-32-02; combine or keep separate).
   - **T-32-10**: `metadata: { topics: ['python'], date: '2026-01-01' }` → `result.tags === ['python']`.
   - **T-32-11**: `metadata: { topics: ['a'], tags: ['b'], date: '2026-01-01' }`, source='github' → `result.tags === ['a']`.
   - **T-32-12**: source='unknown' → `expect(() => normalizeItem(raw, 'unknown' as any, mockLogger)).toThrow('Unknown source type: unknown')` (regression guard — likely already passing but include for coverage).
3. Run: `npx vitest run src/services/normalizer.test.ts`
4. **Expected**: T-32-01 through T-32-11 FAIL (current code returns `[]` for github topics); T-32-12 PASSES (existing guard).

> Note: T-32-13 (INTG) requires a test file in the integration suite. Create `src/services/__tests__/normalizer-topics-integration.test.ts` with a real ContentRepository (test DB) that inserts a github item with topics and reads back `content.tags`. Run only if integration test infrastructure is available.

### Task 2: Implement minimal code

**Files**: `src/services/normalizer.ts`

**Steps**:
1. Modify the `extractTags` function signature to accept an optional `sourceType` parameter:
   ```typescript
   function extractTags(
     metadata: Record<string, unknown>,
     url: string,
     log: pino.Logger,
     sourceType?: string
   ): string[]
   ```
2. Add a github-path branch at the top of `extractTags` (before the existing `metadata.tags` logic):
   ```typescript
   if (sourceType === 'github') {
     const value = metadata.topics;
     if (value == null) {
       return [];
     }
     if (!Array.isArray(value)) {
       log.warn({ field: 'topics', url, value }, 'Invalid type for topics in raw item');
       return [];
     }
     return value as string[];
   }
   ```
3. In `normalizeItem`, update the call to `extractTags` to pass `source`:
   ```typescript
   tags: extractTags(metadata, raw.url, _log, source),
   ```
   This is on the line `tags: extractTags(metadata, raw.url, _log),` inside the return object.
4. Run: `npx vitest run src/services/normalizer.test.ts`
5. **Expected**: All tests PASS.

### Task 3: Coverage Gate

1. Run: `npx vitest run --coverage src/services/normalizer.ts`
2. Check thresholds: line ≥ 90%, branch ≥ 80%.
3. If below threshold: add tests for any uncovered branch (most likely the `null` vs `Array.isArray` distinction in the github path).
4. Record coverage output as evidence.

### Task 4: Refactor

1. Review `extractTags` for clarity. Consider renaming the github-path inner variable to make intent explicit (e.g., `topicsValue`).
2. Ensure JSDoc or inline comment on the `sourceType` parameter explains why github reads `topics` not `tags`.
3. Verify `extractGithubSpecific` still reads `metadata.topics` (it should — no change needed there).
4. Run: `npx vitest run` (full suite). All tests PASS.

### Task 5: Mutation Gate

1. Run: `npx stryker run --mutate src/services/normalizer.ts`
2. Check threshold: mutation score ≥ 80%.
3. If below: strengthen assertions in T-32-06 (check warn message text exactly), T-32-11 (confirm tags value is NOT 'b'), T-32-07 (confirm warn is NOT called for absent topics).
4. Record mutation output as evidence.

## Verification Checklist

- [x] All SRS acceptance criteria (AC-1, AC-2 from FR-002b) traced to Interface Contract postconditions
- [x] All SRS acceptance criteria traced to Test Inventory rows (AC-1 → T-32-01, T-32-10; AC-2 → T-32-02, T-32-07, T-32-08, T-32-09)
- [x] Algorithm pseudocode covers all non-trivial methods (`extractTags` github branch + default branch; `normalizeItem` source dispatch)
- [x] Boundary table covers all algorithm parameters (`metadata.topics`, `metadata.tags`, `sourceType`)
- [x] Error handling table covers all Raises entries (unknown source, non-array topics, non-array tags, null/absent topics)
- [x] Test Inventory negative ratio: 7/13 = 54% ≥ 40%
- [x] Visual Rendering Contract: N/A — ui: false
- [x] Each Visual Rendering Contract element has ≥1 UI/render row: N/A
- [x] Every skipped section has explicit "N/A — [reason]"
- [x] All functions/methods named in §4.1 that are touched by this feature have Test Inventory rows: `normalizeItem` (T-32-01 through T-32-12), `extractTags` (T-32-06, T-32-07, T-32-08, T-32-11)
