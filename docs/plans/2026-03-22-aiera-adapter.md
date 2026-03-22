# Feature Detailed Design: AieraAdapter (Feature #24)

**Date**: 2026-03-22
**Feature**: #24 — AieraAdapter
**Priority**: medium
**Dependencies**: Feature #8 (Data Normalization)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.3
**SRS Reference**: IFR-005

## Context

AieraAdapter scrapes aiera.com.cn (a Chinese AI news site) using cheerio and CSS selectors from configuration. It follows the GenericBlogAdapter pattern established by ArsAdapter, TheVergeAdapter, and TechCrunchAdapter, returning `RawItem[]` with Chinese-language titles, URLs, content, and metadata. Cheerio handles UTF-8/Chinese encoding natively, so no special encoding logic is needed.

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

    class AieraAdapter {
        +name: "aiera"
        +type: "news"
        +fetch(config): Promise~RawItem[]~
        -parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string): RawItem[]
    }

    SourceAdapter <|.. GenericBlogAdapter
    GenericBlogAdapter <|-- AieraAdapter
```

- **Key classes**: `AieraAdapter` implements `SourceAdapter` with `name = 'aiera'`, `type = 'news'`
- **Interaction flow**: `PipelineService` → `SourceAdapterRegistry.get('aiera')` → `AieraAdapter.fetch(config)` → HTTP GET → cheerio parse → `RawItem[]`
- **Third-party deps**: `cheerio` (HTML parsing), `undici` (HTTP fetch, injected via constructor)
- **Deviations**: None — identical structure to ArsAdapter (Feature #23)

## SRS Requirement

**IFR-005**: Chinese AI News Sites (aiera.com.cn, almosthuman.cn, qbitai.com) — Outbound — HTTPS (HTML scraping) — HTML → parsed JSON

**Verification Step (VS-1)**: Given a valid aiera.com.cn HTML page, when `AieraAdapter.fetch(config)` is called, then it returns `RawItem[]` with Chinese-language title, url, content, and metadata.

**NFR-002**: Data source extensibility via configuration — Adding a new data source requires only configuration file changes, no code changes. The adapter reads CSS selectors from `SourceConfig.config.selectors`.

## Component Data-Flow Diagram

N/A — single-class feature, see Interface Contract below. AieraAdapter is a single class with one public method (`fetch`) and one private helper (`parseWithSelectors`), following the identical pattern of ArsAdapter.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `constructor` | `constructor(fetchFn?: FetchFn)` | None | Instance created with injected or global fetch | None |
| `fetch` | `fetch(config: SourceConfig): Promise<RawItem[]>` | Given `config.config.selectors` is present and has a `title` selector | Returns `RawItem[]` where each item has non-empty `title`, valid `url`, `content` (string, may be empty), and `metadata` with `author` and `date` (string or null) | `Error('Aiera fetch failed: no selectors configured')` when selectors missing or no title selector; `Error('Aiera fetch failed: HTTP {status} {statusText}')` when HTTP response is not ok |
| `parseWithSelectors` (private) | `parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string): RawItem[]` | Valid HTML string, valid CSSSelectors with `title` | Returns `RawItem[]`; articles without title or href are skipped; relative URLs resolved against baseUrl origin | None (internal method) |

**Design rationale**:
- Constructor injection of `fetchFn` enables unit testing without network calls
- Error prefix `'Aiera'` distinguishes this adapter's errors in logs
- `DEFAULT_URL = 'https://aiera.com.cn/'` used when config has no `url` field

## Internal Sequence Diagram

N/A — single-class implementation, error paths documented in Algorithm error handling table below. The adapter has no internal cross-method delegation beyond `fetch` calling `parseWithSelectors`.

## Algorithm / Core Logic

### fetch(config)

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: fetch called] --> B{selectors present AND selectors.title truthy?}
    B -->|No| C[Throw 'Aiera fetch failed: no selectors configured']
    B -->|Yes| D[Resolve URL: cfg.url or DEFAULT_URL]
    D --> E[Merge headers: User-Agent + config headers]
    E --> F[HTTP GET url with headers]
    F --> G{response.ok?}
    G -->|No| H[Throw 'Aiera fetch failed: HTTP status statusText']
    G -->|Yes| I[Get HTML text from response]
    I --> J[Call parseWithSelectors html, selectors, url]
    J --> K[Return RawItem array]
```

#### Pseudocode

```
FUNCTION fetch(config: SourceConfig) -> Promise<RawItem[]>
  // Step 1: Extract and validate selectors
  cfg = config.config as Record
  selectors = cfg?.selectors as CSSSelectors
  IF !selectors OR !selectors.title THEN
    THROW Error('Aiera fetch failed: no selectors configured')

  // Step 2: Resolve URL
  url = cfg?.url OR 'https://aiera.com.cn/'

  // Step 3: Build headers and fetch
  configHeaders = cfg?.headers OR {}
  response = await fetchFn(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Athena/1.0)', ...configHeaders } })

  // Step 4: Validate HTTP response
  IF !response.ok THEN
    THROW Error('Aiera fetch failed: HTTP {response.status} {response.statusText}')

  // Step 5: Parse HTML
  html = await response.text()
  RETURN parseWithSelectors(html, selectors, url)
END
```

### parseWithSelectors(html, selectors, baseUrl)

#### Pseudocode

```
FUNCTION parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string) -> RawItem[]
  $ = cheerio.load(html)
  articleSelector = selectors.article OR 'article'
  containers = $(articleSelector)
  results = []

  // Step 1: Compute base origin for relative URL resolution
  TRY baseOrigin = new URL(baseUrl).origin
  CATCH baseOrigin = ''

  // Step 2: Iterate containers
  FOR EACH container IN containers
    title = container.find(selectors.title).first().text().trim()
    IF !title THEN CONTINUE  // skip articles without title

    // Step 3: Resolve link element
    IF selectors.link THEN linkEl = container.find(selectors.link).first()
    ELSE linkEl = titleEl.find('a').first() OR container.find('a').first()
    href = linkEl.attr('href')
    IF !href THEN CONTINUE  // skip articles without link

    // Step 4: Resolve URL (absolute or relative)
    IF href.startsWith('http') THEN url = href
    ELSE url = baseOrigin + href

    // Step 5: Extract optional fields
    content = selectors.content ? container.find(selectors.content).text().trim() : ''
    author = selectors.author ? container.find(selectors.author).text().trim() OR null : null
    date = selectors.date ? container.find(selectors.date).text().trim() OR null : null

    results.push({ title, url, content, metadata: { author, date } })

  RETURN results
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `config.config` | valid object with selectors | N/A | null/undefined → throws 'no selectors configured' | Object with empty selectors → throws |
| `selectors.title` | non-empty string | N/A | empty string / missing → throws 'no selectors configured' | Present but matches nothing → returns [] |
| `cfg.url` | valid URL string | N/A | missing/undefined → uses DEFAULT_URL | Invalid URL string → baseOrigin = '' |
| `html` | empty string | large HTML | empty string → returns [] | HTML with no matching containers → returns [] |
| `containers` | 0 articles | many articles | 0 → returns [] | Articles with missing title/href → skipped |
| `href` | relative path | absolute URL | missing → article skipped | Relative → prepended with baseOrigin |
| `cfg.headers` | empty object | N/A | null/undefined → defaults to {} | Custom headers merged with User-Agent |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| No selectors in config | `!selectors \|\| !selectors.title` | `Error('Aiera fetch failed: no selectors configured')` | Caller fixes config |
| HTTP error response | `!response.ok` | `Error('Aiera fetch failed: HTTP {status} {statusText}')` | Caller retries or logs |
| Network failure | fetchFn rejects (e.g., ECONNREFUSED) | Error propagated as-is | Caller handles retry |
| Invalid base URL | `new URL(baseUrl)` throws | `baseOrigin = ''` (graceful fallback) | Relative URLs become root-relative strings |
| Article missing title | `title.trim()` is empty | Article silently skipped | No recovery needed |
| Article missing href | `linkEl.attr('href')` is undefined | Article silently skipped | No recovery needed |

## State Diagram

N/A — stateless feature. AieraAdapter holds no mutable state between calls; each `fetch()` invocation is independent.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T01 | happy path | VS-1, IFR-005 | HTML with 3 Chinese-language articles (title in `h2.article-title`, href, content, author, date); valid config with selectors | Returns 3 `RawItem[]` with correct Chinese titles, absolute URLs, content, `metadata.author`, `metadata.date` | Wrong selector mapping or missing fields |
| T02 | happy path | VS-1, §Interface Contract fetch | Config with custom CSS selectors different from defaults | Returns items parsed with custom selectors | Hardcoded selectors instead of using config |
| T03 | happy path | §Interface Contract fetch | Config with minimal selectors (only `title`); article has `<a>` inside title element | Returns items with title, URL, empty content, null author/date | Missing defaults for optional fields |
| T04 | happy path | §Interface Contract constructor | Instantiate adapter | `adapter.name === 'aiera'` and `adapter.type === 'news'` | Wrong adapter identity |
| T05 | error | §Interface Contract Raises | `config.config = null` | Throws `Error` matching `'no selectors configured'` | Missing null check on config |
| T06 | error | §Interface Contract Raises | Selectors present but `title` field missing | Throws `Error` matching `'no selectors configured'` | Missing title selector validation |
| T07 | error | §Interface Contract Raises | HTTP response `{ ok: false, status: 503, statusText: 'Service Unavailable' }` | Throws `Error` matching `'503'` | Missing HTTP error handling |
| T08 | error | §Error Handling table row 3 | `fetchFn` rejects with `Error('ECONNREFUSED')` | Throws `Error` matching `'ECONNREFUSED'` | Swallowing network errors |
| T09 | boundary | §Boundary table html row | Empty HTML string `''` with valid config | Returns `[]` | Crash on empty HTML |
| T10 | boundary | §Boundary table containers row | HTML with article that has empty title text | Article skipped, only articles with titles returned | Missing empty-title guard |
| T11 | boundary | §Boundary table href row | HTML with article that has title but no `<a>` href | Article skipped, returns `[]` | Missing href guard |
| T12 | boundary | §Boundary table href row | HTML with relative URL `/2026/ai-news` | URL resolved to `https://aiera.com.cn/2026/ai-news` | Broken relative URL resolution |
| T13 | boundary | §Boundary table cfg.url row | Config with no `url` field | Fetches from `https://aiera.com.cn/` (DEFAULT_URL) | Missing default URL fallback |
| T14 | boundary | §Boundary table cfg.headers row | Config with custom headers `{ 'X-Custom': 'value' }` | Headers merged: both `User-Agent` and `X-Custom` present in fetch call | Overwriting default headers |
| T15 | error | §Boundary table config.config row | `config.config = undefined` | Throws `Error` matching `'no selectors configured'` | Missing undefined check |
| T16 | happy path | §Interface Contract fetch | Config with explicit `link` CSS selector | Returns items using the link selector instead of finding `<a>` in title | Ignoring explicit link selector |
| T17 | boundary | §Error Handling table row 4 | Config with invalid URL string `'not-a-valid-url'`; HTML with relative href | `baseOrigin = ''`; item URL is the raw relative path | Crash on invalid URL |
| T18 | boundary | §Boundary table containers row | HTML where author/date selectors match elements but text is empty string | `metadata.author` and `metadata.date` are `null` | Empty string not converted to null |

**Negative test ratio**: 10 negative tests (T05, T06, T07, T08, T09, T10, T11, T15, T17, T18) out of 18 total = **55.6%** (threshold: >= 40%)

## Tasks

### Task 1: Write failing tests
**Files**: `src/adapters/aiera-adapter.test.ts`
**Steps**:
1. Create test file with imports from `vitest` and `AieraAdapter` (which doesn't exist yet — import will fail)
2. Create helper functions: `makeConfig()` (with aiera.com.cn URL and Chinese-content selectors), `makeArticle()` (generates Chinese-language article HTML), `makeHtml()`, `makeFetchFn()`
3. Write test cases for all 18 rows in Test Inventory (T01–T18):
   - T01: 3 Chinese articles with all fields → verify titles (Chinese chars), URLs, content, metadata
   - T02: Custom selectors → verify items parsed with custom selectors
   - T03: Minimal selectors (title only) → verify empty content, null author/date
   - T04: Adapter identity → `name === 'aiera'`, `type === 'news'`
   - T05: `config.config = null` → throws 'no selectors configured'
   - T06: Selectors without title → throws 'no selectors configured'
   - T07: HTTP 503 → throws with '503'
   - T08: Network ECONNREFUSED → throws 'ECONNREFUSED'
   - T09: Empty HTML → returns `[]`
   - T10: Empty title → article skipped
   - T11: No href → article skipped, returns `[]`
   - T12: Relative URL → resolved to `https://aiera.com.cn/...`
   - T13: No URL in config → fetches DEFAULT_URL `https://aiera.com.cn/`
   - T14: Custom headers merged with User-Agent
   - T15: `config.config = undefined` → throws 'no selectors configured'
   - T16: Explicit link selector → uses it
   - T17: Invalid base URL → graceful fallback
   - T18: Empty author/date text → null metadata
4. Run: `npx vitest run src/adapters/aiera-adapter.test.ts`
5. **Expected**: All tests FAIL (import error — `AieraAdapter` does not exist)

### Task 2: Implement minimal code
**Files**: `src/adapters/aiera-adapter.ts`
**Steps**:
1. Copy `src/adapters/ars-adapter.ts` as the structural template
2. Change class name to `AieraAdapter`
3. Change `name` to `'aiera'`
4. Change `DEFAULT_URL` to `'https://aiera.com.cn/'`
5. Change error prefix from `'ArsTechnica'` to `'Aiera'`
6. Keep all other logic identical (constructor, fetch, parseWithSelectors)
7. Register in `src/adapters/index.ts` if barrel export exists
8. Run: `npx vitest run src/adapters/aiera-adapter.test.ts`
9. **Expected**: All 18 tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/adapters/aiera-adapter.test.ts`
2. Check thresholds: line >= 90%, branch >= 80%
3. Record coverage output as evidence.

### Task 4: Refactor
1. No refactoring expected — adapter follows established pattern
2. Run: `npx vitest run` (full test suite) — all tests PASS

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate 'src/adapters/aiera-adapter.ts'`
2. Check threshold: mutation score >= 80%
3. If below: add targeted assertions to kill surviving mutants
4. Record mutation output as evidence.

### Task 6: Create example
1. Create `examples/24-aiera-adapter.ts` following the pattern in `examples/23-ars-adapter.ts`
2. Update `examples/README.md` with entry for example 24
3. Run example to verify.

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1 → fetch postconditions)
- [x] All verification_steps traced to Test Inventory rows (VS-1 → T01, T02, T03)
- [x] Algorithm pseudocode covers all non-trivial methods (fetch, parseWithSelectors)
- [x] Boundary table covers all algorithm parameters (config.config, selectors.title, cfg.url, html, containers, href, cfg.headers)
- [x] Error handling table covers all Raises entries (no selectors, HTTP error, network failure, invalid URL, missing title, missing href)
- [x] Test Inventory negative ratio >= 40% (55.6%)
- [x] Every skipped section has explicit "N/A — [reason]" (Component Data-Flow, Internal Sequence, State Diagram)
