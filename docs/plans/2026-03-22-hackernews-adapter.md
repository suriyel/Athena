# Feature Detailed Design: HackerNewsAdapter (Feature #20)

**Date**: 2026-03-22
**Feature**: #20 — HackerNewsAdapter
**Priority**: medium
**Dependencies**: Feature #8 (Data Normalization)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.3
**SRS Reference**: FR-003, IFR-004, NFR-002

## Context

HackerNewsAdapter scrapes the Hacker News front page to extract top stories and returns them as `RawItem[]`. This feeds into the daily collection pipeline (FR-005) so that HN stories are available through the `get_news` MCP tool (FR-003). The adapter follows the same pattern as `GitHubTrendingAdapter`: cheerio-based HTML parsing with an injectable fetch function for testability.

## Design Alignment

From § 4.3 of the system design:

```mermaid
classDiagram
    class SourceAdapter {
        <<interface>>
        +name: string
        +type: SourceType
        +fetch(config: SourceConfig): Promise~RawItem[]~
    }

    class HackerNewsAdapter {
        +name: "hackernews"
        +type: "news"
        +fetch(config): Promise~RawItem[]~
        -parseHNPage(html: string): RawItem[]
    }

    SourceAdapter <|.. HackerNewsAdapter
```

- **Key classes**: `HackerNewsAdapter` implementing `SourceAdapter` interface with public `fetch()` and private `parseHNPage()`
- **Interaction flow**: Pipeline calls `adapter.fetch(config)` -> adapter fetches HTML from HN -> `parseHNPage` extracts stories via cheerio -> returns `RawItem[]`
- **Third-party deps**: `cheerio` (HTML parsing), `undici` fetch (HTTP, injectable)
- **Deviations**: None

## SRS Requirement

**FR-003 (News Query)**: When the Agent requests latest news via the `get_news` MCP tool, the system shall return structured news entries filtered by date, optionally filtered by source.

Relevant acceptance criteria:
- Given `get_news(source="hackernews")`, then system returns only HackerNews entries

**IFR-004**: Tech News Sites (HackerNews, TechCrunch, The Verge, Ars Technica) — Outbound HTTPS (HTML scraping), HTML -> parsed JSON

**NFR-002**: Data source extensibility via configuration — Adding a new data source requires only configuration file changes, no code changes.

**Verification Steps (from feature-list.json)**:
- VS-1: Given a valid HackerNews HTML page, when `HackerNewsAdapter.fetch(config)` is called, then it returns `RawItem[]` where each item has title, url, and content extracted from the page
- VS-2: Given the HN page is unreachable, when `fetch()` is called, then it throws an error handled by the pipeline retry policy

## Component Data-Flow Diagram

N/A — single-class feature with one public method (`fetch`) delegating to one private method (`parseHNPage`). See Interface Contract below.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `fetch` | `fetch(config: SourceConfig): Promise<RawItem[]>` | Given a valid `SourceConfig` with optional `config.url` override | Returns `RawItem[]` where each item has non-empty `title`, non-empty `url` starting with `https://news.ycombinator.com/item?id=`, `content` (string, may be empty), and `metadata` containing `score` (number) and `commentCount` (number) | `Error` if HTTP response is not ok (status != 2xx); network `Error` propagated if HN is unreachable |
| `parseHNPage` | `private parseHNPage(html: string): RawItem[]` | Given a string of HTML content | Returns `RawItem[]` with items extracted from HN `.athing` rows; skips rows with missing title or link; returns empty array for empty/malformed HTML | (private, no throws — returns empty array for unparseable input) |

**Design rationale**:
- Injectable `fetchFn` via constructor matches `GitHubTrendingAdapter` pattern for testability (no network in unit tests)
- `metadata.score` and `metadata.commentCount` are HN-specific fields useful for downstream ranking
- `content` is set to the site domain extracted from the story URL (HN front page shows the domain), matching HN's display pattern; empty string if not available
- Default URL is `https://news.ycombinator.com/` (HN front page)

## Internal Sequence Diagram

N/A — single-class implementation with one public method delegating to one private parser. Error paths documented in Algorithm error handling table below.

## Algorithm / Core Logic

### fetch(config)

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: fetch called] --> B[Extract URL from config or use default]
    B --> C[Call fetchFn with URL + User-Agent header]
    C --> D{Response ok?}
    D -->|No| E[Throw Error with HTTP status]
    D -->|Yes| F[Get response text]
    F --> G[Call parseHNPage with HTML]
    G --> H[Return RawItem array]
```

#### Pseudocode

```
FUNCTION fetch(config: SourceConfig) -> Promise<RawItem[]>
  // Step 1: Determine URL
  url = config.config?.url OR DEFAULT_URL ("https://news.ycombinator.com/")

  // Step 2: Fetch HTML
  response = await fetchFn(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; Athena/1.0)" } })

  // Step 3: Check response
  IF NOT response.ok THEN
    THROW Error("HackerNews fetch failed: HTTP {status} {statusText}")

  // Step 4: Parse and return
  html = await response.text()
  RETURN parseHNPage(html)
END
```

### parseHNPage(html)

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: parseHNPage] --> B[Load HTML into cheerio]
    B --> C[Select all tr.athing rows]
    C --> D{Any rows found?}
    D -->|No| E[Return empty array]
    D -->|Yes| F[For each .athing row]
    F --> G[Extract title from .titleline > a]
    G --> H{Title link exists?}
    H -->|No| I[Skip this row]
    H -->|Yes| J[Extract href from title link]
    J --> K[Extract sitestr from .sitestr span]
    K --> L[Get next sibling tr for subtext]
    L --> M[Extract score from .score span]
    M --> N[Extract comment count from last subline link]
    N --> O[Build story URL: if href starts with item?id= prepend HN base, else use as-is]
    O --> P[Push RawItem to results]
    P --> Q{More rows?}
    Q -->|Yes| F
    Q -->|No| R[Return results array]
```

#### Pseudocode

```
FUNCTION parseHNPage(html: string) -> RawItem[]
  $ = cheerio.load(html)
  rows = $("tr.athing")
  results = []

  FOR EACH row IN rows:
    // Step 1: Extract title and link
    titleLink = row.find(".titleline > a")
    title = titleLink.text().trim()
    href = titleLink.attr("href")
    IF NOT title OR NOT href THEN CONTINUE

    // Step 2: Build full URL
    IF href starts with "item?id=" THEN
      url = "https://news.ycombinator.com/" + href
    ELSE IF href starts with "http" THEN
      url = href
    ELSE
      CONTINUE  // skip malformed URLs

    // Step 3: Extract site domain as content
    siteStr = row.find(".sitestr").text().trim() OR ""

    // Step 4: Get subtext row (next sibling tr)
    subtextRow = row.next("tr")
    subline = subtextRow.find(".subline")

    // Step 5: Extract score
    scoreText = subline.find(".score").text().trim()
    score = parseInt(scoreText) OR 0

    // Step 6: Extract comment count from last link in subline
    commentLinks = subline.find("a")
    lastLink = commentLinks.last().text().trim()
    IF lastLink contains "comment" THEN
      commentCount = parseInt(lastLink) OR 0
    ELSE
      commentCount = 0

    results.push({
      title: title,
      url: url,
      content: siteStr,
      metadata: { score, commentCount }
    })

  RETURN results
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `html` | empty string `""` | unbounded | Returns `[]` | Single-row HTML returns 0 or 1 items |
| `config.config.url` | N/A | N/A | `null`/`undefined` -> uses default URL | Uses default `https://news.ycombinator.com/` |
| `title` | 1 char | unbounded | Missing -> row skipped | Whitespace-only -> row skipped (`.trim()` produces empty) |
| `href` | 1 char | unbounded | Missing -> row skipped | Relative `item?id=` links get HN base prepended |
| `score` | 0 | unbounded | Missing `.score` span -> 0 | `"0 points"` -> 0 |
| `commentCount` | 0 | unbounded | Missing or "discuss" text -> 0 | `"0 comments"` -> 0 |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| HTTP non-2xx response | `response.ok === false` | Throw `Error("HackerNews fetch failed: HTTP {status} {statusText}")` | Pipeline retry policy (exponential backoff, 3 retries per FR-005) |
| Network unreachable | `fetchFn` rejects with network error | Error propagated to caller | Pipeline retry policy |
| Malformed HTML (no `.athing` rows) | cheerio selector returns empty set | Return empty `RawItem[]` | Pipeline logs warning, continues to next source |
| Row missing title/href | `.titleline > a` not found or empty | Skip row, continue to next | Partial results returned |
| Score/comment text non-numeric | `parseInt` returns `NaN` | Fallback to `0` via `\|\| 0` | N/A — graceful default |

## State Diagram

N/A — stateless feature. The adapter performs a single fetch-parse-return cycle with no persistent state.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A | happy path | VS-1, FR-003 | Mock fetch returns valid HN HTML with 3 stories (title, href, score, comments) | Returns 3 `RawItem[]` with correct `title`, `url`, `content`, `metadata.score`, `metadata.commentCount` | Wrong selector or missing field extraction |
| B | happy path | VS-1 | HTML with story linking to external URL (`https://example.com/article`) | `url` field is `https://example.com/article` (not HN item URL) | URL construction bug for external links |
| C | happy path | VS-1 | HTML with `item?id=12345` (HN self-post / discussion) | `url` is `https://news.ycombinator.com/item?id=12345` | Missing HN base URL prepend for internal links |
| D | happy path | VS-1 | Custom URL in config `{ url: "https://news.ycombinator.com/news?p=2" }` | `fetchFn` called with custom URL | Config URL override not applied |
| E | error | VS-2, §Error Handling | `fetchFn` rejects with `Error("getaddrinfo ENOTFOUND")` | Error propagated to caller | Swallowed network error |
| F | error | VS-2, §Error Handling | Mock fetch returns `{ ok: false, status: 503, statusText: "Service Unavailable" }` | Throws `Error` containing "503" | Missing HTTP status check |
| G | error | §Error Handling | Mock fetch returns `{ ok: false, status: 429, statusText: "Too Many Requests" }` | Throws `Error` containing "429" and "Too Many Requests" | Error message missing statusText |
| H | boundary | §Boundary table: html empty | Mock fetch returns `{ ok: true, text: "" }` | Returns `[]` | Crash on empty HTML input |
| I | boundary | §Boundary table: no .athing rows | Mock fetch returns valid HTML with no `.athing` elements | Returns `[]` | Crash on missing expected DOM structure |
| J | boundary | §Boundary table: title missing | HTML with `.athing` row but no `.titleline > a` element | Row skipped, returns `[]` | Crash on missing title link |
| K | boundary | §Boundary table: score missing | HTML with story row but no `.score` span in subtext | `metadata.score` is `0` | Crash or NaN on missing score |
| L | boundary | §Boundary table: commentCount missing | HTML where last subline link says "discuss" (0 comments) | `metadata.commentCount` is `0` | Wrong comment count for "discuss" text |
| M | boundary | §Boundary table: config.url null | Config with `config: {}` (no url field) | `fetchFn` called with default `https://news.ycombinator.com/` | Default URL not applied |
| N | happy path | VS-1 | Adapter instance properties | `adapter.name === "hackernews"` and `adapter.type === "news"` | Wrong adapter identity |

**Negative test ratio**: 7 negative (E, F, G, H, I, J, K, L) out of 14 total = **57%** (>= 40% threshold met; counting error + boundary categories)

## Tasks

### Task 1: Write failing tests
**Files**: `src/adapters/hackernews-adapter.test.ts`
**Steps**:
1. Create test file with imports from `vitest`, `HackerNewsAdapter`, and `SourceConfig` type
2. Create `makeConfig` helper (mirrors github-trending-adapter test pattern)
3. Create `makeHNHtml` helper that generates realistic HN HTML with configurable story rows (`.athing` + subtext sibling pattern)
4. Write test code for each row in Test Inventory (A through N):
   - Test A: 3-story HTML -> 3 RawItems with all fields
   - Test B: External URL story -> url is external href
   - Test C: `item?id=` story -> url prepended with HN base
   - Test D: Custom URL config -> fetchFn called with custom URL
   - Test E: Network error propagation
   - Test F: HTTP 503 -> throws with "503"
   - Test G: HTTP 429 -> throws with "429" and "Too Many Requests"
   - Test H: Empty HTML -> `[]`
   - Test I: HTML without `.athing` -> `[]`
   - Test J: Row with missing title link -> skipped
   - Test K: Row without `.score` span -> score is 0
   - Test L: "discuss" link (0 comments) -> commentCount is 0
   - Test M: Config with no url -> default URL used
   - Test N: `name` is `"hackernews"`, `type` is `"news"`
5. Run: `npx vitest run src/adapters/hackernews-adapter.test.ts`
6. **Expected**: All tests FAIL (module not found)

### Task 2: Implement minimal code
**Files**: `src/adapters/hackernews-adapter.ts`
**Steps**:
1. Create `HackerNewsAdapter` class implementing `SourceAdapter` with:
   - `readonly name = 'hackernews'`
   - `readonly type: SourceType = 'news'`
   - Constructor accepting optional `FetchFn` (same type as GitHubTrendingAdapter)
   - `fetch(config)` method per Algorithm pseudocode §5 (URL extraction, fetchFn call, error check, delegate to parseHNPage)
   - `private parseHNPage(html)` method per Algorithm pseudocode §5 (cheerio load, iterate `.athing` rows, extract title/href/sitestr/score/commentCount, build RawItem[])
2. Export class from module
3. Run: `npx vitest run src/adapters/hackernews-adapter.test.ts`
4. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage src/adapters/hackernews-adapter.test.ts`
2. Check: line coverage >= 90%, branch coverage >= 80%
3. If below: add tests for uncovered branches, return to Task 1
4. Record coverage output as evidence

### Task 4: Refactor
1. Review for duplicated code with `GitHubTrendingAdapter` (e.g., shared `FetchFn` type, HTTP error handling pattern)
2. Extract shared `FetchFn` type to `types.ts` if not already shared
3. Run: `npx vitest run src/adapters/hackernews-adapter.test.ts`
4. **Expected**: All tests PASS

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate 'src/adapters/hackernews-adapter.ts'`
2. Check: mutation score >= 80%
3. If below: strengthen assertions (especially on exact field values, selector specificity)
4. Record mutation output as evidence

### Task 6: Create example
1. Create `examples/04-hackernews-adapter.ts` demonstrating adapter usage with real fetch
2. Update `examples/README.md` with entry for HackerNews adapter example
3. Run example to verify: `npx tsx examples/04-hackernews-adapter.ts`

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions (VS-1 -> `fetch` postconditions; VS-2 -> `fetch` Raises)
- [x] All verification_steps traced to Test Inventory rows (VS-1 -> A,B,C,D,N; VS-2 -> E,F,G)
- [x] Algorithm pseudocode covers all non-trivial methods (`fetch`, `parseHNPage`)
- [x] Boundary table covers all algorithm parameters (html, config.url, title, href, score, commentCount)
- [x] Error handling table covers all Raises entries (HTTP non-2xx, network unreachable, malformed HTML, missing row fields, non-numeric text)
- [x] Test Inventory negative ratio >= 40% (57%)
- [x] Every skipped section has explicit "N/A — [reason]" (Component Data-Flow, Internal Sequence, State Diagram)
