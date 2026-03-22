# Feature Detailed Design: ArsAdapter (Feature #23)

**Date**: 2026-03-22
**Feature**: #23 — ArsAdapter
**Priority**: medium
**Dependencies**: Feature #8 (Data Normalization / GenericBlogAdapter pattern)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.3
**SRS Reference**: IFR-004, NFR-002

## Context

ArsAdapter scrapes Ars Technica's AI/tech section using cheerio, following the identical GenericBlogAdapter pattern used by TheVergeAdapter (Feature #22) and TechCrunchAdapter (Feature #21). It implements the `SourceAdapter` interface, uses CSS selectors from config, and returns `RawItem[]`. The only differences from sibling adapters are the adapter `name` ("arstechnica"), the `DEFAULT_URL` ("https://arstechnica.com/ai/"), and the error message prefix ("ArsTechnica").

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

- **Key classes**: `ArsAdapter` — a concrete instance of the GenericBlogAdapter pattern implementing `SourceAdapter`
- **Interaction flow**: `ArsAdapter.fetch(config)` → HTTP GET → cheerio parse → `parseWithSelectors()` → `RawItem[]`
- **Third-party deps**: `cheerio` (HTML parsing), `undici` or global `fetch` (HTTP)
- **Deviations**: None — structurally identical to TheVergeAdapter and TechCrunchAdapter

## SRS Requirement

**IFR-004**: Tech News Sites (HackerNews, TechCrunch, The Verge, Ars Technica) — Outbound — HTTPS (HTML scraping) — HTML → parsed JSON

**NFR-002 (Portability)**: Data source extensibility via configuration. Adding a new data source requires only configuration file changes, no code changes.

**Verification Step (from feature-list.json)**:
- VS-1: Given a valid Ars Technica HTML page, when `ArsAdapter.fetch(config)` is called, then it returns `RawItem[]` with title, url, content, and metadata.

## Component Data-Flow Diagram

N/A — single-class feature, see Interface Contract below. ArsAdapter is a single class with one public method (`fetch`) and one private method (`parseWithSelectors`), identical in structure to TheVergeAdapter.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `fetch` | `fetch(config: SourceConfig): Promise<RawItem[]>` | Given `config.config.selectors` exists and has a truthy `title` property | Returns `RawItem[]` where each item has non-empty `title`, valid `url`, `content` (string, possibly empty), and `metadata` with `author` (string\|null) and `date` (string\|null) | `Error('ArsTechnica fetch failed: no selectors configured')` when selectors or selectors.title is falsy; `Error('ArsTechnica fetch failed: HTTP {status} {statusText}')` when HTTP response is not ok |
| `parseWithSelectors` (private) | `parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string): RawItem[]` | `html` is a string (possibly empty); `selectors` has at least `title`; `baseUrl` is a string | Returns `RawItem[]` — articles with empty title or missing href are skipped; relative URLs resolved against baseUrl origin; optional fields default to empty string or null | N/A — does not throw; returns `[]` for unparseable/empty HTML |

**Design rationale**:
- `DEFAULT_URL` is `https://arstechnica.com/ai/` — the Ars Technica AI section landing page
- Error prefix is `'ArsTechnica'` to match the pattern of `'TheVerge'` and `'TechCrunch'` error messages
- Adapter `name` is `'arstechnica'` (lowercase, no spaces/hyphens) for consistency with config table naming

## Internal Sequence Diagram

N/A — single-class implementation, error paths documented in Algorithm §5 error handling table. The class has only two methods (`fetch` calling `parseWithSelectors`), identical to TheVergeAdapter's internal flow.

## Algorithm / Core Logic

### fetch(config)

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: fetch config] --> B{selectors & selectors.title?}
    B -->|No| C[Throw: no selectors configured]
    B -->|Yes| D[Resolve URL: config.url or DEFAULT_URL]
    D --> E[Merge headers: User-Agent + config headers]
    E --> F[HTTP GET url with headers]
    F --> G{response.ok?}
    G -->|No| H[Throw: HTTP status statusText]
    G -->|Yes| I[Get response text]
    I --> J[parseWithSelectors html, selectors, url]
    J --> K[Return RawItem array]
```

#### Pseudocode

```
FUNCTION fetch(config: SourceConfig) -> Promise<RawItem[]>
  // Step 1: Extract and validate selectors
  cfg = config.config as Record
  selectors = cfg?.selectors as CSSSelectors
  IF !selectors OR !selectors.title THEN
    THROW Error('ArsTechnica fetch failed: no selectors configured')

  // Step 2: Resolve URL (config or default)
  url = cfg?.url OR 'https://arstechnica.com/ai/'

  // Step 3: Build headers (User-Agent + config overrides)
  configHeaders = cfg?.headers OR {}
  headers = { 'User-Agent': 'Mozilla/5.0 (compatible; Athena/1.0)', ...configHeaders }

  // Step 4: HTTP fetch
  response = await fetchFn(url, { headers })
  IF !response.ok THEN
    THROW Error('ArsTechnica fetch failed: HTTP {status} {statusText}')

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

  // Resolve base origin for relative URLs
  TRY baseOrigin = new URL(baseUrl).origin
  CATCH baseOrigin = ''

  FOR EACH container IN containers
    // Extract title
    titleEl = container.find(selectors.title).first()
    title = titleEl.text().trim()
    IF !title THEN CONTINUE  // skip article

    // Extract link
    IF selectors.link THEN linkEl = container.find(selectors.link).first()
    ELSE linkEl = titleEl.find('a').first() OR container.find('a').first()
    href = linkEl.attr('href')
    IF !href THEN CONTINUE  // skip article

    // Resolve URL
    IF href starts with 'http' THEN url = href
    ELSE url = baseOrigin + href

    // Extract optional fields
    content = selectors.content ? container.find(selectors.content).text().trim() : ''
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
| `config.config` | valid object with selectors | N/A | null/undefined → throws "no selectors configured" | object with empty selectors → throws |
| `selectors.title` | truthy string selector | N/A | falsy/missing → throws "no selectors configured" | empty string → throws |
| `html` | empty string "" | very large HTML | empty string → returns `[]` | HTML with no matching selectors → returns `[]` |
| `title` (extracted) | non-empty string | N/A | empty string → article skipped | whitespace-only → trimmed to empty → skipped |
| `href` (extracted) | any string | N/A | missing/undefined → article skipped | relative path → prepended with baseOrigin |
| `baseUrl` | valid URL | N/A | invalid URL string → baseOrigin = '' | valid URL → origin extracted normally |
| `config.url` | valid URL string | N/A | undefined/falsy → uses DEFAULT_URL | any truthy string used as-is |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Missing/invalid selectors | `!selectors \|\| !selectors.title` check at start of `fetch` | `Error('ArsTechnica fetch failed: no selectors configured')` | Caller fixes config |
| HTTP error response | `!response.ok` after fetch | `Error('ArsTechnica fetch failed: HTTP {status} {statusText}')` | Caller retries or logs |
| Network error (ECONNREFUSED, timeout) | fetchFn rejects | Error propagated unmodified | Caller catches and retries |
| Invalid base URL | `new URL(baseUrl)` throws in parseWithSelectors | Caught silently; `baseOrigin = ''` | Relative URLs will lack origin prefix |
| No articles found in HTML | containers.length === 0 | Returns `[]` (empty array) | Caller handles empty result |
| Article missing title | `title.trim()` is empty | Article skipped (continue) | Other articles still processed |
| Article missing href | `linkEl.attr('href')` is undefined | Article skipped (continue) | Other articles still processed |

## State Diagram

N/A — stateless feature. ArsAdapter holds no mutable state; each `fetch()` call is independent.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T01 | happy path | VS-1, IFR-004 | 3 Ars Technica articles in HTML with title, href, content, author, date | Returns 3 `RawItem` objects with all fields populated correctly | Wrong field extraction or missing articles |
| T02 | happy path | VS-1 | Custom CSS selectors in config (non-default article/title/content/author/date selectors) | Returns items using custom selectors | Hardcoded selectors ignoring config |
| T03 | happy path | VS-1 | Minimal selectors (only `title` provided, no content/author/date) | Returns item with empty content, null author, null date | Crash on missing optional selectors |
| T04 | happy path | §Interface Contract | Construct adapter | `adapter.name === 'arstechnica'` and `adapter.type === 'news'` | Wrong adapter identity |
| T05 | error | §Interface Contract Raises | `config.config = null` | Throws `'ArsTechnica fetch failed: no selectors configured'` | Missing null guard on config |
| T06 | error | §Interface Contract Raises | selectors present but `title` missing | Throws `'ArsTechnica fetch failed: no selectors configured'` | Missing title-specific check |
| T07 | error | §Interface Contract Raises | HTTP 503 response | Throws containing `'503'` | Missing HTTP status check |
| T08 | error | §Error Handling | fetchFn rejects with `Error('ECONNREFUSED')` | Error propagated unchanged | Swallowed network errors |
| T09 | boundary | §Boundary Decisions (html) | Empty HTML string, valid config | Returns `[]` | Crash on empty HTML |
| T10 | boundary | §Boundary Decisions (title) | HTML with 2 articles: one valid, one with empty title | Returns only 1 item (valid one) | Including title-less articles |
| T11 | boundary | §Boundary Decisions (href) | HTML article with title but no `<a>` href | Returns `[]` | Including href-less articles |
| T12 | boundary | §Boundary Decisions (href) | Article with relative URL `/2026/ai-post` | URL resolved to `https://arstechnica.com/2026/ai-post` | Relative URLs passed through raw |
| T13 | boundary | §Boundary Decisions (config.url) | Config with no `url` field | fetchFn called with `https://arstechnica.com/ai/` | Wrong default URL |
| T14 | boundary | §Boundary Decisions (config.config) | `config.config = undefined` | Throws `'no selectors configured'` | Missing undefined guard |
| T15 | happy path | §Error Handling | Config with custom `headers: { 'X-Custom': 'val' }` | fetchFn called with merged headers including User-Agent and X-Custom | Headers not merged |
| T16 | boundary | §Boundary Decisions (baseUrl) | Config url set to `'not-a-valid-url'`; article has relative href | Returns item with href as-is (baseOrigin = '') | Crash on invalid URL |
| T17 | boundary | §Interface Contract | HTML where author/date selectors match no elements | `metadata.author === null`, `metadata.date === null` | Empty string instead of null |

**Negative test ratio**: 10 negative (T05, T06, T07, T08, T09, T10, T11, T12, T14, T16) / 17 total = **58.8%** (threshold: >= 40%) — PASS

## Tasks

### Task 1: Write failing tests
**Files**: `src/adapters/ars-adapter.test.ts`
**Steps**:
1. Create test file with imports from vitest, ArsAdapter, SourceConfig
2. Write helper functions: `makeConfig()` (default Ars selectors), `makeArticle()` (Ars HTML structure), `makeHtml()`, `makeFetchFn()`
3. Write test cases for all 17 rows in Test Inventory (T01-T17), following the exact pattern from `theverge-adapter.test.ts`
4. Run: `npx vitest run src/adapters/ars-adapter.test.ts`
5. **Expected**: All tests FAIL (ArsAdapter class does not exist yet)

### Task 2: Implement minimal code
**Files**: `src/adapters/ars-adapter.ts`, `src/adapters/index.ts`
**Steps**:
1. Create `src/adapters/ars-adapter.ts` — copy TheVergeAdapter structure with these substitutions:
   - Class name: `ArsAdapter`
   - `name` property: `'arstechnica'`
   - `DEFAULT_URL`: `'https://arstechnica.com/ai/'`
   - Error prefix: `'ArsTechnica'` in both error messages
2. Add `export { ArsAdapter } from './ars-adapter.js';` to `src/adapters/index.ts`
3. Run: `npx vitest run src/adapters/ars-adapter.test.ts`
4. **Expected**: All 17 tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/adapters/ars-adapter.test.ts`
2. Check: line coverage >= 90%, branch coverage >= 80%
3. Record coverage output as evidence.

### Task 4: Refactor
1. No refactoring expected — the adapter is a direct clone of TheVergeAdapter with 4 string substitutions.
2. Run: `npx vitest run src/adapters/ars-adapter.test.ts` — all tests PASS.

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate 'src/adapters/ars-adapter.ts'`
2. Check: mutation score >= 80%
3. If below: add assertions to kill surviving mutants.
4. Record mutation output as evidence.

### Task 6: Create example
1. Create `examples/23-ars-adapter.ts` — instantiate ArsAdapter, call fetch with Ars Technica selectors, print results
2. Update `examples/README.md` with entry for Feature #23
3. Run example to verify.

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1 → `fetch` postcondition)
- [x] All verification_steps traced to Test Inventory rows (VS-1 → T01, T02, T03)
- [x] Algorithm pseudocode covers all non-trivial methods (fetch, parseWithSelectors)
- [x] Boundary table covers all algorithm parameters (7 parameters)
- [x] Error handling table covers all Raises entries (7 conditions)
- [x] Test Inventory negative ratio >= 40% (58.8%)
- [x] Every skipped section has explicit "N/A — [reason]" (§Component Data-Flow, §Internal Sequence, §State Diagram)
