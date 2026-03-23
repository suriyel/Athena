# Feature Detailed Design: AnthropicBlogAdapter (Feature #28)

**Date**: 2026-03-22
**Feature**: #28 — AnthropicBlogAdapter
**Priority**: medium
**Dependencies**: Feature #8 (Source Adapter Registry)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.3
**SRS Reference**: FR-008, NFR-002

## Context

AnthropicBlogAdapter scrapes the Anthropic blog for model release announcements using cheerio. It implements the `SourceAdapter` interface and extracts structured `RawItem[]` with title, URL, content, and metadata (author, date, model_name, release_type) from Anthropic's blog HTML. This follows the same GenericBlogAdapter pattern established by existing adapters (OpenAI, Qbitai, etc.) but with Anthropic-specific model detection patterns.

## Design Alignment

### System Design §4.3 — Source Adapters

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

- **Key classes**: `AnthropicBlogAdapter` implementing `SourceAdapter` with `fetch()` and private `parseWithSelectors()`, `detectModelName()`, `detectReleaseType()` methods
- **Interaction flow**: `fetch(config)` -> HTTP GET via injected `fetchFn` -> `parseWithSelectors(html, selectors, baseUrl)` -> returns `RawItem[]`
- **Third-party deps**: `cheerio` (HTML parsing), injected `fetchFn` (HTTP requests, defaults to `globalThis.fetch`)
- **Deviations**: None. Follows the identical structural pattern as `OpenAIBlogAdapter` (Feature #27) with Anthropic-specific model patterns.

## SRS Requirement

**FR-008: Data Normalization** (Priority: Must)
**EARS**: The system shall normalize all crawled data into a unified schema before storage.

**Acceptance Criteria**:
- Given a model vendor blog post is crawled, then the normalized record contains all Base fields (title, url, source, content, date), all Metadata fields (category, tags, author, language, summary), and the Model Updates source-specific fields (model_name, release_type)
- Given crawled data is missing a non-required field (e.g., no author), then the system sets it to null and logs a warning

**NFR-002: Portability** — Data source extensibility via configuration. Adding a new data source requires only configuration file changes, no code changes.

**Feature Verification Step (VS-1)**: Given a valid Anthropic blog HTML page, when AnthropicBlogAdapter.fetch(config) is called, then it returns RawItem[] with title, url, content, and metadata.

## Component Data-Flow Diagram

N/A — single-class feature, see Interface Contract below. AnthropicBlogAdapter is a single class with private helper methods; no internal component collaboration.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `fetch` | `fetch(config: SourceConfig): Promise<RawItem[]>` | Given a valid `SourceConfig` with `config.config.selectors.title` defined and a reachable URL | Returns `RawItem[]` where each item has non-empty `title`, absolute `url`, `content` string, and `metadata` object with `author: string\|null`, `date: string\|null`, `model_name: string\|null`, `release_type: string\|null` | `Error('Anthropic blog fetch failed: no selectors configured')` when `selectors` or `selectors.title` is missing; `Error('Anthropic blog fetch failed: HTTP {status} {statusText}')` when HTTP response is not ok |
| `parseWithSelectors` (private) | `parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string): RawItem[]` | Given a valid HTML string and valid CSSSelectors with `title` defined | Returns `RawItem[]` — skips articles missing title or href; resolves relative URLs against baseUrl origin; extracts model_name and release_type from title+content text | N/A (private, errors propagate) |
| `detectModelName` (private) | `detectModelName(title: string, content: string): string\|null` | Given non-null title and content strings | Returns the first matched Anthropic model name or null if none match | N/A |
| `detectReleaseType` (private) | `detectReleaseType(title: string, content: string): string\|null` | Given non-null title and content strings | Returns the first matched release type ('launch', 'update', 'deprecation', 'research') or null if none match | N/A |

**Design rationale**:
- `fetchFn` is injectable via constructor to allow test doubles without mocking globals
- Model patterns are Anthropic-specific: Claude family (claude-4, claude-3.5-sonnet, claude-3-opus, etc.)
- Same `CSSSelectors` interface reused from existing adapters for consistency
- Default URL is `https://www.anthropic.com/blog` but overridable via config

## Internal Sequence Diagram

N/A — single-class implementation, error paths documented in Algorithm error handling table below. The class has only private helper methods called sequentially within `fetch()`.

## Algorithm / Core Logic

### fetch()

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: fetch config] --> B{selectors and selectors.title exist?}
    B -->|No| C[Throw: no selectors configured]
    B -->|Yes| D[Resolve URL from config or DEFAULT_URL]
    D --> E[HTTP GET url with headers]
    E --> F{response.ok?}
    F -->|No| G[Throw: HTTP status error]
    F -->|Yes| H[Get response text]
    H --> I[parseWithSelectors html, selectors, url]
    I --> J[Return RawItem array]
```

#### Pseudocode

```
FUNCTION fetch(config: SourceConfig) -> Promise<RawItem[]>
  // Step 1: Extract and validate selectors
  cfg = config.config as Record
  selectors = cfg?.selectors as CSSSelectors
  IF !selectors OR !selectors.title THEN
    THROW Error("Anthropic blog fetch failed: no selectors configured")

  // Step 2: Resolve URL
  url = cfg?.url OR DEFAULT_URL ("https://www.anthropic.com/blog")

  // Step 3: HTTP fetch with headers
  response = fetchFn(url, { headers: { User-Agent, ...configHeaders } })
  IF !response.ok THEN
    THROW Error("Anthropic blog fetch failed: HTTP {status} {statusText}")

  // Step 4: Parse HTML
  html = response.text()
  RETURN parseWithSelectors(html, selectors, url)
END
```

### parseWithSelectors()

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: parseWithSelectors html, selectors, baseUrl] --> B[Load HTML with cheerio]
    B --> C[Determine articleSelector: selectors.article OR 'article']
    C --> D[Resolve baseOrigin from baseUrl]
    D --> E[Select all containers matching articleSelector]
    E --> F{More containers?}
    F -->|No| G[Return results array]
    F -->|Yes| H[Find title element using selectors.title]
    H --> I{title text non-empty?}
    I -->|No| F
    I -->|Yes| J[Find link element: selectors.link OR title a OR container a]
    J --> K{href exists?}
    K -->|No| F
    K -->|Yes| L{href starts with http?}
    L -->|Yes| M[url = href]
    L -->|No| N[url = baseOrigin + href]
    M --> O[Extract content, author, date from selectors]
    N --> O
    O --> P[detectModelName from title + content]
    P --> Q[detectReleaseType from title + content]
    Q --> R[Push RawItem to results]
    R --> F
```

#### Pseudocode

```
FUNCTION parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string) -> RawItem[]
  $ = cheerio.load(html)
  articleSelector = selectors.article OR "article"
  containers = $(articleSelector)
  results = []

  baseOrigin = TRY new URL(baseUrl).origin CATCH ""

  FOR EACH container IN containers
    title = container.find(selectors.title).first().text().trim()
    IF !title THEN CONTINUE

    linkEl = selectors.link ? container.find(selectors.link).first()
             : titleEl.find("a").first() OR container.find("a").first()
    href = linkEl.attr("href")
    IF !href THEN CONTINUE

    url = href.startsWith("http") ? href : baseOrigin + href

    content = selectors.content ? container.find(selectors.content).first().text().trim() : ""
    author = selectors.author ? container.find(selectors.author).first().text().trim() OR null : null
    date = selectors.date ? container.find(selectors.date).first().text().trim() OR null : null

    modelName = detectModelName(title, content)
    releaseType = detectReleaseType(title, content)

    results.push({ title, url, content, metadata: { author, date, model_name: modelName, release_type: releaseType } })
  END FOR

  RETURN results
END
```

### detectModelName()

#### Pseudocode

```
FUNCTION detectModelName(title: string, content: string) -> string | null
  text = title + " " + content
  FOR EACH { pattern, name } IN MODEL_PATTERNS
    match = pattern.exec(text)
    IF match THEN
      IF name === null THEN RETURN match[0] normalized
      RETURN name
  END FOR
  RETURN null
END
```

**Anthropic MODEL_PATTERNS**:

| Pattern | Name |
|---------|------|
| `/\bclaude[- ]?4\b/i` | `'Claude 4'` |
| `/\bclaude[- ]?3\.?5[- ]?sonnet\b/i` | `'Claude 3.5 Sonnet'` |
| `/\bclaude[- ]?3\.?5[- ]?haiku\b/i` | `'Claude 3.5 Haiku'` |
| `/\bclaude[- ]?3\.?5[- ]?opus\b/i` | `'Claude 3.5 Opus'` |
| `/\bclaude[- ]?3[- ]?opus\b/i` | `'Claude 3 Opus'` |
| `/\bclaude[- ]?3[- ]?sonnet\b/i` | `'Claude 3 Sonnet'` |
| `/\bclaude[- ]?3[- ]?haiku\b/i` | `'Claude 3 Haiku'` |
| `/\bclaude[- ]?2\.?1\b/i` | `'Claude 2.1'` |
| `/\bclaude[- ]?2\b/i` | `'Claude 2'` |
| `/\bclaude\b/i` | `null` (use matched text) |

Note: Patterns ordered most-specific first to prevent early match on generic "Claude" before more specific variants.

### detectReleaseType()

#### Pseudocode

```
FUNCTION detectReleaseType(title: string, content: string) -> string | null
  text = (title + " " + content).toLowerCase()
  FOR EACH { keywords, type } IN RELEASE_PATTERNS
    IF any keyword IN text THEN RETURN type
  END FOR
  RETURN null
END
```

**RELEASE_PATTERNS** (same as OpenAIBlogAdapter):

| Keywords | Type |
|----------|------|
| `deprecat, sunset, retire, end of life, eol` | `'deprecation'` |
| `launch, introducing, announc, releas, now available, rolling out` | `'launch'` |
| `update, improv, upgrad, new version, enhanced` | `'update'` |
| `research, paper, study, findings` | `'research'` |

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `config.config.selectors` | valid CSSSelectors with `title` | N/A | Throws `no selectors configured` | With only `title` selector: returns items with empty content, null author, null date |
| `config.config.url` | valid URL string | N/A | Uses DEFAULT_URL `https://www.anthropic.com/blog` | URL with no path: origin used for relative URL resolution |
| `html` (to parseWithSelectors) | minimal valid HTML `<article><h2><a href="/x">T</a></h2></article>` | large HTML document | Returns `[]` (no containers matched) | Single article with minimal fields |
| `title` text | single character | N/A | Skip article (empty title) | Single whitespace-only string: trimmed to empty, skipped |
| `href` attribute | single character `/x` | full URL | Skip article (no href) | Relative path `/blog/post` resolved to `baseOrigin + href` |
| `content` text | empty string | N/A | Empty string returned (not null) | Whitespace-only: trimmed to empty string |
| Model pattern text | no model names in text | multiple model names in text | Returns null (no match) | Text matching multiple patterns: returns first match in pattern order |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| No selectors configured | `!selectors \|\| !selectors.title` | `Error('Anthropic blog fetch failed: no selectors configured')` | Caller must provide valid config with selectors |
| HTTP error response | `!response.ok` | `Error('Anthropic blog fetch failed: HTTP {status} {statusText}')` | Caller retries or logs; pipeline continues with other adapters |
| Network error (fetch throws) | `fetchFn` throws | Error propagates (unhandled) | Caller catches; pipeline continues with other adapters |
| Invalid baseUrl for URL parsing | `new URL(baseUrl)` throws | `baseOrigin` set to `''` | Relative URLs become relative-only (no origin prefix) |
| Malformed HTML | cheerio handles gracefully | Returns `[]` or partial results | No recovery needed; cheerio is tolerant |

## State Diagram

N/A — stateless feature. AnthropicBlogAdapter has no lifecycle state; each `fetch()` call is independent.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A | happy path | VS-1, FR-008 | Valid HTML with 2 articles containing titles, links, content, author, date; selectors pointing to correct elements | Returns `RawItem[2]` with correct title, absolute url, content, metadata.author, metadata.date, metadata.model_name, metadata.release_type | Missing field extraction or wrong return structure |
| B | happy path | VS-1, FR-008 | HTML article about "Introducing Claude 3.5 Sonnet" with launch keywords | Returns `RawItem[1]` with `model_name: 'Claude 3.5 Sonnet'`, `release_type: 'launch'` | Wrong model pattern matching for Anthropic models |
| C | happy path | VS-1 | Config with custom URL and custom headers | `fetchFn` called with custom URL and merged headers | Ignoring config URL or headers |
| D | error | §Interface Contract Raises | Config with `config.config = null` (no selectors) | Throws `Error('Anthropic blog fetch failed: no selectors configured')` | Missing validation allows crash on null access |
| E | error | §Interface Contract Raises | Config with `selectors: { }` (no title selector) | Throws `Error('Anthropic blog fetch failed: no selectors configured')` | Incomplete selector validation |
| F | error | §Interface Contract Raises | fetchFn returns `{ ok: false, status: 503, statusText: 'Service Unavailable' }` | Throws `Error('Anthropic blog fetch failed: HTTP 503 Service Unavailable')` | Missing HTTP error handling |
| G | boundary | §Algorithm boundary table | HTML with article missing title text (empty `<h2></h2>`) | Returns `[]` — article skipped | Off-by-one: including articles with empty titles |
| H | boundary | §Algorithm boundary table | HTML with article missing href (no `<a>` tag) | Returns `[]` — article skipped | Including articles without navigable URLs |
| I | boundary | §Algorithm boundary table | HTML with no articles matching selector | Returns `[]` | Crash on empty container set |
| J | boundary | §Algorithm boundary table | HTML with relative href `/blog/claude-3`; baseUrl `https://www.anthropic.com/blog` | Returns item with `url: 'https://www.anthropic.com/blog/claude-3'` | Incorrect relative URL resolution |
| K | boundary | §Algorithm boundary table | HTML with absolute href `https://example.com/post` | Returns item with `url: 'https://example.com/post'` (unchanged) | Incorrectly prepending origin to absolute URLs |
| L | boundary | §Algorithm boundary table | Article with no content/author/date selectors matched | Returns item with `content: ''`, `metadata.author: null`, `metadata.date: null` | Crash on missing optional fields instead of null |
| M | happy path | VS-1 | Text mentioning "Claude 3 Opus" and "deprecation" | Returns `model_name: 'Claude 3 Opus'`, `release_type: 'deprecation'` | Wrong model or release type detection |
| N | boundary | §Algorithm boundary table | Title+content with no model name or release keywords | Returns `metadata.model_name: null`, `metadata.release_type: null` | Crash or wrong default when no patterns match |
| O | error | §Error handling table | Invalid baseUrl (non-URL string) | `baseOrigin` falls back to `''`; relative URLs become relative-only strings | Crash on URL parse failure |
| P | boundary | §Algorithm boundary table | Text with "Claude" alone (no version number) | Returns matched text from regex (generic claude match) | Generic fallback pattern not working |

**Negative test ratio**: 9 negative tests (D, E, F, G, H, I, L, N, O) out of 16 total = **56%** (>= 40% threshold met)

## Tasks

### Task 1: Write failing tests
**Files**: `src/adapters/__tests__/anthropic-blog-adapter.test.ts`
**Steps**:
1. Create test file with imports for `AnthropicBlogAdapter`, `SourceConfig`, `RawItem`
2. Write test cases for each row in Test Inventory (A through P):
   - Create mock `fetchFn` returning configurable responses
   - Create helper to build `SourceConfig` with selectors
   - Create HTML fixtures with Anthropic blog-like structure
   - Test A: Two-article HTML, verify full extraction
   - Test B: Claude 3.5 Sonnet launch article, verify model_name and release_type
   - Test C: Custom URL and headers, verify fetchFn called correctly
   - Test D: Null config, verify throws
   - Test E: Empty selectors object, verify throws
   - Test F: HTTP 503 response, verify throws with status
   - Test G: Empty title, verify skipped
   - Test H: No href, verify skipped
   - Test I: No matching articles, verify empty array
   - Test J: Relative URL resolution
   - Test K: Absolute URL passthrough
   - Test L: Missing optional fields default to null/empty
   - Test M: Claude 3 Opus deprecation detection
   - Test N: No model/release matches return null
   - Test O: Invalid baseUrl fallback
   - Test P: Generic "Claude" match
3. Run: `npx vitest run src/adapters/__tests__/anthropic-blog-adapter.test.ts`
4. **Expected**: All tests FAIL (AnthropicBlogAdapter class does not exist yet)

### Task 2: Implement minimal code
**Files**: `src/adapters/anthropic-blog-adapter.ts`
**Steps**:
1. Create `AnthropicBlogAdapter` class implementing `SourceAdapter` interface per Interface Contract
2. Set `readonly name = 'anthropic-blog'` and `readonly type: SourceType = 'model_vendor'`
3. Implement constructor with optional `fetchFn` injection (per Algorithm §fetch pseudocode)
4. Implement `fetch()` method with selector validation, URL resolution, HTTP fetch, and delegation to `parseWithSelectors()` (per Algorithm §fetch)
5. Implement `parseWithSelectors()` with cheerio parsing, article iteration, URL resolution, and field extraction (per Algorithm §parseWithSelectors)
6. Implement `detectModelName()` with Anthropic MODEL_PATTERNS array (per Algorithm §detectModelName)
7. Implement `detectReleaseType()` with shared RELEASE_PATTERNS array (per Algorithm §detectReleaseType)
8. Export the class and re-export `CSSSelectors` type from qbitai-adapter
9. Run: `npx vitest run src/adapters/__tests__/anthropic-blog-adapter.test.ts`
10. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/adapters/__tests__/anthropic-blog-adapter.test.ts`
2. Check thresholds: line >= 90%, branch >= 80%
3. If below: add tests for uncovered branches, return to Task 1
4. Record coverage output as evidence

### Task 4: Refactor
1. Review for duplication with OpenAIBlogAdapter (shared RELEASE_PATTERNS, shared parseWithSelectors structure)
2. Extract shared constants if appropriate (only if it simplifies without coupling)
3. Ensure consistent naming and code style with existing adapters
4. Run: `npx vitest run src/adapters/__tests__/anthropic-blog-adapter.test.ts`
5. **Expected**: All tests PASS

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate 'src/adapters/anthropic-blog-adapter.ts'`
2. Check threshold: mutation score >= 80%
3. If below: add assertions that kill surviving mutants
4. Record mutation output as evidence

### Task 6: Create example
1. Create `examples/28-anthropic-blog-adapter.ts`
2. Update `examples/README.md` with entry for Feature #28
3. Run example to verify

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1 -> `fetch` postcondition)
- [x] All verification_steps traced to Test Inventory rows (VS-1 -> Tests A, B, C, M)
- [x] Algorithm pseudocode covers all non-trivial methods (fetch, parseWithSelectors, detectModelName, detectReleaseType)
- [x] Boundary table covers all algorithm parameters (selectors, url, html, title, href, content, model pattern text)
- [x] Error handling table covers all Raises entries (no selectors, HTTP error, network error, invalid URL, malformed HTML)
- [x] Test Inventory negative ratio >= 40% (56%)
- [x] Every skipped section has explicit "N/A — [reason]" (Component Data-Flow, Internal Sequence, State Diagram)
