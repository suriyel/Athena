# Feature Detailed Design: Data Normalization (Feature #9)

**Date**: 2026-03-22
**Feature**: #9 — Data normalization (FR-008)
**Priority**: high
**Dependencies**: Feature #4 (SourceAdapter interface), Feature #8 (ContentRepository)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.2
**SRS Reference**: FR-008

## Context

This feature implements the `normalizeItem` function that transforms a `RawItem` (produced by any source adapter) into a `NormalizedItem` with a unified schema containing base fields, metadata fields, and source-specific fields stored as JSONB. This ensures all downstream processing (dedup, embedding, search) works with a consistent data shape regardless of the crawl source.

## Design Alignment

From § 4.2 — PipelineService class diagram and pipeline flow:

```mermaid
classDiagram
    class PipelineService {
        -adapterRegistry: SourceAdapterRegistry
        -contentRepo: ContentRepository
        -embeddingService: EmbeddingService
        -retryPolicy: RetryPolicy
        -logger: Logger
        +runDaily(): Promise~PipelineRunSummary~
        -processSource(adapter: SourceAdapter, config: SourceConfig): Promise~SourceResult~
        -normalizeItem(raw: RawItem, source: string): NormalizedItem
        -checkUrlDuplicate(url: string): Promise~boolean~
        -checkSemanticDuplicate(embedding: number[]): Promise~boolean~
    }

    class NormalizedItem {
        +title: string
        +url: string
        +source: string
        +content: string
        +date: Date
        +category: string
        +tags: string[]
        +author: string | null
        +language: string
        +summary: string
        +sourceSpecific: Record~string, unknown~
    }

    class RawItem {
        +title: string
        +url: string
        +content: string
        +metadata: Record~string, unknown~
    }

    PipelineService ..> NormalizedItem : produces
    SourceAdapter ..> RawItem : produces
```

- **Key classes**: `normalizeItem` pure function exported from `src/services/normalizer.ts`; `NormalizedItem` interface exported from same module; reuses `RawItem` from `src/adapters/types.ts`
- **Interaction flow**: `PipelineService.processSource` calls `normalizeItem(raw, source)` for each `RawItem` returned by an adapter's `fetch()` call
- **Third-party deps**: `pino` (logging — already installed)
- **Deviations**: The design shows `normalizeItem` as a private method of `PipelineService`. We extract it as a standalone pure function in `src/services/normalizer.ts` for independent testability. PipelineService will import and delegate to it. This is a structural refinement, not a behavioral deviation.

## SRS Requirement

### FR-008: Data Normalization

**Priority**: Must
**EARS**: The system shall normalize all crawled data into a unified schema before storage.

**Unified Schema** (see IFR-008 for storage details):

| Field Group | Fields | Applies To |
|-------------|--------|-----------|
| Base | title, url, source, content, date | All sources |
| Metadata | category, tags, author, language, summary | All sources |
| Source-specific (GitHub) | stars, forks, open_issues, topics | GitHub repositories |
| Source-specific (News) | publisher, section | News articles |
| Source-specific (Model Updates) | model_name, release_type | Model vendor blog posts |

**Acceptance Criteria**:
- Given a GitHub repository is crawled, then the normalized record contains all Base fields, all Metadata fields, and the GitHub source-specific fields
- Given a news article is crawled, then the normalized record contains all Base fields, all Metadata fields, and the News source-specific fields
- Given a model vendor blog post is crawled, then the normalized record contains all Base fields, all Metadata fields, and the Model Updates source-specific fields
- Given crawled data is missing a non-required field (e.g., no author), then the system sets it to null and logs a warning

## Component Data-Flow Diagram

> N/A — single-function feature; the normalizer is a pure function with one input (`RawItem` + `source` string) and one output (`NormalizedItem`). See Interface Contract below for the complete contract.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `normalizeItem` | `normalizeItem(raw: RawItem, source: SourceType): NormalizedItem` | `raw` is a valid `RawItem` with non-empty `title` and `url`; `source` is one of `'github' \| 'news' \| 'model_vendor'` | Returns a `NormalizedItem` with all base fields populated from `raw`, all metadata fields populated from `raw.metadata` (defaulting to `null`/`[]`/`''` for missing optional fields), and `sourceSpecific` containing only the fields defined for the given source type | `Error('Unknown source type: ...')` if `source` is not a recognized `SourceType` |
| `normalizeItem` | (same) | `raw.metadata` is missing optional metadata fields (author, tags, etc.) | Missing `author` set to `null` with warning logged; missing `tags` set to `[]`; missing `category`/`language`/`summary` set to `''` | (none — graceful degradation) |

**Design rationale**:
- `source` parameter is typed as `SourceType` (union) rather than `string` to leverage compile-time safety; runtime validation still performed for defensive programming
- `sourceSpecific` is populated with explicit keys per source type (not a raw passthrough) to guarantee schema consistency and prevent unbounded JSONB growth
- Missing optional metadata fields default to type-appropriate zero values (`null` for nullable, `''` for strings, `[]` for arrays) rather than `undefined`, ensuring consistent JSON serialization
- `date` defaults to `new Date()` when `raw.metadata.date` is missing, since every normalized item must have a timestamp

## Internal Sequence Diagram

> N/A — single pure function implementation. All error paths are documented in the Algorithm error handling table below. No internal method-to-method calls.

## Algorithm / Core Logic

### normalizeItem

#### Flow Diagram

```mermaid
flowchart TD
    A["Start: normalizeItem(raw, source)"] --> B{source known?}
    B -->|No| C["throw Error('Unknown source type')"]
    B -->|Yes| D[Extract base fields from raw]
    D --> E[Extract metadata from raw.metadata]
    E --> F{Any metadata field missing?}
    F -->|Yes| G[Set default + log warning per field]
    F -->|No| H[Extract source-specific fields]
    G --> H
    H --> I{source type?}
    I -->|github| J["Pick: stars, forks, open_issues, topics"]
    I -->|news| K["Pick: publisher, section"]
    I -->|model_vendor| L["Pick: model_name, release_type"]
    J --> M[Assemble NormalizedItem]
    K --> M
    L --> M
    M --> N[Return NormalizedItem]
```

#### Pseudocode

```
FUNCTION normalizeItem(raw: RawItem, source: SourceType) -> NormalizedItem
  // Step 1: Validate source type
  IF source NOT IN ['github', 'news', 'model_vendor']
    THROW Error('Unknown source type: ' + source)
  END IF

  // Step 2: Extract base fields
  title   = raw.title
  url     = raw.url
  content = raw.content
  date    = raw.metadata.date ? new Date(raw.metadata.date) : new Date()

  // Step 3: Extract metadata with defaults + warn on missing
  category = raw.metadata.category AS string  ?? '' (warn if missing)
  tags     = raw.metadata.tags AS string[]    ?? [] (warn if missing)
  author   = raw.metadata.author AS string    ?? null (warn if missing)
  language = raw.metadata.language AS string  ?? '' (warn if missing)
  summary  = raw.metadata.summary AS string   ?? '' (warn if missing)

  // Step 4: Extract source-specific fields
  sourceSpecific = {}
  SWITCH source
    CASE 'github':
      sourceSpecific.stars       = raw.metadata.stars       ?? null
      sourceSpecific.forks       = raw.metadata.forks       ?? null
      sourceSpecific.open_issues = raw.metadata.open_issues ?? null
      sourceSpecific.topics      = raw.metadata.topics      ?? []
    CASE 'news':
      sourceSpecific.publisher = raw.metadata.publisher ?? null
      sourceSpecific.section   = raw.metadata.section   ?? null
    CASE 'model_vendor':
      sourceSpecific.model_name   = raw.metadata.model_name   ?? null
      sourceSpecific.release_type = raw.metadata.release_type ?? null
  END SWITCH

  // Step 5: Assemble and return
  RETURN NormalizedItem {
    title, url, source, content, date,
    category, tags, author, language, summary,
    sourceSpecific
  }
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `raw.title` | 1 char | unbounded | Empty string `''` — accepted as-is (adapter responsibility) | Single character — accepted |
| `raw.url` | 1 char | unbounded | Empty string `''` — accepted as-is | Single character — accepted |
| `raw.content` | 0 chars | unbounded | Empty string `''` — accepted | Zero length — accepted |
| `raw.metadata` | `{}` (empty object) | unbounded keys | All metadata defaults applied, warnings logged | Empty object — all defaults |
| `raw.metadata.date` | any parseable date string | any parseable date string | Missing/undefined — defaults to `new Date()` | Invalid date string — results in Invalid Date; falls back to `new Date()` |
| `raw.metadata.tags` | `[]` (empty array) | unbounded | Missing — defaults to `[]` | Empty array — accepted as-is |
| `raw.metadata.stars` | `0` | `Number.MAX_SAFE_INTEGER` | Missing — `null` in sourceSpecific | Zero — accepted as `0` |
| `source` | one of 3 values | one of 3 values | Not applicable (required param) | Unrecognized string — throws Error |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Unknown source type | `source` not in `['github', 'news', 'model_vendor']` | Throw `Error('Unknown source type: <value>')` | Caller (PipelineService) catches and logs; skips item |
| Missing optional metadata field | `raw.metadata[field]` is `undefined` or `null` | Set type-appropriate default; log warning via `logger.warn({ field, source, url }, 'Missing optional field in raw item')` | Automatic — item still normalized |
| Invalid date in metadata | `new Date(raw.metadata.date)` produces `Invalid Date` | Fall back to `new Date()` and log warning | Automatic — item gets current timestamp |

## State Diagram

> N/A — `normalizeItem` is a stateless pure function. No state transitions to model.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T01 | happy path | VS-1, FR-008 AC-1 | GitHub RawItem: `{title:'repo', url:'https://gh.com/r', content:'desc', metadata:{stars:100, forks:20, topics:['ai'], category:'oss', tags:['ml'], author:'dev1', language:'en', summary:'A repo', date:'2026-01-01'}}`, source=`'github'` | NormalizedItem with `source='github'`, `sourceSpecific={stars:100, forks:20, open_issues:null, topics:['ai']}`, all base+metadata populated, `date` = `2026-01-01` | Missing source-specific extraction |
| T02 | happy path | FR-008 AC-2 | News RawItem: `{title:'Article', url:'https://news.com/a', content:'body', metadata:{publisher:'NYT', section:'tech', category:'news', tags:['ai'], author:'reporter', language:'en', summary:'sum', date:'2026-02-01'}}`, source=`'news'` | NormalizedItem with `source='news'`, `sourceSpecific={publisher:'NYT', section:'tech'}`, all base+metadata populated | Missing news source-specific branch |
| T03 | happy path | FR-008 AC-3 | Model vendor RawItem: `{title:'GPT-5', url:'https://openai.com/blog', content:'release', metadata:{model_name:'GPT-5', release_type:'major', category:'model', tags:['llm'], author:'OpenAI', language:'en', summary:'GPT-5 release', date:'2026-03-01'}}`, source=`'model_vendor'` | NormalizedItem with `source='model_vendor'`, `sourceSpecific={model_name:'GPT-5', release_type:'major'}`, all base+metadata populated | Missing model_vendor source-specific branch |
| T04 | negative | FR-008 AC-4 | RawItem with no author: `metadata:{}`, source=`'github'` | `author` is `null`, warning logged containing `'author'` | Missing null default for author |
| T05 | negative | §Interface Contract Raises | RawItem with `source='unknown_source'` | Throws `Error('Unknown source type: unknown_source')` | Missing source validation guard |
| T06 | negative | §Error Handling row 2 | RawItem with empty metadata `{}`, source=`'news'` | All metadata fields get defaults (`category=''`, `tags=[]`, `author=null`, `language=''`, `summary=''`); warnings logged for each missing field | Missing default assignments |
| T07 | negative | §Error Handling row 3 | RawItem with `metadata:{date:'not-a-date'}`, source=`'github'` | `date` is a valid Date (falls back to current time), warning logged | Missing invalid date guard |
| T08 | boundary | §Boundary table: metadata empty | RawItem with `metadata:{}`, source=`'github'` | `sourceSpecific={stars:null, forks:null, open_issues:null, topics:[]}`, all metadata defaults applied | Missing default for source-specific fields |
| T09 | boundary | §Boundary table: stars=0 | GitHub RawItem with `metadata:{stars:0, forks:0}`, source=`'github'` | `sourceSpecific.stars=0`, `sourceSpecific.forks=0` (not `null`) | Falsy-check bug treating `0` as missing |
| T10 | negative | §Boundary table: source | `source` as empty string `''` | Throws `Error('Unknown source type: ')` | Missing validation for empty string |
| T11 | negative | §Error Handling row 2 | RawItem with `metadata:{tags:'not-an-array'}`, source=`'github'` | `tags` defaults to `[]`, warning logged | Missing type-check on tags |
| T12 | happy path | VS-2, FR-008 AC-4 | RawItem with some metadata present (category, language) but author missing, source=`'news'` | `author=null` with warning; `category` and `language` preserved from metadata | Over-aggressive defaulting wiping present fields |
| T13 | negative | §Error Handling row 2 | RawItem with `metadata:{date:null}`, source=`'github'` | `date` falls back to `new Date()`, warning logged | Missing null-date guard |
| T14 | boundary | §Boundary table: tags empty | RawItem with `metadata:{tags:[]}`, source=`'github'` | `tags=[]` (accepted as-is, no warning for empty array) | False warning on empty but present array |
| T15 | negative | §Interface Contract | RawItem with `metadata:{author: 123}`, source=`'github'` | `author` set to `null`, warning logged (non-string author rejected) | Missing type-check on author |

**Negative test ratio**: 8 negative / 15 total = 53% (meets >= 40% requirement)

## Tasks

### Task 1: Write failing tests
**Files**: `src/services/normalizer.test.ts`
**Steps**:
1. Create test file with imports for `normalizeItem`, `NormalizedItem`, `RawItem`, and test utilities
2. Write test code for each row in Test Inventory:
   - Test T01: GitHub happy path — full metadata, verify all fields including sourceSpecific
   - Test T02: News happy path — full metadata, verify news-specific fields
   - Test T03: Model vendor happy path — full metadata, verify model-specific fields
   - Test T04: Missing author — verify null default and warning logged
   - Test T05: Unknown source type — verify Error thrown
   - Test T06: Empty metadata for news — verify all defaults applied
   - Test T07: Invalid date string — verify fallback to current date
   - Test T08: Empty metadata for GitHub — verify sourceSpecific defaults
   - Test T09: Stars=0 boundary — verify zero is not treated as missing
   - Test T10: Empty string source — verify Error thrown
   - Test T11: Non-array tags — verify default to []
   - Test T12: Partial metadata — verify present fields preserved
   - Test T13: Null date — verify fallback
   - Test T14: Empty tags array — verify accepted without warning
   - Test T15: Non-string author — verify null default
3. Run: `npx vitest run`
4. **Expected**: All tests FAIL (module `src/services/normalizer.ts` does not exist yet)

### Task 2: Implement minimal code
**Files**: `src/services/normalizer.ts`
**Steps**:
1. Define `NormalizedItem` interface per § Interface Contract
2. Implement `normalizeItem(raw: RawItem, source: SourceType): NormalizedItem` per § Algorithm pseudocode:
   - Validate source type; throw on unknown
   - Extract base fields (title, url, content) directly from raw
   - Parse date from `raw.metadata.date` with Invalid Date fallback
   - Extract metadata fields with defaults and logger.warn for each missing/invalid field
   - Switch on source type to build sourceSpecific object
   - Return assembled NormalizedItem
3. Export `normalizeItem` and `NormalizedItem` from module
4. Add re-export from `src/services/index.ts`
5. Run: `npx vitest run`
6. **Expected**: All 15 tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage`
2. Check thresholds: line >= 90%, branch >= 80%
3. If below: return to Task 1 to add missing tests.
4. Record coverage output as evidence.

### Task 4: Refactor
1. Extract source-specific field maps into a constant lookup table (`SOURCE_SPECIFIC_FIELDS`) to reduce switch/case duplication
2. Extract metadata field extraction into a helper if warranted
3. Run full test suite: `npx vitest run`
4. All tests PASS.

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate='src/services/normalizer.ts'`
2. Check threshold: mutation score >= 80%
3. If below: strengthen assertions (e.g., verify exact warning messages, check sourceSpecific key completeness).
4. Record mutation output as evidence.

### Task 6: Create example
1. Create `examples/09-data-normalization.ts` demonstrating normalizeItem with each source type
2. Update `examples/README.md` with entry for example 09
3. Run example to verify: `npx tsx examples/09-data-normalization.ts`

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions
  - VS-1 (GitHub normalization) → T01, Interface Contract postcondition on sourceSpecific
  - VS-2 (missing author warning) → T04, T12, Interface Contract postcondition on defaults
  - VS-3 (model vendor normalization) → T03, Interface Contract postcondition on sourceSpecific
- [x] All verification_steps traced to Test Inventory rows
  - VS-1 → T01
  - VS-2 → T04, T12
  - VS-3 → T03
- [x] Algorithm pseudocode covers all non-trivial methods (normalizeItem — only method)
- [x] Boundary table covers all algorithm parameters (raw.title, raw.url, raw.content, raw.metadata, metadata.date, metadata.tags, metadata.stars, source)
- [x] Error handling table covers all Raises entries (unknown source type, missing metadata fields, invalid date)
- [x] Test Inventory negative ratio >= 40% (53%)
- [x] Every skipped section has explicit "N/A — [reason]"
