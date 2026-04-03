# Feature Detailed Design: MetaAIBlogAdapter (Feature #30)

**Date**: 2026-04-03
**Feature**: #30 — MetaAIBlogAdapter
**Priority**: medium
**Dependencies**: Feature #8 (Source Adapter Registry)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.3
**SRS Reference**: FR-004, NFR-002

## Context

MetaAIBlogAdapter scrapes the Meta AI Blog for model release announcements using cheerio. It implements the `SourceAdapter` interface and extracts structured `RawItem[]` with title, URL, content, and metadata (author, date, model_name, release_type) from Meta AI's blog HTML. This follows the same GenericBlogAdapter pattern established by existing adapters (GoogleAIBlogAdapter, AnthropicBlogAdapter, OpenAIBlogAdapter) but with Meta-specific model detection patterns (Llama 4, Llama 3.x series, Llama 2, SAM, etc.).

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

- **Key classes**: `MetaAIBlogAdapter` implementing `SourceAdapter` with public `fetch()` and private `parseWithSelectors()`, `detectModelName()`, `detectReleaseType()` methods
- **Interaction flow**: `fetch(config)` → HTTP GET via injected `fetchFn` → `parseWithSelectors(html, selectors, baseUrl)` → returns `RawItem[]`
- **Third-party deps**: `cheerio ^1.0.0` (HTML parsing), injected `fetchFn` (HTTP requests, defaults to `globalThis.fetch`)
- **Deviations**: None. Follows the identical structural pattern as `GoogleAIBlogAdapter` (Feature #29) and `AnthropicBlogAdapter` (Feature #28) with Meta-specific model patterns.

## SRS Requirement

**FR-004: Model Updates Query** (Priority: Must)
**EARS**: When the Agent requests model updates via the `get_news` MCP tool with type filter, the system shall return updates from AI model vendor official blogs.

**Acceptance Criteria**:
- Given model update entries exist, when Agent calls `get_news(type="model_updates")`, then system returns entries from model vendor blogs (OpenAI, Anthropic, Google, Meta) sorted by date descending
- Given `get_news(type="model_updates", source="openai")`, then system returns only OpenAI blog entries
- Given `get_news(type="model_updates", source="unknown_vendor")`, then the system returns an MCP error response: `"invalid parameter: unknown source 'unknown_vendor'"`
- Given `get_news(type="invalid_type")`, then the system returns an MCP error response: `"invalid parameter: unknown type 'invalid_type'"`

**NFR-002: Portability** — Data source extensibility via configuration. Adding a new data source requires only configuration file changes, no code changes.

**Feature Verification Step (VS-1)**: Given a valid Meta AI Blog HTML page, when MetaAIBlogAdapter.fetch(config) is called, then it returns RawItem[] with title, url, content, and metadata.

## Component Data-Flow Diagram

N/A — single-class feature, see Interface Contract below. MetaAIBlogAdapter is a single class with private helper methods; no internal component collaboration beyond sequential private method calls within `fetch()`.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `fetch` | `fetch(config: SourceConfig): Promise<RawItem[]>` | Given a valid `SourceConfig` with `config.config.selectors.title` defined and a reachable URL | Returns `RawItem[]` where each item has non-empty `title`, absolute `url`, `content` string, and `metadata` object with `author: string\|null`, `date: string\|null`, `model_name: string\|null`, `release_type: string\|null` | `Error('Meta AI blog fetch failed: no selectors configured')` when `selectors` or `selectors.title` is missing; `Error('Meta AI blog fetch failed: HTTP {status} {statusText}')` when HTTP response is not ok |
| `parseWithSelectors` (private) | `parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string): RawItem[]` | Given a valid HTML string and valid `CSSSelectors` with `title` defined | Returns `RawItem[]` — skips articles missing title or href; resolves relative URLs against baseUrl origin; extracts model_name and release_type from title+content text | N/A (private, errors propagate from callers) |
| `detectModelName` (private) | `detectModelName(title: string, content: string): string\|null` | Given non-null title and content strings | Returns the first matched Meta AI model name from `MODEL_PATTERNS` or null if none match | N/A |
| `detectReleaseType` (private) | `detectReleaseType(title: string, content: string): string\|null` | Given non-null title and content strings | Returns the first matched release type (`'launch'`, `'update'`, `'deprecation'`, `'research'`) or null if none match | N/A |

**Design rationale**:
- `fetchFn` is injectable via constructor to allow test doubles without mocking globals — identical pattern to GoogleAIBlogAdapter and AnthropicBlogAdapter
- Model patterns are Meta-specific: Llama family (Llama 4, Llama 3.x, Llama 2), SAM, and other Meta AI models; ordered most-specific first
- Same `CSSSelectors` interface reused from `qbitai-adapter.ts` for consistency across all blog adapters
- Default URL is `https://ai.meta.com/blog/` but overridable via `config.config.url`
- Adapter name is `'meta-ai-blog'` and type is `'model_vendor'` to align with registry expectations
- **Cross-feature contract alignment**: MetaAIBlogAdapter appears in Design §6.3 external interfaces as IFR-006 (Model Vendor Blogs — HTTPS/HTML, no auth, 1 req/sec rate limit). The `fetch()` return type `Promise<RawItem[]>` satisfies the P1-SourceAdapter contract row in the priority matrix (row P2, §6.3 row IFR-006). No Contract ID is listed in §6.2 HTTP Endpoints for this adapter (it is an external consumer, not an internal HTTP provider). No deviation required.

## Visual Rendering Contract

N/A — backend-only feature. `ui: false` per feature definition; CON-001 states no UI — system consumed only by OpenClaw Agent via MCP.

## Internal Sequence Diagram

N/A — single-class implementation, error paths documented in Algorithm error handling table below. The class has only private helper methods called sequentially within `fetch()`, with no cross-object message passing.

## Algorithm / Core Logic

### fetch()

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: fetch config] --> B{selectors and selectors.title exist?}
    B -->|No| C[Throw: Meta AI blog fetch failed: no selectors configured]
    B -->|Yes| D[Resolve URL from config.config.url OR DEFAULT_URL]
    D --> E[Merge configHeaders with User-Agent header]
    E --> F[HTTP GET url with headers via fetchFn]
    F --> G{response.ok?}
    G -->|No| H[Throw: Meta AI blog fetch failed: HTTP status statusText]
    G -->|Yes| I[Await response.text to get html]
    I --> J[Call parseWithSelectors html, selectors, url]
    J --> K[Return RawItem array]
```

#### Pseudocode

```
FUNCTION fetch(config: SourceConfig) -> Promise<RawItem[]>
  // Step 1: Extract and validate selectors
  cfg = config.config as Record<string, unknown> | null
  selectors = cfg?.selectors as CSSSelectors | undefined
  IF !selectors OR !selectors.title THEN
    THROW Error("Meta AI blog fetch failed: no selectors configured")

  // Step 2: Resolve URL
  url = (cfg?.url as string) OR DEFAULT_URL  // DEFAULT_URL = "https://ai.meta.com/blog/"

  // Step 3: Merge headers
  configHeaders = (cfg?.headers as Record<string, string>) ?? {}

  // Step 4: HTTP fetch with User-Agent
  response = AWAIT fetchFn(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; Athena/1.0)", ...configHeaders } })
  IF !response.ok THEN
    THROW Error("Meta AI blog fetch failed: HTTP " + response.status + " " + (response.statusText ?? ""))

  // Step 5: Parse HTML
  html = AWAIT response.text()
  RETURN parseWithSelectors(html, selectors, url)
END
```

### parseWithSelectors()

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: parseWithSelectors html, selectors, baseUrl] --> B[Load HTML with cheerio.load]
    B --> C[articleSelector = selectors.article OR 'article']
    C --> D[Try resolve baseOrigin from new URL baseUrl .origin]
    D --> E{URL parse successful?}
    E -->|Yes| F[baseOrigin = origin string]
    E -->|No| G[baseOrigin = empty string]
    F --> H[containers = dollar sign articleSelector]
    G --> H
    H --> I{More containers?}
    I -->|No| J[Return results array]
    I -->|Yes| K[titleEl = container.find selectors.title .first]
    K --> L[title = titleEl.text.trim]
    L --> M{title non-empty?}
    M -->|No| I
    M -->|Yes| N[Resolve linkEl: selectors.link OR titleEl a OR container a]
    N --> O[href = linkEl.attr href]
    O --> P{href exists?}
    P -->|No| I
    P -->|Yes| Q{href starts with http?}
    Q -->|Yes| R[url = href unchanged]
    Q -->|No| S[url = baseOrigin + href]
    R --> T[Extract content, author, date using optional selectors]
    S --> T
    T --> U[modelName = detectModelName title, content]
    U --> V[releaseType = detectReleaseType title, content]
    V --> W[Push RawItem to results array]
    W --> I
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
    titleEl = container.find(selectors.title).first()
    title = titleEl.text().trim()
    IF !title THEN CONTINUE

    linkEl = selectors.link
             ? container.find(selectors.link).first()
             : (titleEl.find("a").first().length > 0
                ? titleEl.find("a").first()
                : container.find("a").first())
    href = linkEl.attr("href")
    IF !href THEN CONTINUE

    url = href.startsWith("http") ? href : baseOrigin + href

    content = selectors.content
              ? container.find(selectors.content).first().text().trim()
              : ""

    authorText = selectors.author
                 ? container.find(selectors.author).first().text().trim()
                 : ""
    author = authorText OR null

    dateText = selectors.date
               ? container.find(selectors.date).first().text().trim()
               : ""
    date = dateText OR null

    modelName = detectModelName(title, content)
    releaseType = detectReleaseType(title, content)

    results.push({ title, url, content, metadata: { author, date, model_name: modelName, release_type: releaseType } })
  END FOR

  RETURN results
END
```

### detectModelName()

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: detectModelName title, content] --> B[text = title + space + content]
    B --> C[i = 0]
    C --> D{i < MODEL_PATTERNS.length?}
    D -->|No| E[Return null]
    D -->|Yes| F[match = MODEL_PATTERNS i .pattern.exec text]
    F --> G{match exists?}
    G -->|No| H[i = i + 1]
    H --> D
    G -->|Yes| I{MODEL_PATTERNS i .name === null?}
    I -->|Yes| J[Return match 0 normalized: replace whitespace and trim]
    I -->|No| K[Return MODEL_PATTERNS i .name]
```

#### Pseudocode

```
FUNCTION detectModelName(title: string, content: string) -> string | null
  text = title + " " + content
  FOR EACH { pattern, name } IN MODEL_PATTERNS
    match = pattern.exec(text)
    IF match THEN
      IF name === null THEN
        RETURN match[0].replace(/\s+/g, ' ').trim()  // normalize whitespace
      RETURN name
  END FOR
  RETURN null
END
```

**Meta AI MODEL_PATTERNS** (ordered most-specific first to prevent premature generic match):

| Pattern | Name |
|---------|------|
| `/\bllama[- ]?4[- ]?scout\b/i` | `'Llama 4 Scout'` |
| `/\bllama[- ]?4[- ]?maverick\b/i` | `'Llama 4 Maverick'` |
| `/\bllama[- ]?4\b/i` | `'Llama 4'` |
| `/\bllama[- ]?3\.?3\b/i` | `'Llama 3.3'` |
| `/\bllama[- ]?3\.?2\b/i` | `'Llama 3.2'` |
| `/\bllama[- ]?3\.?1\b/i` | `'Llama 3.1'` |
| `/\bllama[- ]?3\b/i` | `'Llama 3'` |
| `/\bllama[- ]?2\b/i` | `'Llama 2'` |
| `/\bcode[- ]?llama\b/i` | `'Code Llama'` |
| `/\bsam[- ]?2\b/i` | `'SAM 2'` |
| `/\bsam\b/i` | `'SAM'` |
| `/\bimagine\b/i` | `'Imagine'` |
| `/\bllama\b/i` | `null` (use matched text) |

Note: `Llama 4 Scout` and `Llama 4 Maverick` are listed before generic `Llama 4` to ensure specific variants match first. Generic `\bllama\b` catch-all is last, returning matched text when no versioned pattern matches.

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

**RELEASE_PATTERNS** (identical to GoogleAIBlogAdapter and AnthropicBlogAdapter):

| Keywords | Type |
|----------|------|
| `deprecat, sunset, retire, end of life, eol` | `'deprecation'` |
| `launch, introducing, announc, releas, now available, rolling out` | `'launch'` |
| `update, improv, upgrad, new version, enhanced` | `'update'` |
| `research, paper, study, findings` | `'research'` |

Note: Patterns checked in order; first match wins. `deprecation` is first to handle articles that simultaneously announce deprecation and launch of a successor.

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `config.config.selectors` | valid `CSSSelectors` with `title` key | N/A | Throws `'no selectors configured'` | With only `title` selector: returns items with `content: ''`, `author: null`, `date: null` |
| `config.config.url` | valid URL string | N/A | Uses DEFAULT_URL `https://ai.meta.com/blog/` | URL with no path: origin used as base for relative URL resolution |
| `html` (to parseWithSelectors) | minimal valid HTML `<article><h2><a href="/x">T</a></h2></article>` | large multi-article HTML page | Returns `[]` (no containers matched by selector) | Single article with minimal required fields |
| `title` text | single character | N/A | Skip article (empty string after trim) | Single whitespace-only text: trimmed to empty, article skipped |
| `href` attribute | single character `/x` | full absolute URL | Skip article (no href) | Relative path `/blog/post` → `baseOrigin + href`; absolute URL passes through unchanged |
| `content` text | empty string `""` | N/A | Returns `""` (not null) | Whitespace-only string: trimmed to `""` |
| Model pattern text | no Meta model names | text with multiple model names | Returns `null` | Text matching multiple patterns returns first match in MODEL_PATTERNS order |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| No selectors configured | `!selectors \|\| !selectors.title` | `Error('Meta AI blog fetch failed: no selectors configured')` | Caller must provide valid `SourceConfig` with `selectors.title` |
| HTTP error response | `!response.ok` | `Error('Meta AI blog fetch failed: HTTP {status} {statusText}')` | Caller retries or logs; pipeline continues with other adapters |
| Network error (fetch throws) | `fetchFn` throws exception | Error propagates unhandled up the call stack | Caller catches; pipeline continues with other adapters |
| Invalid baseUrl for URL parsing | `new URL(baseUrl)` throws | `baseOrigin` set to `''` | Relative URLs become relative-only strings (no origin prefix); no crash |
| Malformed HTML | cheerio parses tolerantly | Returns `[]` or partial results with matched elements | No explicit recovery; cheerio handles gracefully |
| HTTP 5xx without statusText | `response.statusText` is `undefined` | Error message uses `''` for statusText: `'Meta AI blog fetch failed: HTTP 500 '` | Caller inspects error message; status code still present |

## State Diagram

N/A — stateless feature. `MetaAIBlogAdapter` has no lifecycle state; each `fetch()` call is fully independent with no shared mutable state between calls.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A | FUNC/happy | VS-1, FR-004 AC-1 | Valid HTML with 2 articles; titles include "Introducing Llama 4" and "Llama 3.1 update"; selectors pointing to correct elements | Returns `RawItem[2]` with correct `title`, absolute `url`, `content`, `metadata.author`, `metadata.date`, `metadata.model_name: 'Llama 4'` / `'Llama 3.1'`, `metadata.release_type: 'launch'` / `'update'` | Missing field extraction or wrong return structure |
| B | FUNC/happy | VS-1, FR-004 AC-1 | HTML article about "Announcing Llama 4 Scout" with "now available" in content | Returns `RawItem[1]` with `model_name: 'Llama 4 Scout'`, `release_type: 'launch'` | Llama 4 Scout pattern not ordered before generic Llama 4 |
| C | FUNC/happy | VS-1 | Config with custom URL `https://ai.meta.com/research/` and custom headers `{ 'X-Custom': 'test' }` | `fetchFn` called with custom URL and merged headers including `User-Agent` and `X-Custom` | Ignoring `config.config.url` or failing to merge custom headers |
| D | FUNC/happy | §Interface Contract `fetch` postconditions | Config with no `url` field (url=undefined) | `fetchFn` called with default URL `https://ai.meta.com/blog/` | Default URL not applied when config URL is absent |
| E | FUNC/happy | §Interface Contract `parseWithSelectors` | HTML with relative href `/blog/llama-4`; baseUrl `https://ai.meta.com/blog/` | Returns item with `url: 'https://ai.meta.com/blog/llama-4'` | Incorrect relative URL resolution: missing origin prefix |
| F | FUNC/happy | §Interface Contract `parseWithSelectors` | HTML with absolute href `https://example.com/post` | Returns item with `url: 'https://example.com/post'` (unchanged) | Incorrectly prepending origin to absolute URLs |
| G | FUNC/error | §Interface Contract `fetch` Raises | Config with `config.config = null` | Throws `Error('Meta AI blog fetch failed: no selectors configured')` | Missing null guard causes crash on `cfg?.selectors` access |
| H | FUNC/error | §Interface Contract `fetch` Raises | Config with `config.config = undefined` | Throws `Error('Meta AI blog fetch failed: no selectors configured')` | Undefined config not treated same as null |
| I | FUNC/error | §Interface Contract `fetch` Raises | Config with `selectors: {}` (no `title` key) | Throws `Error('Meta AI blog fetch failed: no selectors configured')` | Incomplete selector validation: only checks for `selectors` object, not `title` property |
| J | FUNC/error | §Interface Contract `fetch` Raises | `fetchFn` returns `{ ok: false, status: 503, statusText: 'Service Unavailable' }` | Throws `Error('Meta AI blog fetch failed: HTTP 503 Service Unavailable')` | Missing HTTP error branch: returning empty array instead of throwing |
| K | FUNC/error | §Error Handling table | `fetchFn` rejects with `new Error('ECONNREFUSED')` | Error propagates: `rejects.toThrow('ECONNREFUSED')` | Silently swallowing network errors |
| L | FUNC/error | §Error Handling table | `fetchFn` returns `{ ok: false, status: 500, statusText: undefined }` | Throws `Error` matching `/Meta AI blog fetch failed: HTTP 500/` | Missing fallback for undefined statusText causing string concat crash |
| M | BNDRY/edge | §Algorithm boundary table — `title` | HTML with article that has empty title `<h2></h2><a href="/x">link</a>` | Returns `[]` (article skipped) | Off-by-one: including articles with empty titles in results |
| N | BNDRY/edge | §Algorithm boundary table — `href` | HTML with article that has no `<a>` tag | Returns `[]` (article skipped) | Including articles without navigable URLs in results |
| O | BNDRY/edge | §Algorithm boundary table — `html` | `<html><body></body></html>` (no articles) | Returns `[]` | Crash on empty container set |
| P | BNDRY/edge | §Algorithm boundary table — optional selectors | Article with no content/author/date selectors matched | Returns item with `content: ''`, `metadata.author: null`, `metadata.date: null` | Crash or non-null on missing optional fields |
| Q | BNDRY/edge | §Algorithm boundary table — whitespace | Article date selector matches only whitespace `  ` | Returns item with `metadata.date: null` | Whitespace not trimmed before null coercion |
| R | BNDRY/edge | §Algorithm boundary table — `baseUrl` | Invalid baseUrl string `not-a-valid-url` passed to parseWithSelectors; article has relative href `/relative` | Returns item with `url: '/relative'` (no crash) | Crash on `new URL(baseUrl)` failure in parseWithSelectors |
| S | BNDRY/edge | §Algorithm boundary table — `selectors.article` | Config with empty string `selectors.article: ''`; HTML uses `<article>` tags | Falls back to `'article'` default selector; returns articles | Empty article selector crashes cheerio or returns nothing |
| T | BNDRY/edge | §detectModelName — pattern order | Title `'Introducing Llama 4 Maverick'` | Returns `model_name: 'Llama 4 Maverick'` (not `'Llama 4'` or generic `'Llama'`) | Llama 4 generic pattern fires before Llama 4 Maverick |
| U | BNDRY/edge | §detectModelName — catch-all | Title `'Llama makes AI open'` (no version) | Returns generic matched text `'Llama'` via catch-all null-name pattern | Catch-all pattern missing; returns null for unversioned Llama mentions |
| V | BNDRY/edge | §detectModelName — no match | Title `'Our commitment to responsible AI'` / content with no model names | Returns `metadata.model_name: null` | Returning wrong default instead of null |
| W | BNDRY/edge | §detectReleaseType — priority | Title `'Deprecating Llama 2 and launching Llama 3'` (both deprecat + launch keywords) | Returns `release_type: 'deprecation'` (first pattern wins) | Release type priority order not enforced |
| X | BNDRY/edge | §detectReleaseType — no match | Title `'Team update'` / content `'Our engineering team is growing'` with no keywords | Returns `metadata.release_type: null` | Returning wrong default instead of null |
| Y | FUNC/happy | §detectModelName — Llama 3.x variants | Articles with titles `'Llama 3.3'`, `'Llama 3.2'`, `'Llama 3.1'`, `'Llama 3'` | Returns correct versioned model name for each | Version sub-patterns missing or not matched before generic Llama 3 |
| Z | FUNC/happy | §detectModelName — SAM/Imagine | Articles with titles `'SAM 2 video segmentation'` and `'Imagine text to image'` | Returns `model_name: 'SAM 2'` and `model_name: 'Imagine'` respectively | Non-Llama Meta model patterns absent |
| AA | FUNC/happy | §detectModelName — Code Llama | Title `'Code Llama programming assistant'` | Returns `model_name: 'Code Llama'` | Code Llama pattern missing |
| AB | FUNC/happy | §detectModelName — content detection | Title `'AI progress update'` / content `'We have improved Llama 4 Scout capabilities'` | Returns `model_name: 'Llama 4 Scout'` (detected from content, not title) | Model name detection only checks title, not combined text |
| AC | FUNC/happy | §Interface Contract — adapter identity | Instantiate `new MetaAIBlogAdapter()` | `adapter.name === 'meta-ai-blog'`, `adapter.type === 'model_vendor'` | Wrong adapter name or type breaks registry lookup |
| AD | FUNC/happy | §Interface Contract `parseWithSelectors` — explicit link selector | HTML with explicit link `<a class="read-more" href="https://ai.meta.com/blog/llama">Read</a>` separate from title; config has `selectors.link: '.read-more'` | Returns item with `url: 'https://ai.meta.com/blog/llama'` | Explicit link selector ignored; wrong href used |
| AE | INTG/http | §Interface Contract `fetch` + IFR-006 | Real HTTP GET to `https://ai.meta.com/blog/` via undici with minimal selectors | Returns `RawItem[]` (possibly empty); each item has `title: string`, `url: string`, `content: string`, `metadata` defined; OR throws `'Meta AI blog fetch failed: HTTP {code}'` | Wrong HTTP client config, SSL/TLS failure, or timeout not handled |

**Negative test ratio**: Tests G, H, I, J, K, L, M, N, O, P, Q, R, S, V, W, X = 16 negative tests out of 31 total = **52%** (>= 40% threshold met).

## Tasks

### Task 1: Write failing tests
**Files**: `src/adapters/meta-ai-blog-adapter.test.ts`
**Steps**:
1. Create test file with imports: `import { describe, it, expect, vi } from 'vitest'`, `import { MetaAIBlogAdapter } from './meta-ai-blog-adapter.js'`, `import type { SourceConfig } from './types.js'`
2. Create helper functions:
   - `makeConfig(overrides?)` — builds `SourceConfig` with default Meta AI blog URL and selectors
   - `makeArticle(title, href, content, author, date)` — builds HTML article fragment
   - `makeHtml(articles[])` — wraps articles in `<html><body>`
   - `makeFetchFn(response)` — creates `vi.fn()` mock returning configured response
3. Write test cases for each row in Test Inventory:
   - Test A: Two articles, full field extraction including model_name and release_type
   - Test B: Llama 4 Scout detection (model pattern priority)
   - Test C: Custom URL and custom headers merged with User-Agent
   - Test D: Default URL used when config has no url
   - Test E: Relative URL resolved to absolute using base origin
   - Test F: Absolute URL passed through unchanged
   - Test G: config.config = null → throws no selectors error
   - Test H: config.config = undefined → throws no selectors error
   - Test I: selectors without title → throws no selectors error
   - Test J: HTTP 503 response → throws with status code
   - Test K: fetchFn rejects with ECONNREFUSED → error propagates
   - Test L: HTTP 500 with undefined statusText → throws with status
   - Test M: Empty title article → skipped
   - Test N: No href article → skipped
   - Test O: Empty HTML → returns []
   - Test P: Missing optional selectors → null/empty defaults
   - Test Q: Whitespace-only date → metadata.date is null
   - Test R: Invalid baseUrl → graceful fallback, no crash
   - Test S: Empty article selector → falls back to 'article' default
   - Test T: Llama 4 Maverick pattern priority over Llama 4
   - Test U: Generic Llama catch-all returns matched text
   - Test V: No model name → null
   - Test W: Deprecation keyword priority over launch
   - Test X: No release keywords → null
   - Test Y: Llama 3.x version variants detected correctly
   - Test Z: SAM 2 and Imagine model patterns
   - Test AA: Code Llama pattern
   - Test AB: Model name detected from content (not title)
   - Test AC: Adapter name and type identity
   - Test AD: Explicit link selector used
4. Run: `npx vitest run src/adapters/meta-ai-blog-adapter.test.ts`
5. **Expected**: All tests FAIL (MetaAIBlogAdapter does not exist yet)

### Task 2: Implement minimal code
**Files**: `src/adapters/meta-ai-blog-adapter.ts`
**Steps**:
1. Create file with imports: `import * as cheerio from 'cheerio'`, `import type { SourceAdapter, SourceConfig, RawItem, SourceType } from './types.js'`, `import type { CSSSelectors } from './qbitai-adapter.js'`
2. Define `DEFAULT_URL = 'https://ai.meta.com/blog/'` constant
3. Define `FetchFn` type alias (identical to GoogleAIBlogAdapter)
4. Define `ModelPattern` interface and `META_MODEL_PATTERNS` array per Algorithm §detectModelName table (13 patterns)
5. Define `ReleasePattern` interface and `RELEASE_PATTERNS` array per Algorithm §detectReleaseType table (4 patterns)
6. Implement `MetaAIBlogAdapter` class:
   - `readonly name = 'meta-ai-blog'`
   - `readonly type: SourceType = 'model_vendor'`
   - Constructor with optional `fetchFn` injection per Interface Contract
   - `fetch(config)` per Algorithm §fetch pseudocode
   - `parseWithSelectors(html, selectors, baseUrl)` per Algorithm §parseWithSelectors pseudocode
   - `detectModelName(title, content)` per Algorithm §detectModelName pseudocode
   - `detectReleaseType(title, content)` per Algorithm §detectReleaseType pseudocode
7. Export the class: `export { MetaAIBlogAdapter }`
8. Run: `npx vitest run src/adapters/meta-ai-blog-adapter.test.ts`
9. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/adapters/meta-ai-blog-adapter.test.ts`
2. Check thresholds: line coverage >= 90%, branch coverage >= 80%
3. If below: identify uncovered branches (e.g., `selectors.link` path, `name === null` path), add targeted tests, return to Task 1
4. Record coverage output as evidence

### Task 4: Refactor
1. Review for duplication with `GoogleAIBlogAdapter` and `AnthropicBlogAdapter` (shared `RELEASE_PATTERNS`, shared `parseWithSelectors` structure)
2. Ensure `FetchFn` type alias is consistent with existing adapters (identical signature)
3. Verify model patterns are ordered correctly (most specific first: Llama 4 Scout/Maverick before Llama 4, Llama 3.x before Llama 3)
4. Confirm error message prefix is exactly `'Meta AI blog fetch failed:'` to match test expectations
5. Run: `npx vitest run src/adapters/meta-ai-blog-adapter.test.ts`
6. **Expected**: All tests PASS

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate 'src/adapters/meta-ai-blog-adapter.ts'`
2. Check threshold: mutation score >= 80%
3. If below: identify surviving mutants (likely in `detectModelName` pattern order or `detectReleaseType` keyword checks) and add assertions that kill them
4. Record mutation output as evidence

## Verification Checklist
- [x] All SRS acceptance criteria (from FR-004) traced to Interface Contract postconditions — VS-1 → `fetch` postconditions; FR-004 AC-1 → `fetch` returns RawItem[] from Meta vendor blog
- [x] All SRS acceptance criteria (from FR-004) traced to Test Inventory rows — VS-1 → Tests A, B, C, D; AC-1 → Tests A, B; adapter identity → Test AC
- [x] Algorithm pseudocode covers all non-trivial methods — `fetch`, `parseWithSelectors`, `detectModelName`, `detectReleaseType`
- [x] Boundary table covers all algorithm parameters — selectors, url, html, title, href, content, model pattern text
- [x] Error handling table covers all Raises entries — no selectors, HTTP error, network error, invalid URL, malformed HTML, undefined statusText
- [x] Test Inventory negative ratio >= 40% — 16/31 = 52%
- [x] Visual Rendering Contract — N/A (ui: false, backend-only)
- [x] Each Visual Rendering Contract element has >= 1 UI/render row — N/A (no visual elements)
- [x] Every skipped section has explicit "N/A — [reason]" — Component Data-Flow, Internal Sequence Diagram, State Diagram, Visual Rendering Contract
- [x] All functions/methods named in §4.3 have at least one Test Inventory row — `fetch` (Tests A-D, G-L), `parseWithSelectors` (Tests E, F, M-S, AD), `detectModelName` (Tests B, T-V, Y-AB), `detectReleaseType` (Tests A, W-X)
