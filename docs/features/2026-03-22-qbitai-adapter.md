# Feature Detailed Design: QbitaiAdapter (Feature #26)

**Date**: 2026-03-22
**Feature**: #26 — QbitaiAdapter
**Priority**: medium
**Dependencies**: Feature #8 (SourceAdapter interface / types)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.3
**SRS Reference**: FR-005, IFR-005

## Context

QbitaiAdapter scrapes the Chinese AI news site qbitai.com (量子位) using cheerio, implementing the `SourceAdapter` interface. It follows the GenericBlogAdapter CSS-selector-driven pattern established in § 4.3: CSS selectors from `SourceConfig` drive HTML extraction, producing `RawItem[]` with Chinese-language title, url, content, and metadata fields.

## Design Alignment

### System Design § 4.3 — Source Adapters

The system design specifies that `GenericBlogAdapter` uses CSS selectors from config to extract data, covering qbitai.com among other sites. Each adapter implements the `SourceAdapter` interface with `name`, `type`, and `fetch(config)`. Config format: `{ url, selectors: { title, content, date, author }, headers, rateLimit }`. Adapters use undici for HTTP and cheerio for HTML parsing.

```mermaid
classDiagram
    class SourceAdapter {
        <<interface>>
        +name: string
        +type: SourceType
        +fetch(config: SourceConfig): Promise~RawItem[]~
    }

    class QbitaiAdapter {
        +name: "qbitai"
        +type: "news"
        +fetch(config: SourceConfig): Promise~RawItem[]~
        -parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string): RawItem[]
    }

    SourceAdapter <|.. QbitaiAdapter
```

- **Key classes**: `QbitaiAdapter` implementing `SourceAdapter`; reuses `CSSSelectors` type from almosthuman-adapter
- **Interaction flow**: `fetch(config)` -> HTTP GET -> `parseWithSelectors(html, selectors, baseUrl)` -> `RawItem[]`
- **Third-party deps**: `cheerio` (HTML parsing), `undici` (HTTP fetch, injected)
- **Deviations**: None — follows the same pattern as `AlmostHumanAdapter` (Feature #25) and `AieraAdapter` (Feature #24)

## SRS Requirement

### FR-005: Scheduled Data Collection

**Priority**: Must
**EARS**: The system shall crawl all configured data sources once per day at a configurable fixed time.
**Acceptance Criteria**:
- Given a configured schedule time of 02:00 UTC, when the clock reaches 02:00 UTC, then the system begins crawling all configured data sources sequentially
- Given a data source fetch fails, when the system retries, then it uses exponential backoff (1s, 4s, 16s) with a maximum of 3 retries
- Given a data source remains unavailable after 3 retries, then the system logs the error and skips to the next data source
- Given all data sources have been processed (success or skipped), then the system logs a summary with counts of success/failure per source

### IFR-005: Chinese AI News Sites

| ID | External System | Direction | Protocol | Data Format |
|----|----------------|-----------|----------|-------------|
| IFR-005 | Chinese AI News Sites (aiera.com.cn, almosthuman.cn, qbitai.com) | Outbound | HTTPS (HTML scraping) | HTML -> parsed JSON |

### Feature Verification Steps

- VS-1: Given a valid qbitai.com HTML page, when `QbitaiAdapter.fetch(config)` is called, then it returns `RawItem[]` with Chinese-language title, url, content, and metadata

## Component Data-Flow Diagram

N/A — single-class feature, see Interface Contract below. `QbitaiAdapter` is a single class with one public method (`fetch`) delegating to one private method (`parseWithSelectors`). No internal component collaboration beyond this.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `fetch` | `fetch(config: SourceConfig): Promise<RawItem[]>` | Given `config.config` is non-null and contains `selectors` with at least a `title` property | Returns `RawItem[]` where each item has non-empty `title`, non-empty `url`, `content` (string, may be empty), and `metadata` with `author` (string or null) and `date` (string or null). Items with empty title or missing href are excluded. | `Error('Qbitai fetch failed: no selectors configured')` when `config.config` is null/undefined or `selectors.title` is falsy; `Error('Qbitai fetch failed: HTTP {status} {statusText}')` when HTTP response is not ok; propagates network errors from fetch function |
| `parseWithSelectors` (private) | `parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string): RawItem[]` | `html` is a string (may be empty); `selectors.title` is non-empty; `baseUrl` is a string | Returns `RawItem[]` parsed from HTML. Articles with empty title or no href are skipped. Relative URLs are resolved against `baseUrl` origin. | None (returns empty array on no matches) |

**Design rationale**:
- Constructor accepts optional `fetchFn` for dependency injection / testability (same pattern as AlmostHumanAdapter)
- Default URL is `https://qbitai.com/` — overridden by `config.config.url`
- `parseWithSelectors` follows the same GenericBlogAdapter CSS-selector-driven pattern from § 4.3 used by AlmostHumanAdapter and AieraAdapter

## Internal Sequence Diagram

N/A — single-class implementation, error paths documented in Algorithm error handling table below. The class has one public method calling one private method with no cross-object delegation.

## Algorithm / Core Logic

### fetch(config)

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: fetch config] --> B{config.config has selectors.title?}
    B -->|No| C[Throw: no selectors configured]
    B -->|Yes| D[Resolve URL: config.url or DEFAULT_URL]
    D --> E[Merge headers: User-Agent + config headers]
    E --> F[HTTP GET url with headers]
    F --> G{response.ok?}
    G -->|No| H[Throw: HTTP status error]
    G -->|Yes| I[Get response text]
    I --> J[parseWithSelectors html, selectors, url]
    J --> K[Return RawItem array]
```

### parseWithSelectors(html, selectors, baseUrl)

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: load HTML with cheerio] --> B[Resolve baseOrigin from baseUrl]
    B --> C{baseUrl valid?}
    C -->|No| D[baseOrigin = empty string]
    C -->|Yes| E[baseOrigin = URL origin]
    D --> F[Select article containers]
    E --> F
    F --> G{For each container}
    G --> H[Extract title text via selectors.title]
    H --> I{title empty?}
    I -->|Yes| J[Skip this container]
    I -->|No| K[Extract href from link selector or fallback to a tag]
    K --> L{href missing?}
    L -->|Yes| J
    L -->|No| M{href starts with http?}
    M -->|Yes| N[url = href]
    M -->|No| O[url = baseOrigin + href]
    N --> P[Extract content, author, date via selectors]
    O --> P
    P --> Q[Push RawItem to results]
    Q --> G
    G -->|Done| R[Return results array]
```

#### Pseudocode

```
FUNCTION fetch(config: SourceConfig) -> Promise<RawItem[]>
  // Step 1: Validate selectors
  cfg = config.config as Record
  selectors = cfg?.selectors as CSSSelectors
  IF NOT selectors OR NOT selectors.title THEN
    THROW Error("Qbitai fetch failed: no selectors configured")

  // Step 2: Resolve URL
  url = cfg.url OR DEFAULT_URL ("https://qbitai.com/")

  // Step 3: Build headers and fetch
  headers = merge("User-Agent: Mozilla/5.0 (compatible; Athena/1.0)", cfg.headers)
  response = await fetchFn(url, { headers })

  // Step 4: Check response
  IF NOT response.ok THEN
    THROW Error("Qbitai fetch failed: HTTP {status} {statusText}")

  // Step 5: Parse HTML
  html = await response.text()
  RETURN parseWithSelectors(html, selectors, url)
END

FUNCTION parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string) -> RawItem[]
  $ = cheerio.load(html)
  articleSelector = selectors.article OR "article"
  containers = $(articleSelector)
  results = []

  // Resolve base origin for relative URLs
  TRY baseOrigin = new URL(baseUrl).origin
  CATCH baseOrigin = ""

  FOR EACH container IN containers
    title = container.find(selectors.title).first().text().trim()
    IF title is empty THEN CONTINUE

    // Link resolution: explicit link selector > title a > container a
    IF selectors.link THEN linkEl = container.find(selectors.link).first()
    ELSE linkEl = titleEl.find("a").first() OR container.find("a").first()
    href = linkEl.attr("href")
    IF NOT href THEN CONTINUE

    // URL resolution
    IF href starts with "http" THEN url = href
    ELSE url = baseOrigin + href

    // Optional fields
    content = selectors.content ? container.find(selectors.content).text().trim() : ""
    author = selectors.author ? container.find(selectors.author).text().trim() OR null : null
    date = selectors.date ? container.find(selectors.date).text().trim() OR null : null

    results.push({ title, url, content, metadata: { author, date } })
  END FOR

  RETURN results
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `config.config` | valid object with selectors | N/A | null/undefined -> throws "no selectors configured" | object without `selectors` key -> throws |
| `selectors.title` | non-empty string | N/A | falsy -> throws "no selectors configured" | empty string -> throws |
| `config.config.url` | valid URL string | N/A | missing/undefined -> uses DEFAULT_URL | invalid URL string -> HTTP fetch may fail (propagated) |
| `html` | empty string | arbitrarily large HTML | empty string -> returns `[]` | HTML with no matching selectors -> returns `[]` |
| `href` | relative path "/" | full absolute URL | missing attr -> article skipped | relative path resolved with baseOrigin |
| `baseUrl` | valid URL | N/A | invalid string -> baseOrigin becomes "" | valid URL -> origin extracted |
| `title` (extracted) | single character | long text | empty/whitespace-only -> article skipped | whitespace-padded -> trimmed |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| No selectors configured | `!selectors \|\| !selectors.title` | `Error('Qbitai fetch failed: no selectors configured')` | Caller fixes config |
| HTTP non-ok response | `!response.ok` | `Error('Qbitai fetch failed: HTTP {status} {statusText}')` | Caller retries with backoff (FR-005) |
| Network error (ECONNREFUSED, timeout, etc.) | fetchFn rejects | Error propagated as-is | Caller retries with backoff (FR-005) |
| Invalid base URL | `new URL(baseUrl)` throws | `baseOrigin` set to empty string; relative URLs become path-only | Graceful degradation |
| Article missing title | `title.trim()` is empty | Article skipped silently | No action needed |
| Article missing href | `linkEl.attr('href')` is undefined | Article skipped silently | No action needed |

## State Diagram

N/A — stateless feature. `QbitaiAdapter` holds no mutable state; each `fetch()` call is independent.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T01 | happy path | VS-1, FR-005 | 3 articles with Chinese titles (e.g. "量子位发布AI报告"), urls, content, authors, dates in valid HTML | Returns `RawItem[3]` with correct Chinese-language title, url, content, metadata.author, metadata.date for each | Wrong selector extraction or missing field mapping |
| T02 | happy path | VS-1, §Interface Contract | Custom CSS selectors in config (different class names, e.g. `.qbit-title`, `.qbit-content`) | Returns items parsed using custom selectors | Hardcoded selectors instead of config-driven |
| T03 | happy path | VS-1, §Interface Contract | Minimal selectors (only title provided, no content/author/date) | Returns items with content="", author=null, date=null | Missing default handling for optional selectors |
| T04 | happy path | §Interface Contract | Adapter instantiated | `name === "qbitai"`, `type === "news"` | Wrong adapter identity constants |
| T05 | error | §Interface Contract Raises | `config.config = null` | Throws "Qbitai fetch failed: no selectors configured" | Missing null guard on config |
| T06 | error | §Interface Contract Raises | selectors object without `title` key | Throws "Qbitai fetch failed: no selectors configured" | Missing title selector validation |
| T07 | error | §Interface Contract Raises | HTTP 503 response | Throws error containing "503" | Missing HTTP status check |
| T08 | error | §Error Handling | fetchFn rejects with ECONNREFUSED | Error propagated with "ECONNREFUSED" | Swallowed network errors |
| T09 | boundary | §Boundary Decisions (html) | Empty HTML string, valid config | Returns `[]` | Crash on empty input |
| T10 | boundary | §Boundary Decisions (title) | HTML with one valid article and one with empty title | Returns only the valid article (length 1) | Missing empty-title skip |
| T11 | boundary | §Boundary Decisions (href) | HTML with article title but no anchor/href | Returns `[]` | Missing href skip |
| T12 | boundary | §Boundary Decisions (href, baseUrl) | Relative URL `/2026/ai-news` with base `https://qbitai.com/` | URL resolved to `https://qbitai.com/2026/ai-news` | Broken relative URL resolution |
| T13 | boundary | §Boundary Decisions (config.config.url) | config.config.url is undefined | fetchFn called with DEFAULT_URL `https://qbitai.com/` | Missing default URL fallback |
| T14 | happy path | §Interface Contract | Custom headers `{ 'X-Custom': 'val' }` in config | fetchFn called with merged headers including User-Agent and X-Custom | Headers not merged |
| T15 | error | §Interface Contract Raises | `config.config = undefined` | Throws "Qbitai fetch failed: no selectors configured" | Missing undefined guard |
| T16 | happy path | §Interface Contract | Explicit `link` selector in config | URL extracted from link selector element | Link selector ignored |
| T17 | boundary | §Boundary Decisions (baseUrl) | Invalid base URL string `"not-a-valid-url"` | Relative href returned as-is (baseOrigin = "") | Crash on invalid URL |
| T18 | boundary | §Boundary Decisions (author, date) | Selectors for author/date present but match nothing in HTML | Returns item with `author: null`, `date: null` | Empty string instead of null for unmatched optional fields |

**Negative test ratio**: 10 negative tests (T05, T06, T07, T08, T09, T10, T11, T15, T17, T18) out of 18 total = 56% (>= 40% threshold)

## Tasks

### Task 1: Write failing tests
**Files**: `src/adapters/__tests__/qbitai-adapter.test.ts`
**Steps**:
1. Create test file with imports from vitest, QbitaiAdapter, SourceConfig type
2. Write helper functions: `makeConfig()`, `makeArticle()`, `makeHtml()`, `makeFetchFn()` — same pattern as almosthuman-adapter tests but with qbitai defaults (url: `https://qbitai.com/`, name: `qbitai`)
3. Write test cases for each row in Test Inventory (T01-T18):
   - T01: 3 Chinese articles -> `RawItem[3]` with correct fields
   - T02: custom selectors -> items parsed with custom classes
   - T03: minimal selectors -> defaults for optional fields
   - T04: adapter identity (`name === "qbitai"`, `type === "news"`)
   - T05: config.config null -> throws "Qbitai fetch failed: no selectors configured"
   - T06: selectors without title -> throws "Qbitai fetch failed: no selectors configured"
   - T07: HTTP 503 -> throws with "503"
   - T08: network error -> propagated
   - T09: empty HTML -> `[]`
   - T10: empty title article skipped
   - T11: missing href article skipped
   - T12: relative URL resolved to `https://qbitai.com/2026/ai-news`
   - T13: missing URL uses default `https://qbitai.com/`
   - T14: custom headers merged
   - T15: config.config undefined -> throws
   - T16: explicit link selector
   - T17: invalid base URL graceful
   - T18: unmatched optional selectors -> null
4. Run: `npx vitest run src/adapters/__tests__/qbitai-adapter.test.ts`
5. **Expected**: All tests FAIL (QbitaiAdapter does not exist yet)

### Task 2: Implement minimal code
**Files**: `src/adapters/qbitai-adapter.ts`
**Steps**:
1. Create `QbitaiAdapter` class implementing `SourceAdapter` with `name = "qbitai"` and `type = "news"`
2. Implement constructor accepting optional `fetchFn` parameter (same as AlmostHumanAdapter)
3. Import `CSSSelectors` from `almosthuman-adapter.ts` (shared type)
4. Implement `fetch(config)` method per Algorithm pseudocode:
   - Validate selectors exist with title
   - Resolve URL with DEFAULT_URL = `https://qbitai.com/`
   - Merge headers and call fetchFn
   - Check response.ok
   - Call parseWithSelectors
5. Implement private `parseWithSelectors(html, selectors, baseUrl)` per Algorithm pseudocode:
   - cheerio.load, select containers, iterate
   - Extract title, link, content, author, date using selectors
   - Skip empty title / missing href
   - Resolve relative URLs
6. Run: `npx vitest run src/adapters/__tests__/qbitai-adapter.test.ts`
7. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/adapters/__tests__/qbitai-adapter.test.ts`
2. Check thresholds: line >= 90%, branch >= 80%
3. If below: add tests targeting uncovered lines/branches, return to Task 1
4. Record coverage output as evidence

### Task 4: Refactor
1. Review for code duplication with AlmostHumanAdapter and AieraAdapter (all share identical `parseWithSelectors` logic)
2. Consider extracting shared logic if warranted, but do NOT change public API
3. Ensure error message prefix is "Qbitai" (not "AlmostHuman" or "Aiera")
4. Run: `npx vitest run src/adapters/__tests__/qbitai-adapter.test.ts` — all tests PASS

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate 'src/adapters/qbitai-adapter.ts'`
2. Check threshold: mutation score >= 80%
3. If below: add stronger assertions to tests (exact values, boundary checks)
4. Record mutation output as evidence

### Task 6: Create example
1. Create `examples/26-qbitai-adapter.ts` demonstrating adapter usage with mock fetch
2. Update `examples/README.md` with entry for example 26
3. Run example to verify: `npx tsx examples/26-qbitai-adapter.ts`

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1 -> fetch postconditions)
- [x] All verification_steps traced to Test Inventory rows (VS-1 -> T01, T02, T03)
- [x] Algorithm pseudocode covers all non-trivial methods (fetch, parseWithSelectors)
- [x] Boundary table covers all algorithm parameters (config.config, selectors.title, url, html, href, baseUrl, title)
- [x] Error handling table covers all Raises entries (no selectors, HTTP error, network error, invalid URL, missing title, missing href)
- [x] Test Inventory negative ratio >= 40% (56%)
- [x] Every skipped section has explicit "N/A — [reason]" (Component Data-Flow, Internal Sequence, State Diagram)
