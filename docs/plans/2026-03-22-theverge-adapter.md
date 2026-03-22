# Feature Detailed Design: TheVergeAdapter (Feature #22)

**Date**: 2026-03-22
**Feature**: #22 — TheVergeAdapter
**Priority**: medium
**Dependencies**: Feature #8 (SourceAdapter interface + Registry)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.3
**SRS Reference**: FR-008 (Data Normalization), IFR-004 (Tech News Sites scraping), NFR-002 (Portability — config-driven extensibility)

## Context

TheVergeAdapter scrapes The Verge AI/tech section using cheerio and CSS selectors from configuration, returning `RawItem[]` with title, url, content, and metadata. It follows the identical GenericBlogAdapter / TechCrunchAdapter pattern established in the system design — a config-driven adapter using injectable fetch and `cheerio`-based HTML parsing.

## Design Alignment

### System Design § 4.3 — Source Adapters

```mermaid
classDiagram
    class SourceAdapter {
        <<interface>>
        +name: string
        +type: SourceType
        +fetch(config: SourceConfig): Promise~RawItem[]~
    }

    class GenericBlogAdapter {
        +name: string
        +type: SourceType
        +fetch(config): Promise~RawItem[]~
        -parseWithSelectors(html: string, selectors: CSSSelectors): RawItem[]
    }

    SourceAdapter <|.. GenericBlogAdapter
```

- **Key classes**: `TheVergeAdapter` implements `SourceAdapter` using the GenericBlogAdapter pattern (same as `TechCrunchAdapter`). Contains `fetch(config)` (public) and `parseWithSelectors(html, selectors, baseUrl)` (private).
- **Interaction flow**: `fetch(config)` → extract selectors from config → HTTP GET via injected `fetchFn` → `parseWithSelectors(html, selectors, baseUrl)` → return `RawItem[]`
- **Third-party deps**: `cheerio` (HTML parsing), `undici` (HTTP fetch, injected)
- **Deviations**: None. TheVergeAdapter is structurally identical to TechCrunchAdapter, differing only in `name`, `DEFAULT_URL`, and error message prefix.

## SRS Requirement

### FR-008: Data Normalization

**Priority**: Must
**EARS**: The system shall normalize all crawled data into a unified schema before storage.

All source adapters, including TheVergeAdapter, must return data conforming to the `RawItem` interface: `{ title: string, url: string, content: string, metadata: Record<string, unknown> }`.

### IFR-004: Tech News Sites

| ID | External System | Direction | Protocol | Data Format |
|----|----------------|-----------|----------|-------------|
| IFR-004 | Tech News Sites (HackerNews, TechCrunch, The Verge, Ars Technica) | Outbound | HTTPS (HTML scraping) | HTML → parsed JSON |

### NFR-002: Portability — Config-driven extensibility

Adding a new data source requires only configuration file changes, no code changes. TheVergeAdapter follows the GenericBlogAdapter pattern where CSS selectors are supplied via `source_configs.config` JSONB.

### Verification Steps (from feature-list.json)

- **VS-1**: Given a valid The Verge HTML page, when `TheVergeAdapter.fetch(config)` is called, then it returns `RawItem[]` with title, url, content, and metadata.

## Component Data-Flow Diagram

N/A — single-class feature, see Interface Contract below. TheVergeAdapter is a single class with one public method (`fetch`) that delegates to one private method (`parseWithSelectors`). No internal component collaboration.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `fetch` | `fetch(config: SourceConfig): Promise<RawItem[]>` | Given a `SourceConfig` with `config.selectors` containing at least a `title` CSS selector | Returns `RawItem[]` where each item has non-empty `title`, valid `url` (absolute), `content` (string, may be empty), and `metadata` with `author` (string\|null) and `date` (string\|null). Articles missing title or href are silently skipped. | `Error('TheVerge fetch failed: no selectors configured')` when `config.config` is null/undefined or `selectors.title` is falsy; `Error('TheVerge fetch failed: HTTP {status} {statusText}')` when HTTP response is not ok; Network errors from `fetchFn` propagate unchanged. |
| `parseWithSelectors` (private) | `parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string): RawItem[]` | `html` is a string (may be empty); `selectors.title` is defined; `baseUrl` is a URL string | Returns `RawItem[]` with zero or more items. Relative hrefs resolved against `baseUrl` origin. Items without title or href are excluded. | None — returns empty array for unparseable/empty HTML. |

**Design rationale**:
- `fetchFn` is injectable via constructor to enable unit testing without real HTTP calls (same pattern as TechCrunchAdapter).
- Default URL points to `https://www.theverge.com/ai-artificial-intelligence` as the AI section landing page.
- Error messages prefixed with "TheVerge" to distinguish from other adapters sharing the same pattern.

## Internal Sequence Diagram

N/A — single-class implementation, error paths documented in Algorithm error handling table below. The class has only two methods (`fetch` calling `parseWithSelectors`), which is trivial delegation not worth diagramming.

## Algorithm / Core Logic

### fetch(config)

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: fetch called] --> B{config.config?.selectors?.title exists?}
    B -->|No| C[Throw: no selectors configured]
    B -->|Yes| D[Extract url from config or use DEFAULT_URL]
    D --> E[Merge config headers with default User-Agent]
    E --> F[Call fetchFn with url and headers]
    F --> G{response.ok?}
    G -->|No| H[Throw: HTTP status error]
    G -->|Yes| I[Get response text]
    I --> J[Call parseWithSelectors]
    J --> K[Return RawItem array]
```

#### Pseudocode

```
FUNCTION fetch(config: SourceConfig) -> Promise<RawItem[]>
  // Step 1: Validate selectors
  cfg = config.config as Record
  selectors = cfg?.selectors as CSSSelectors
  IF !selectors OR !selectors.title THEN
    THROW Error("TheVerge fetch failed: no selectors configured")

  // Step 2: Determine URL
  url = cfg?.url OR DEFAULT_URL  // "https://www.theverge.com/ai-artificial-intelligence"

  // Step 3: Build headers and fetch
  headers = { "User-Agent": "Mozilla/5.0 (compatible; Athena/1.0)", ...cfg?.headers }
  response = AWAIT fetchFn(url, { headers })

  // Step 4: Validate response
  IF !response.ok THEN
    THROW Error("TheVerge fetch failed: HTTP {status} {statusText}")

  // Step 5: Parse HTML
  html = AWAIT response.text()
  RETURN parseWithSelectors(html, selectors, url)
END
```

### parseWithSelectors(html, selectors, baseUrl)

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: parseWithSelectors] --> B[Load HTML with cheerio]
    B --> C[Select article containers]
    C --> D{More containers?}
    D -->|No| E[Return results array]
    D -->|Yes| F[Find title element via selectors.title]
    F --> G{title text non-empty?}
    G -->|No| H[Skip this container]
    H --> D
    G -->|Yes| I[Find link element]
    I --> J{href exists?}
    J -->|No| H
    J -->|Yes| K{href starts with http?}
    K -->|Yes| L[url = href]
    K -->|No| M[url = baseOrigin + href]
    L --> N[Extract optional content, author, date]
    M --> N
    N --> O[Push RawItem to results]
    O --> D
```

#### Pseudocode

```
FUNCTION parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string) -> RawItem[]
  $ = cheerio.load(html)
  articleSelector = selectors.article OR "article"
  containers = $(articleSelector)
  results = []

  // Resolve base origin for relative URLs
  TRY baseOrigin = new URL(baseUrl).origin
  CATCH baseOrigin = ""

  FOR EACH container IN containers
    // Extract title
    titleEl = container.find(selectors.title).first()
    title = titleEl.text().trim()
    IF !title THEN CONTINUE

    // Extract URL
    linkEl = selectors.link ? container.find(selectors.link).first()
             : titleEl.find('a').first() OR container.find('a').first()
    href = linkEl.attr('href')
    IF !href THEN CONTINUE

    url = href.startsWith('http') ? href : baseOrigin + href

    // Extract optional fields
    content = selectors.content ? container.find(selectors.content).text().trim() : ""
    author = selectors.author ? container.find(selectors.author).text().trim() OR null : null
    date = selectors.date ? container.find(selectors.date).text().trim() OR null : null

    results.push({ title, url, content, metadata: { author, date } })

  RETURN results
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `config.config` | valid object with selectors | N/A | null/undefined → throws "no selectors configured" | Object with empty selectors → throws "no selectors configured" |
| `config.config.selectors` | `{ title: "h2" }` (minimal) | full set with article, title, link, content, author, date | undefined → throws "no selectors configured" | `{ title: "" }` (falsy) → throws |
| `config.config.url` | valid URL string | N/A | undefined/empty → uses DEFAULT_URL | Valid URL used as-is |
| `config.config.headers` | `{}` (empty) | N/A | undefined → no extra headers, default User-Agent only | Merged with default User-Agent |
| `html` (to parseWithSelectors) | empty string `""` | large HTML document | `""` → returns `[]` | HTML with no matching selectors → returns `[]` |
| `href` attribute | relative path `/path` | absolute URL `https://...` | missing → article skipped | Relative resolved via baseOrigin |
| `title` text | single character | long text | empty string → article skipped | Whitespace-only → trimmed to empty → skipped |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| No selectors configured | `!selectors \|\| !selectors.title` check at start of `fetch()` | `Error('TheVerge fetch failed: no selectors configured')` | Caller must fix config in `source_configs` table |
| HTTP error response | `!response.ok` after `fetchFn` call | `Error('TheVerge fetch failed: HTTP {status} {statusText}')` | Caller retries with exponential backoff (FR-005) |
| Network error (ECONNREFUSED, timeout, etc.) | `fetchFn` rejects | Error propagates unchanged to caller | Caller retries with exponential backoff (FR-005) |
| HTML has no matching articles | `containers.length === 0` | Returns empty `RawItem[]` — no error | Caller handles empty result gracefully |
| Article missing title | `title.trim()` is empty | Article silently skipped | No recovery needed — data quality filter |
| Article missing href | `linkEl.attr('href')` is undefined | Article silently skipped | No recovery needed — data quality filter |
| Invalid baseUrl for URL resolution | `new URL(baseUrl)` throws | `baseOrigin` defaults to `""`, relative URLs become relative paths | Relative URLs may be malformed; config should provide valid URL |

## State Diagram

N/A — stateless feature. TheVergeAdapter holds no mutable state between calls. Each `fetch()` invocation is independent.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T01 | happy path | VS-1, FR-008 | HTML with 3 `<article>` elements containing title, link, content, author, date matching configured selectors | Returns 3 `RawItem`s with correct title, url, content, metadata.author, metadata.date | Wrong field extraction or missing fields in RawItem |
| T02 | happy path | VS-1 | HTML with custom CSS selectors (non-default article/title/content/author/date classes) | Returns items using custom selectors | Hardcoded selectors ignoring config |
| T03 | happy path | VS-1, FR-008 | Config with only `title` selector (minimal); HTML with one article | Returns 1 item with `content: ""`, `metadata.author: null`, `metadata.date: null` | Missing defaults for optional fields |
| T04 | happy path | §Interface Contract | Construct adapter, check `name` and `type` properties | `name === "theverge"`, `type === "news"` | Wrong adapter identity |
| T05 | error | §Interface Contract Raises | Config with `config: null` | Throws `Error` with message containing "no selectors configured" | Missing null check on config |
| T06 | error | §Interface Contract Raises | Config with `selectors: {}` (no title) | Throws `Error` with message containing "no selectors configured" | Missing title selector validation |
| T07 | error | §Interface Contract Raises | Config with selectors; fetchFn returns `{ ok: false, status: 503, statusText: "Service Unavailable" }` | Throws `Error` with message containing "503" | Missing HTTP status check |
| T08 | error | §Interface Contract Raises | fetchFn rejects with `Error('ECONNREFUSED')` | Throws `Error` with message "ECONNREFUSED" | Swallowing network errors |
| T09 | boundary | §Algorithm boundary table (html empty) | Valid config; fetchFn returns `{ ok: true, text: "" }` | Returns `[]` | Crash on empty HTML |
| T10 | boundary | §Algorithm boundary table (title empty) | HTML with 2 articles: one with title, one with empty title text | Returns 1 item (skips empty title) | Including articles with no title |
| T11 | boundary | §Algorithm boundary table (href missing) | HTML with article that has title text but no `<a>` href | Returns `[]` | Including articles with no URL |
| T12 | boundary | §Algorithm boundary table (href relative) | HTML with article having `href="/2026/ai-post"` (relative) | Returns item with URL starting with `https://` and containing `/2026/ai-post` | Not resolving relative URLs |
| T13 | boundary | §Algorithm boundary table (url missing from config) | Config with `url: undefined`; valid selectors | fetchFn called with DEFAULT_URL `https://www.theverge.com/ai-artificial-intelligence` | Crash on missing URL |
| T14 | boundary | §Algorithm boundary table (headers) | Config with custom `headers: { "X-Custom": "val" }` | fetchFn called with merged headers including both User-Agent and X-Custom | Overwriting default headers |
| T15 | error | §Interface Contract Raises (config.config undefined) | Config with `config: undefined` | Throws `Error` with message containing "no selectors configured" | Missing undefined check |
| T16 | boundary | §Algorithm boundary table (selectors match nothing) | HTML with articles but selectors that match no elements for author/date | Returns items with `metadata.author: null`, `metadata.date: null` | Crash when optional selectors match nothing |

**Negative test count**: T05, T06, T07, T08, T09, T10, T11, T12, T15, T16 = 10 out of 16 = **62.5%** (threshold: >= 40%)

## Tasks

### Task 1: Write failing tests
**Files**: `src/adapters/theverge-adapter.test.ts`
**Steps**:
1. Create test file with imports from `vitest` and `TheVergeAdapter` (to be created)
2. Create helper functions: `makeConfig()`, `makeArticle()`, `makeHtml()`, `makeFetchFn()` — following TechCrunchAdapter test patterns
3. Write test cases for each row in Test Inventory (T01–T16):
   - T01: 3-article happy path with all fields
   - T02: Custom selectors override
   - T03: Minimal selectors, optional fields default
   - T04: Adapter identity (`name`, `type`)
   - T05: `config: null` throws
   - T06: `selectors: {}` throws
   - T07: HTTP 503 throws
   - T08: Network error propagated
   - T09: Empty HTML returns `[]`
   - T10: Empty title skipped
   - T11: Missing href skipped
   - T12: Relative URL resolved
   - T13: Missing URL uses default
   - T14: Custom headers merged
   - T15: `config: undefined` throws
   - T16: Selectors match nothing for optional fields
4. Run: `npx vitest run src/adapters/theverge-adapter.test.ts`
5. **Expected**: All tests FAIL (module not found)

### Task 2: Implement minimal code
**Files**: `src/adapters/theverge-adapter.ts`
**Steps**:
1. Create `TheVergeAdapter` class implementing `SourceAdapter` interface per Algorithm §5 pseudocode
2. Set `readonly name = 'theverge'` and `readonly type: SourceType = 'news'`
3. Set `DEFAULT_URL = 'https://www.theverge.com/ai-artificial-intelligence'`
4. Implement constructor with injectable `fetchFn` parameter (same as TechCrunchAdapter)
5. Implement `fetch(config)` method per Interface Contract — validate selectors, HTTP fetch, parse
6. Implement private `parseWithSelectors(html, selectors, baseUrl)` method per Algorithm §5
7. Export `CSSSelectors` type (or re-use from TechCrunchAdapter)
8. Run: `npx vitest run src/adapters/theverge-adapter.test.ts`
9. **Expected**: All 16 tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/adapters/theverge-adapter.test.ts`
2. Check: line coverage >= 90%, branch coverage >= 80%
3. If below threshold: add tests targeting uncovered branches, return to Task 1
4. Record coverage output as evidence

### Task 4: Refactor
1. Consider extracting shared GenericBlogAdapter base if code duplication with TechCrunchAdapter is excessive (optional — only if significantly duplicated)
2. Ensure consistent error message format: `"TheVerge fetch failed: ..."`
3. Run: `npx vitest run src/adapters/theverge-adapter.test.ts`
4. **Expected**: All tests PASS

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate 'src/adapters/theverge-adapter.ts'`
2. Check: mutation score >= 80%
3. If below threshold: strengthen assertions in test file (e.g., exact match vs. contains, check array length)
4. Record mutation output as evidence

### Task 6: Create example
1. Create `examples/22-theverge-adapter.ts` showing adapter instantiation with config and mock HTML
2. Update `examples/README.md` with entry for TheVergeAdapter example
3. Run example to verify: `npx tsx examples/22-theverge-adapter.ts`

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1 → `fetch` postconditions)
- [x] All verification_steps traced to Test Inventory rows (VS-1 → T01, T02, T03)
- [x] Algorithm pseudocode covers all non-trivial methods (`fetch`, `parseWithSelectors`)
- [x] Boundary table covers all algorithm parameters (7 parameters documented)
- [x] Error handling table covers all Raises entries (3 error types + 3 skip conditions + 1 edge case)
- [x] Test Inventory negative ratio >= 40% (62.5%)
- [x] Every skipped section has explicit "N/A — [reason]" (§Component Data-Flow, §Internal Sequence, §State Diagram)
