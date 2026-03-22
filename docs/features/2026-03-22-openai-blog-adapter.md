# Feature Detailed Design: OpenAIBlogAdapter (Feature #27)

**Date**: 2026-03-22
**Feature**: #27 — OpenAIBlogAdapter
**Priority**: medium
**Dependencies**: Feature #8 (SourceAdapter interface / types)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.3
**SRS Reference**: FR-004, FR-005

## Context

OpenAIBlogAdapter scrapes the OpenAI blog for model release announcements using cheerio, implementing the `SourceAdapter` interface. It follows the GenericBlogAdapter CSS-selector-driven pattern from § 4.3, producing `RawItem[]` with title, url, content, and metadata including `model_name` and `release_type` where detectable from the page content. This adapter enables the `get_news(type="model_updates", source="openai")` query path defined in FR-004.

## Design Alignment

### System Design § 4.3 — Source Adapters

The system design specifies that `GenericBlogAdapter` uses CSS selectors from config to extract data, covering model vendor blogs including OpenAI. Each adapter implements the `SourceAdapter` interface with `name`, `type`, and `fetch(config)`. Config format: `{ url, selectors: { title, content, date, author }, headers, rateLimit }`. Adapters use undici for HTTP and cheerio for HTML parsing.

```mermaid
classDiagram
    class SourceAdapter {
        <<interface>>
        +name: string
        +type: SourceType
        +fetch(config: SourceConfig): Promise~RawItem[]~
    }

    class OpenAIBlogAdapter {
        +name: "openai-blog"
        +type: "model_vendor"
        +fetch(config: SourceConfig): Promise~RawItem[]~
        -parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string): RawItem[]
        -detectModelName(title: string, content: string): string | null
        -detectReleaseType(title: string, content: string): string | null
    }

    SourceAdapter <|.. OpenAIBlogAdapter
```

- **Key classes**: `OpenAIBlogAdapter` implementing `SourceAdapter`; reuses `CSSSelectors` type from qbitai-adapter
- **Interaction flow**: `fetch(config)` -> HTTP GET -> `parseWithSelectors(html, selectors, baseUrl)` (which calls `detectModelName` and `detectReleaseType` per item) -> `RawItem[]`
- **Third-party deps**: `cheerio` (HTML parsing), `undici` (HTTP fetch, injected)
- **Deviations**: Extends the base GenericBlogAdapter pattern with `detectModelName` and `detectReleaseType` private methods that enrich `metadata` with `model_name` and `release_type` fields. This is a feature-specific enrichment not present in other adapters but required by the verification steps.

## SRS Requirement

### FR-004: Model Updates Query

**Priority**: Must
**EARS**: When the Agent requests model updates via the `get_news` MCP tool with type filter, the system shall return updates from AI model vendor official blogs.
**Acceptance Criteria**:
- Given model update entries exist, when Agent calls `get_news(type="model_updates")`, then system returns entries from model vendor blogs (OpenAI, Anthropic, Google, Meta) sorted by date descending
- Given `get_news(type="model_updates", source="openai")`, then system returns only OpenAI blog entries
- Given `get_news(type="model_updates", source="unknown_vendor")`, then the system returns an MCP error response: `"invalid parameter: unknown source 'unknown_vendor'"`
- Given `get_news(type="invalid_type")`, then the system returns an MCP error response: `"invalid parameter: unknown type 'invalid_type'"`

### FR-005: Scheduled Data Collection

**Priority**: Must
**EARS**: The system shall crawl all configured data sources once per day at a configurable fixed time.

### Feature Verification Steps

- VS-1: Given a valid OpenAI blog HTML page, when `OpenAIBlogAdapter.fetch(config)` is called, then it returns `RawItem[]` with title, url, content, and metadata including `model_name` and `release_type` where detectable

## Component Data-Flow Diagram

N/A — single-class feature, see Interface Contract below. `OpenAIBlogAdapter` is a single class with one public method (`fetch`) delegating to private methods (`parseWithSelectors`, `detectModelName`, `detectReleaseType`). No internal component collaboration beyond this.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `fetch` | `fetch(config: SourceConfig): Promise<RawItem[]>` | Given `config.config` is non-null and contains `selectors` with at least a `title` property | Returns `RawItem[]` where each item has non-empty `title`, non-empty `url`, `content` (string, may be empty), and `metadata` with `author` (string or null), `date` (string or null), `model_name` (string or null), and `release_type` (string or null). Items with empty title or missing href are excluded. | `Error('OpenAI blog fetch failed: no selectors configured')` when `config.config` is null/undefined or `selectors.title` is falsy; `Error('OpenAI blog fetch failed: HTTP {status} {statusText}')` when HTTP response is not ok; propagates network errors from fetch function |
| `parseWithSelectors` (private) | `parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string): RawItem[]` | `html` is a string (may be empty); `selectors.title` is non-empty; `baseUrl` is a string | Returns `RawItem[]` parsed from HTML. Articles with empty title or no href are skipped. Relative URLs are resolved against `baseUrl` origin. Each item's metadata includes `model_name` and `release_type` from detection. | None (returns empty array on no matches) |
| `detectModelName` (private) | `detectModelName(title: string, content: string): string \| null` | `title` and `content` are strings | Returns the detected model name (e.g., "GPT-4o", "o3", "GPT-5", "DALL-E 4", "Sora") if a known pattern matches in title or content; otherwise `null` | None |
| `detectReleaseType` (private) | `detectReleaseType(title: string, content: string): string \| null` | `title` and `content` are strings | Returns one of `"launch"`, `"update"`, `"research"`, `"deprecation"` if a keyword pattern matches in title or content; otherwise `null` | None |

**Design rationale**:
- Constructor accepts optional `fetchFn` for dependency injection / testability (same pattern as QbitaiAdapter)
- Default URL is `https://openai.com/blog` — overridden by `config.config.url`
- `type` is `"model_vendor"` (not `"news"`) to enable filtering by `get_news(type="model_updates")`
- `detectModelName` uses a regex-based pattern list of known OpenAI model families; returns the first match
- `detectReleaseType` uses keyword matching on title+content to classify announcements; returns the first match or null
- Model name detection is best-effort — null is a valid return when no known pattern matches

## Internal Sequence Diagram

N/A — single-class implementation, error paths documented in Algorithm error handling table below. The class has one public method calling private methods with no cross-object delegation.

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
    P --> Q[detectModelName from title + content]
    Q --> R[detectReleaseType from title + content]
    R --> S[Push RawItem with enriched metadata]
    S --> G
    G -->|Done| T[Return results array]
```

### detectModelName(title, content)

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: combine title + content] --> B[Combine text = title + space + content]
    B --> C{Match against model patterns?}
    C -->|Yes| D[Return matched model name]
    C -->|No| E[Return null]
```

#### Pseudocode

```
FUNCTION fetch(config: SourceConfig) -> Promise<RawItem[]>
  // Step 1: Validate selectors
  cfg = config.config as Record
  selectors = cfg?.selectors as CSSSelectors
  IF NOT selectors OR NOT selectors.title THEN
    THROW Error("OpenAI blog fetch failed: no selectors configured")

  // Step 2: Resolve URL
  url = cfg.url OR DEFAULT_URL ("https://openai.com/blog")

  // Step 3: Build headers and fetch
  headers = merge("User-Agent: Mozilla/5.0 (compatible; Athena/1.0)", cfg.headers)
  response = await fetchFn(url, { headers })

  // Step 4: Check response
  IF NOT response.ok THEN
    THROW Error("OpenAI blog fetch failed: HTTP {status} {statusText}")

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

    // Model vendor enrichment
    model_name = detectModelName(title, content)
    release_type = detectReleaseType(title, content)

    results.push({ title, url, content, metadata: { author, date, model_name, release_type } })
  END FOR

  RETURN results
END

FUNCTION detectModelName(title: string, content: string) -> string | null
  text = (title + " " + content).toLowerCase()
  MODEL_PATTERNS = [
    { pattern: /\bgpt-4o\b/i, name: "GPT-4o" },
    { pattern: /\bgpt-4\.?5\b/i, name: "GPT-4.5" },
    { pattern: /\bgpt-5\b/i, name: "GPT-5" },
    { pattern: /\bgpt-4\b/i, name: "GPT-4" },
    { pattern: /\bo3\b/i, name: "o3" },
    { pattern: /\bo4-mini\b/i, name: "o4-mini" },
    { pattern: /\bo1\b/i, name: "o1" },
    { pattern: /\bdall[- ]?e\s*\d*/i, name: extracted },
    { pattern: /\bsora\b/i, name: "Sora" },
    { pattern: /\bcodex\b/i, name: "Codex" },
    { pattern: /\bwhisper\b/i, name: "Whisper" },
  ]
  FOR EACH { pattern, name } IN MODEL_PATTERNS
    IF pattern matches text THEN RETURN name
  END FOR
  RETURN null
END

FUNCTION detectReleaseType(title: string, content: string) -> string | null
  text = (title + " " + content).toLowerCase()
  RELEASE_PATTERNS = [
    { keywords: ["deprecat", "sunset", "retire", "end of life", "eol"], type: "deprecation" },
    { keywords: ["launch", "introducing", "announc", "releas", "now available", "rolling out"], type: "launch" },
    { keywords: ["update", "improv", "upgrad", "new version", "enhanced"], type: "update" },
    { keywords: ["research", "paper", "study", "findings"], type: "research" },
  ]
  FOR EACH { keywords, type } IN RELEASE_PATTERNS
    IF any keyword found in text THEN RETURN type
  END FOR
  RETURN null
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
| `title` (for model detection) | any string | any string | empty -> no model match -> null | title containing model name -> detected |
| `content` (for model detection) | any string | any string | empty -> relies on title only | content containing model name but not title -> still detected |
| `title+content` (for release type) | any string | any string | both empty -> null | multiple keywords match -> first pattern wins (deprecation > launch > update > research) |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| No selectors configured | `!selectors \|\| !selectors.title` | `Error('OpenAI blog fetch failed: no selectors configured')` | Caller fixes config |
| HTTP non-ok response | `!response.ok` | `Error('OpenAI blog fetch failed: HTTP {status} {statusText}')` | Caller retries with backoff (FR-005) |
| Network error (ECONNREFUSED, timeout, etc.) | fetchFn rejects | Error propagated as-is | Caller retries with backoff (FR-005) |
| Invalid base URL | `new URL(baseUrl)` throws | `baseOrigin` set to empty string; relative URLs become path-only | Graceful degradation |
| Article missing title | `title.trim()` is empty | Article skipped silently | No action needed |
| Article missing href | `linkEl.attr('href')` is undefined | Article skipped silently | No action needed |
| No model name detected | No regex pattern matches | `model_name` set to `null` | Valid state — not all blog posts are about models |
| No release type detected | No keyword matches | `release_type` set to `null` | Valid state — not all posts fit a release category |

## State Diagram

N/A — stateless feature. `OpenAIBlogAdapter` holds no mutable state; each `fetch()` call is independent.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T01 | happy path | VS-1, FR-004 | 3 articles: "Introducing GPT-5" (launch), "GPT-4o update" (update), "Sora research paper" (research) in valid HTML with title, url, content, author, date | Returns `RawItem[3]` with correct title, url, content, metadata.author, metadata.date, metadata.model_name ("GPT-5", "GPT-4o", "Sora"), metadata.release_type ("launch", "update", "research") | Wrong selector extraction or missing metadata enrichment |
| T02 | happy path | VS-1, §Interface Contract | Custom CSS selectors in config (different class names, e.g. `.post-title`, `.post-body`) | Returns items parsed using custom selectors with metadata enrichment | Hardcoded selectors instead of config-driven |
| T03 | happy path | VS-1, §Interface Contract | Minimal selectors (only title provided, no content/author/date); article title "General company news" | Returns items with content="", author=null, date=null, model_name=null, release_type=null | Missing default handling for optional selectors or metadata |
| T04 | happy path | §Interface Contract | Adapter instantiated | `name === "openai-blog"`, `type === "model_vendor"` | Wrong adapter identity constants |
| T05 | error | §Interface Contract Raises | `config.config = null` | Throws "OpenAI blog fetch failed: no selectors configured" | Missing null guard on config |
| T06 | error | §Interface Contract Raises | selectors object without `title` key | Throws "OpenAI blog fetch failed: no selectors configured" | Missing title selector validation |
| T07 | error | §Interface Contract Raises | HTTP 503 response | Throws error containing "503" | Missing HTTP status check |
| T08 | error | §Error Handling | fetchFn rejects with ECONNREFUSED | Error propagated with "ECONNREFUSED" | Swallowed network errors |
| T09 | boundary | §Boundary Decisions (html) | Empty HTML string, valid config | Returns `[]` | Crash on empty input |
| T10 | boundary | §Boundary Decisions (title) | HTML with one valid article and one with empty title | Returns only the valid article (length 1) | Missing empty-title skip |
| T11 | boundary | §Boundary Decisions (href) | HTML with article title but no anchor/href | Returns `[]` | Missing href skip |
| T12 | boundary | §Boundary Decisions (href, baseUrl) | Relative URL `/blog/gpt-5` with base `https://openai.com/blog` | URL resolved to `https://openai.com/blog/gpt-5` | Broken relative URL resolution |
| T13 | boundary | §Boundary Decisions (config.config.url) | config.config.url is undefined | fetchFn called with DEFAULT_URL `https://openai.com/blog` | Missing default URL fallback |
| T14 | happy path | §Interface Contract | Custom headers `{ 'X-Custom': 'val' }` in config | fetchFn called with merged headers including User-Agent and X-Custom | Headers not merged |
| T15 | error | §Interface Contract Raises | `config.config = undefined` | Throws "OpenAI blog fetch failed: no selectors configured" | Missing undefined guard |
| T16 | happy path | §Interface Contract | Explicit `link` selector in config | URL extracted from link selector element | Link selector ignored |
| T17 | boundary | §Boundary Decisions (baseUrl) | Invalid base URL string `"not-a-valid-url"` | Relative href returned as-is (baseOrigin = "") | Crash on invalid URL |
| T18 | boundary | §Boundary Decisions (author, date) | Selectors for author/date present but match nothing in HTML | Returns item with `author: null`, `date: null`, `model_name: null`, `release_type: null` | Empty string instead of null for unmatched optional fields |
| T19 | happy path | VS-1, §Interface Contract (detectModelName) | Article with title "Introducing o3" and content about reasoning | metadata.model_name === "o3" | Model name detection regex broken |
| T20 | happy path | VS-1, §Interface Contract (detectModelName) | Article with title "Company update" and content mentioning "GPT-4o mini improvements" | metadata.model_name === "GPT-4o" (matched in content) | Detection only checking title, not content |
| T21 | boundary | §Boundary Decisions (model detection) | Article with title "Our approach to AI safety" — no model name in title or content | metadata.model_name === null | False positive model detection |
| T22 | happy path | VS-1, §Interface Contract (detectReleaseType) | Article with title "Deprecating GPT-3.5 Turbo" | metadata.release_type === "deprecation" | Release type detection missing deprecation keywords |
| T23 | boundary | §Boundary Decisions (release type) | Article with title "Team news" and generic content — no release keywords | metadata.release_type === null | False positive release type detection |
| T24 | boundary | §Boundary Decisions (release type priority) | Article with title "Deprecating old models and launching new ones" — both deprecation and launch keywords | metadata.release_type === "deprecation" (first pattern wins) | Wrong priority ordering of release type patterns |

**Negative test ratio**: 12 negative tests (T05, T06, T07, T08, T09, T10, T11, T15, T17, T18, T21, T23) out of 24 total = 50% (>= 40% threshold)

## Tasks

### Task 1: Write failing tests
**Files**: `src/adapters/openai-blog-adapter.test.ts`
**Steps**:
1. Create test file with imports from vitest, OpenAIBlogAdapter, SourceConfig type
2. Write helper functions: `makeConfig()`, `makeArticle()`, `makeHtml()`, `makeFetchFn()` — same pattern as qbitai-adapter tests but with openai-blog defaults (url: `https://openai.com/blog`, name: `openai-blog`, type: `model_vendor`)
3. Write test cases for each row in Test Inventory (T01-T24):
   - T01: 3 articles with model names and release types -> `RawItem[3]` with enriched metadata
   - T02: custom selectors -> items parsed with custom classes
   - T03: minimal selectors, generic content -> defaults for optional fields, null model_name/release_type
   - T04: adapter identity (`name === "openai-blog"`, `type === "model_vendor"`)
   - T05: config.config null -> throws "OpenAI blog fetch failed: no selectors configured"
   - T06: selectors without title -> throws
   - T07: HTTP 503 -> throws with "503"
   - T08: network error -> propagated
   - T09: empty HTML -> `[]`
   - T10: empty title article skipped
   - T11: missing href article skipped
   - T12: relative URL resolved to `https://openai.com/blog/gpt-5`
   - T13: missing URL uses default `https://openai.com/blog`
   - T14: custom headers merged
   - T15: config.config undefined -> throws
   - T16: explicit link selector
   - T17: invalid base URL graceful
   - T18: unmatched optional selectors -> null for all metadata fields
   - T19: "o3" detected in title
   - T20: "GPT-4o" detected in content only
   - T21: no model name in text -> null
   - T22: "deprecation" release type detected
   - T23: no release keywords -> null
   - T24: deprecation + launch keywords -> deprecation wins
4. Run: `npx vitest run src/adapters/openai-blog-adapter.test.ts`
5. **Expected**: All tests FAIL (OpenAIBlogAdapter does not exist yet)

### Task 2: Implement minimal code
**Files**: `src/adapters/openai-blog-adapter.ts`
**Steps**:
1. Create `OpenAIBlogAdapter` class implementing `SourceAdapter` with `name = "openai-blog"` and `type = "model_vendor"`
2. Implement constructor accepting optional `fetchFn` parameter (same as QbitaiAdapter)
3. Import `CSSSelectors` from `qbitai-adapter.ts` (shared type)
4. Implement `fetch(config)` method per Algorithm pseudocode:
   - Validate selectors exist with title
   - Resolve URL with DEFAULT_URL = `https://openai.com/blog`
   - Merge headers and call fetchFn
   - Check response.ok
   - Call parseWithSelectors
5. Implement private `parseWithSelectors(html, selectors, baseUrl)` per Algorithm pseudocode:
   - cheerio.load, select containers, iterate
   - Extract title, link, content, author, date using selectors
   - Skip empty title / missing href
   - Resolve relative URLs
   - Call detectModelName and detectReleaseType for metadata enrichment
6. Implement private `detectModelName(title, content)` per Algorithm pseudocode:
   - Regex-based pattern matching against known OpenAI model names
7. Implement private `detectReleaseType(title, content)` per Algorithm pseudocode:
   - Keyword-based pattern matching for launch/update/research/deprecation
8. Run: `npx vitest run src/adapters/openai-blog-adapter.test.ts`
9. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/adapters/openai-blog-adapter.test.ts`
2. Check thresholds: line >= 90%, branch >= 80%
3. If below: add tests targeting uncovered lines/branches, return to Task 1
4. Record coverage output as evidence

### Task 4: Refactor
1. Review for code duplication with QbitaiAdapter (shared `parseWithSelectors` base logic)
2. Ensure error message prefix is "OpenAI blog" (not "Qbitai")
3. Ensure `detectModelName` and `detectReleaseType` are clean, well-ordered regex/keyword lists
4. Run: `npx vitest run src/adapters/openai-blog-adapter.test.ts` — all tests PASS

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate 'src/adapters/openai-blog-adapter.ts'`
2. Check threshold: mutation score >= 80%
3. If below: add stronger assertions to tests (exact values, boundary checks)
4. Record mutation output as evidence

### Task 6: Create example
1. Create `examples/27-openai-blog-adapter.ts` demonstrating adapter usage with mock fetch
2. Update `examples/README.md` with entry for example 27
3. Run example to verify: `npx tsx examples/27-openai-blog-adapter.ts`

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1 -> fetch postconditions including model_name and release_type)
- [x] All verification_steps traced to Test Inventory rows (VS-1 -> T01, T02, T03, T19, T20)
- [x] Algorithm pseudocode covers all non-trivial methods (fetch, parseWithSelectors, detectModelName, detectReleaseType)
- [x] Boundary table covers all algorithm parameters (config.config, selectors.title, url, html, href, baseUrl, title, model detection, release type detection)
- [x] Error handling table covers all Raises entries (no selectors, HTTP error, network error, invalid URL, missing title, missing href, no model detected, no release type detected)
- [x] Test Inventory negative ratio >= 40% (50%)
- [x] Every skipped section has explicit "N/A — [reason]" (Component Data-Flow, Internal Sequence, State Diagram)
