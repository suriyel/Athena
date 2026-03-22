# Feature Detailed Design: TechCrunchAdapter (Feature #21)

**Date**: 2026-03-22
**Feature**: #21 — TechCrunchAdapter
**Priority**: medium
**Dependencies**: Feature #8 (SourceAdapter interface + Registry)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.3
**SRS Reference**: NFR-002, IFR-004, FR-008

## Context

TechCrunchAdapter scrapes the TechCrunch AI section using cheerio with CSS selectors provided via config. It implements the `SourceAdapter` interface and returns `RawItem[]` with article title, url, summary, date, and author. Per the system design (§4.3.3), this is an instance of the `GenericBlogAdapter` pattern — a class that uses CSS selectors from config to extract data from blog/news HTML pages.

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

- **Key classes**: `TechCrunchAdapter` (implements `SourceAdapter`, follows the `GenericBlogAdapter` pattern with CSS selectors from config)
- **Interaction flow**: `fetch(config)` → HTTP GET TechCrunch URL → parse HTML with cheerio using CSS selectors from `config.config.selectors` → return `RawItem[]`
- **Third-party deps**: `cheerio` (HTML parsing), `undici`/`globalThis.fetch` (HTTP requests)
- **Deviations**: None. TechCrunchAdapter is implemented as a dedicated class (like HackerNewsAdapter) but uses the GenericBlogAdapter pattern of reading CSS selectors from config, making it extensible per NFR-002.

## SRS Requirement

**NFR-002 — Portability**: Adding a new data source requires only configuration file changes, no code changes.

**IFR-004**: Tech News Sites (HackerNews, TechCrunch, The Verge, Ars Technica) — Outbound — HTTPS (HTML scraping) — HTML → parsed JSON.

**FR-008 — Data Normalization**: The system shall normalize all crawled data into a unified schema before storage. Given crawled data is missing a non-required field (e.g., no author), then the system sets it to null and logs a warning.

**Verification Steps** (from feature-list.json):
- VS-1: Given a valid TechCrunch HTML page, when TechCrunchAdapter.fetch(config) is called, then it returns RawItem[] with title, url, content, and metadata including author and date
- VS-2: Given config contains CSS selectors {title: '.article-title', content: '.article-body'}, when fetch parses HTML, then it uses those selectors to extract data

## Component Data-Flow Diagram

```mermaid
flowchart LR
    A["SourceConfig\n(url, selectors, headers)"] --> B["TechCrunchAdapter.fetch()"]
    B -->|"HTTP GET url"| C["HTTP Client\n(fetch/undici)"]:::ext
    C -->|"HTML string"| D["parseWithSelectors()"]
    D -->|"cheerio.load(html)"| E["cheerio\n(HTML parser)"]:::ext
    E -->|"Cheerio API ($)"| D
    D -->|"RawItem[]"| F["Return to caller"]

    classDef ext stroke-dasharray: 5 5
```

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `fetch` | `fetch(config: SourceConfig): Promise<RawItem[]>` | Given `config.config` contains `url` (string) and `selectors` object with at least `title` (string CSS selector) | Returns `RawItem[]` where each item has non-empty `title`, non-empty `url`, `content` (string, may be empty), and `metadata` object with `author` (string or null) and `date` (string or null) | `Error("TechCrunch fetch failed: HTTP {status}")` when HTTP response is not ok; `Error("TechCrunch fetch failed: no selectors configured")` when `config.config.selectors` is missing or has no `title` selector |
| `parseWithSelectors` | `private parseWithSelectors(html: string, selectors: CSSSelectors): RawItem[]` | `html` is a non-empty string; `selectors` has at least `title` key | Returns `RawItem[]` — articles that had both a title and a URL are included; articles missing title or URL are skipped silently; missing optional fields (content, author, date) default to empty string / null in metadata | N/A (private, does not throw — returns empty array for unparseable HTML) |

**Design rationale**:
- Selectors are required in config (not hardcoded) to follow NFR-002 extensibility pattern — the same class pattern works for TechCrunch, The Verge, etc.
- `author` and `date` are in `metadata` (not top-level) because `RawItem` has a fixed schema of `{title, url, content, metadata}` — adapter-specific fields go in metadata.
- Constructor accepts optional `fetchFn` for dependency injection in tests (same pattern as HackerNewsAdapter).

## Internal Sequence Diagram

N/A — single-class implementation with one public method delegating to one private parser method. Error paths are documented in Algorithm error handling table below.

## Algorithm / Core Logic

### fetch(config)

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: fetch called with config] --> B{selectors present\nin config.config?}
    B -->|No| C[Throw Error:\nno selectors configured]
    B -->|Yes| D[Extract url from config\nor use DEFAULT_URL]
    D --> E[HTTP GET url\nwith User-Agent header]
    E --> F{response.ok?}
    F -->|No| G[Throw Error:\nHTTP status]
    F -->|Yes| H[Get HTML from response.text]
    H --> I[parseWithSelectors\nhtml, selectors]
    I --> J[Return RawItem array]
```

### parseWithSelectors(html, selectors)

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: load HTML with cheerio] --> B[Select article containers\nusing selectors.article or 'article']
    B --> C{Any containers found?}
    C -->|No| D[Return empty array]
    C -->|Yes| E[For each container]
    E --> F[Extract title via selectors.title]
    F --> G{title non-empty?}
    G -->|No| H[Skip this container]
    G -->|Yes| I[Extract URL from title link href\nor selectors.link]
    I --> J{URL found?}
    J -->|No| H
    J -->|Yes| K[Extract content via selectors.content\ndefault empty string]
    K --> L[Extract author via selectors.author\ndefault null]
    L --> M[Extract date via selectors.date\ndefault null]
    M --> N[Build RawItem:\ntitle, url, content,\nmetadata: author, date]
    N --> O[Push to results]
    O --> E
    H --> E
    E --> P[Return results array]
```

#### Pseudocode

```
FUNCTION fetch(config: SourceConfig) -> Promise<RawItem[]>
  cfg = config.config as Record<string, unknown>
  selectors = cfg?.selectors as CSSSelectors
  // Step 1: Validate selectors
  IF selectors is null/undefined OR selectors.title is missing
    THROW Error("TechCrunch fetch failed: no selectors configured")
  // Step 2: Determine URL
  url = cfg?.url OR DEFAULT_URL ("https://techcrunch.com/category/artificial-intelligence/")
  // Step 3: HTTP fetch
  response = await fetchFn(url, { headers: { User-Agent, ...cfg?.headers } })
  IF NOT response.ok
    THROW Error("TechCrunch fetch failed: HTTP {status} {statusText}")
  // Step 4: Parse
  html = await response.text()
  RETURN parseWithSelectors(html, selectors)
END

FUNCTION parseWithSelectors(html: string, selectors: CSSSelectors) -> RawItem[]
  $ = cheerio.load(html)
  articleSelector = selectors.article OR "article"
  containers = $(articleSelector)
  results = []
  FOR EACH container IN containers
    // Step 1: Extract title
    title = container.find(selectors.title).first().text().trim()
    IF title is empty THEN CONTINUE

    // Step 2: Extract URL
    linkEl = selectors.link ? container.find(selectors.link).first()
             : container.find(selectors.title + " a, a").first()
    href = linkEl.attr("href")
    IF href is empty THEN CONTINUE
    url = href starts with "http" ? href : baseUrl + href

    // Step 3: Extract optional fields
    content = selectors.content ? container.find(selectors.content).first().text().trim() : ""
    author = selectors.author ? container.find(selectors.author).first().text().trim() OR null : null
    date = selectors.date ? container.find(selectors.date).first().text().trim() OR null : null

    results.push({ title, url, content, metadata: { author, date } })
  END FOR
  RETURN results
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `config.config.url` | N/A | N/A | Uses DEFAULT_URL constant | N/A |
| `config.config.selectors` | Must have `.title` | N/A | Throws "no selectors configured" | Only `.title` → extracts title only, others null/empty |
| `config.config.selectors.title` | 1-char CSS selector | Any valid CSS | Throws "no selectors configured" | Single element match works |
| HTML response body | Empty string `""` | Very large page | Returns empty `RawItem[]` | Single article → returns 1-element array |
| Article missing title text | N/A | N/A | Skipped silently | Title of whitespace-only → skipped |
| Article missing href | N/A | N/A | Skipped silently | Relative URL → prepended with base |
| `selectors.content` | N/A | N/A | Not provided → content = "" | Selector matches nothing → content = "" |
| `selectors.author` | N/A | N/A | Not provided → metadata.author = null | Selector matches nothing → metadata.author = null |
| `selectors.date` | N/A | N/A | Not provided → metadata.date = null | Selector matches nothing → metadata.date = null |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Missing selectors in config | `config.config.selectors` is nullish or has no `.title` | `Error("TechCrunch fetch failed: no selectors configured")` | Caller should fix source_configs entry |
| HTTP non-2xx response | `!response.ok` | `Error("TechCrunch fetch failed: HTTP {status} {statusText}")` | Caller retries with backoff (FR-005) |
| Network/fetch error | fetchFn throws (DNS failure, timeout) | Error propagates to caller | Caller retries with backoff (FR-005) |
| Unparseable HTML (no articles match) | `$(articleSelector)` returns 0 elements | Returns empty `RawItem[]` | Caller logs warning; may indicate selector staleness (ASM-001) |
| Article container missing title/URL | `.text().trim()` is empty or `.attr("href")` is undefined | Item silently skipped | No recovery needed; other articles still extracted |

## State Diagram

N/A — stateless feature. TechCrunchAdapter holds no mutable state; each `fetch()` call is independent.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T1 | happy path | VS-1, IFR-004 | HTML with 3 articles, each having title, link, content, author, date; config with matching CSS selectors | Returns 3 `RawItem[]` — each has correct `title`, absolute `url`, `content` text, `metadata.author`, `metadata.date` | Missing cheerio extraction logic |
| T2 | happy path | VS-2 | Config with custom selectors `{title: '.post-title', content: '.post-body', author: '.byline', date: '.timestamp', article: '.post-card'}` and matching HTML | Uses exactly those selectors to extract data (verified by crafting HTML that only matches those selectors) | Hardcoded selectors instead of reading from config |
| T3 | happy path | VS-1 | HTML with 1 article, selectors with only `title` (no content/author/date selectors) | Returns 1 RawItem with `content: ""`, `metadata.author: null`, `metadata.date: null` | Missing default handling for optional selectors |
| T4 | error | §Interface Contract Raises | Config with `config.config.selectors` missing (null/undefined) | Throws `Error("TechCrunch fetch failed: no selectors configured")` | Missing validation — would crash on cheerio call |
| T5 | error | §Interface Contract Raises | Config with `selectors` present but `selectors.title` missing/empty | Throws `Error("TechCrunch fetch failed: no selectors configured")` | Incomplete selector validation |
| T6 | error | §Interface Contract Raises, §Error Handling | fetchFn returns `{ ok: false, status: 503, statusText: "Service Unavailable" }` | Throws `Error("TechCrunch fetch failed: HTTP 503 Service Unavailable")` | Missing HTTP status check |
| T7 | error | §Error Handling | fetchFn throws network error (e.g., `Error("ECONNREFUSED")`) | Error propagates unchanged | Swallowing network errors |
| T8 | boundary | §Boundary table (HTML empty) | HTML is empty string `""`, valid selectors | Returns empty `RawItem[]` (no crash) | Crash on empty HTML input |
| T9 | boundary | §Boundary table (article missing title) | HTML with 2 articles: first has title, second has empty title text | Returns only 1 RawItem (second skipped) | Including items with no title |
| T10 | boundary | §Boundary table (article missing href) | HTML with 1 article: title present but no `<a href>` | Returns empty `RawItem[]` (item skipped) | Including items with no URL |
| T11 | boundary | §Boundary table (no URL in config) | Config with selectors but no `url` field | Uses DEFAULT_URL, fetches successfully | Crash when url is undefined |
| T12 | boundary | §Boundary table (relative URL) | HTML article with `href="/2026/03/article"` instead of absolute URL | Returns RawItem with fully resolved absolute URL | Returning relative URL as-is |
| T13 | boundary | §Boundary table (selector matches nothing) | HTML has articles but `selectors.author` CSS does not match any element | Returns RawItem with `metadata.author: null` | Crash on missing optional element |
| T14 | happy path | VS-1 | Verify `name` is `"techcrunch"` and `type` is `"news"` | Adapter has correct identity fields | Wrong adapter name/type registration |

**Negative test ratio**: 8 negative (T4, T5, T6, T7, T8, T9, T10, T12, T13) out of 14 total = **64%** (exceeds 40% threshold).

## Tasks

### Task 1: Write failing tests
**Files**: `src/adapters/techcrunch-adapter.test.ts`
**Steps**:
1. Create test file with imports from vitest, the adapter class, and types
2. Create helper functions: `makeConfig(overrides)` for SourceConfig, `makeArticleHtml(articles)` for generating test HTML, `makeFetchFn(html, ok, status)` for mock fetch
3. Write tests for each row in Test Inventory (§7):
   - T1: 3 articles happy path — full extraction
   - T2: custom selectors — verify config-driven extraction
   - T3: minimal selectors — optional fields default
   - T4: missing selectors — throws
   - T5: missing title selector — throws
   - T6: HTTP 503 — throws with status
   - T7: network error — propagates
   - T8: empty HTML — empty array
   - T9: missing title — skips article
   - T10: missing href — skips article
   - T11: no URL in config — uses default
   - T12: relative URL — resolves to absolute
   - T13: selector matches nothing — null metadata
   - T14: adapter identity — name and type
4. Run: `npx vitest run src/adapters/techcrunch-adapter.test.ts`
5. **Expected**: All tests FAIL (module not found / class not exported)

### Task 2: Implement minimal code
**Files**: `src/adapters/techcrunch-adapter.ts`, `src/adapters/index.ts`
**Steps**:
1. Create `src/adapters/techcrunch-adapter.ts`:
   - Define `CSSSelectors` type: `{ article?: string; title: string; link?: string; content?: string; author?: string; date?: string }`
   - Define `FetchFn` type (same pattern as HackerNewsAdapter)
   - Implement `TechCrunchAdapter` class implementing `SourceAdapter`:
     - `readonly name = 'techcrunch'`
     - `readonly type: SourceType = 'news'`
     - Constructor accepts optional `fetchFn` for DI
     - `fetch(config)` per Algorithm §5 pseudocode
     - `private parseWithSelectors(html, selectors)` per Algorithm §5 pseudocode
2. Export from `src/adapters/index.ts`
3. Run: `npx vitest run src/adapters/techcrunch-adapter.test.ts`
4. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/adapters/techcrunch-adapter.test.ts`
2. Check thresholds: line >= 90%, branch >= 80%
3. If below: return to Task 1 to add missing test cases.
4. Record coverage output as evidence.

### Task 4: Refactor
1. Review for code duplication between `TechCrunchAdapter` and `HackerNewsAdapter` (shared fetch pattern)
2. Extract common HTTP fetch + error handling if beneficial (do not over-abstract for 2 adapters)
3. Ensure consistent error message format across adapters
4. Run full test suite: `npx vitest run`. All tests PASS.

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate 'src/adapters/techcrunch-adapter.ts'`
2. Check threshold: mutation score >= 80%
3. If below: improve assertions (check exact error messages, exact field values).
4. Record mutation output as evidence.

### Task 6: Create example
1. Create `examples/04-techcrunch-adapter.ts` — shows how to instantiate `TechCrunchAdapter` with a config object containing TechCrunch CSS selectors, call `fetch()`, and log results
2. Update `examples/README.md` with entry for the new example
3. Run example to verify: `npx tsx examples/04-techcrunch-adapter.ts`

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1 → fetch postconditions; VS-2 → fetch preconditions on selectors + parseWithSelectors behavior)
- [x] All verification_steps traced to Test Inventory rows (VS-1 → T1, T3, T14; VS-2 → T2)
- [x] Algorithm pseudocode covers all non-trivial methods (fetch, parseWithSelectors)
- [x] Boundary table covers all algorithm parameters (url, selectors, HTML, title, href, optional fields)
- [x] Error handling table covers all Raises entries (missing selectors, HTTP error, network error, unparseable HTML, missing fields)
- [x] Test Inventory negative ratio >= 40% (64%)
- [x] Every skipped section has explicit "N/A — [reason]" (Internal Sequence Diagram, State Diagram)
