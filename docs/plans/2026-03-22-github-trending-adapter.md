# Feature Detailed Design: GitHubTrendingAdapter (Feature #13)

**Date**: 2026-03-22
**Feature**: #13 — GitHubTrendingAdapter
**Priority**: high
**Dependencies**: Feature #8 (SourceAdapter interface + Registry — passing)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.3
**SRS Reference**: FR-002 (indirectly — adapter collects data for trending query)

## Context

Scrapes github.com/trending HTML page using cheerio to extract trending repositories. Returns RawItem[] with repo name, owner, description, stars, URL, and topics. This adapter is one of several SourceAdapter implementations that feed the data collection pipeline.

## Design Alignment

From §4.3 (Source Adapters):

- **Key classes**: `GitHubTrendingAdapter` implements `SourceAdapter` interface with name="github-trending", type="github"
- **Private method**: `parseTrendingPage(html: string): RawItem[]` — cheerio-based HTML parser
- **Third-party deps**: cheerio (^1.0.0 — installed), undici (^7.9.0 — installed) for HTTP fetch
- **Config format**: `{ url, selectors, headers, rateLimit }` in JSONB from source_configs
- **Deviations**: None

## SRS Requirement

Feature #13 collects raw data from GitHub Trending. The data feeds into FR-002 (get_trending MCP tool) via the pipeline. Direct verification steps:
- VS-1: Given valid GitHub Trending HTML, fetch returns RawItem[] with title (owner/repo), url, content (description), metadata (stars)
- VS-2: Given unreachable page, fetch throws error for pipeline retry

## Component Data-Flow Diagram

N/A — single-class feature. fetch() calls undici to GET HTML, passes to parseTrendingPage which uses cheerio to extract repo data.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `fetch` | `fetch(config: SourceConfig): Promise<RawItem[]>` | config.config has `url` field (defaults to github.com/trending) | Returns RawItem[] where each item has title (owner/repo format), url (https://github.com/owner/repo), content (description), metadata {stars, language, todayStars} | Network errors propagate to caller |
| `parseTrendingPage` | `parseTrendingPage(html: string): RawItem[]` (private) | html is valid string | Extracts repo articles from HTML, returns RawItem[] with parsed fields | Returns empty array if no repos found |

**Design rationale**:
- parseTrendingPage is private but tested indirectly through fetch with mock HTML
- Config URL is optional — defaults to `https://github.com/trending`
- Stars are extracted as numbers from text like "1,234"

## Internal Sequence Diagram

N/A — single-class, linear flow: fetch HTML → parse with cheerio → return RawItem[].

## Algorithm / Core Logic

### parseTrendingPage

#### Flow Diagram

```mermaid
flowchart TD
    A["parseTrendingPage(html)"] --> B["Load HTML with cheerio"]
    B --> C["Select all article.Box-row elements"]
    C --> D{Any articles found?}
    D -->|No| E["Return []"]
    D -->|Yes| F["For each article"]
    F --> G["Extract h2 a href → owner/repo"]
    G --> H["Extract p.col-9 → description"]
    H --> I["Extract stargazers span → stars count"]
    I --> J["Extract span[itemprop=programmingLanguage] → language"]
    J --> K["Build RawItem with title, url, content, metadata"]
    K --> L{More articles?}
    L -->|Yes| F
    L -->|No| M["Return RawItem[]"]
```

#### Pseudocode

```
FUNCTION parseTrendingPage(html: string) -> RawItem[]
  $ = cheerio.load(html)
  articles = $('article.Box-row')
  results = []

  FOR EACH article IN articles
    // Extract repo path from h2 > a href
    repoPath = article.find('h2 a').attr('href')?.trim()
    IF repoPath is empty THEN SKIP

    // Parse owner/repo from path like "/owner/repo"
    fullName = repoPath.replace(/^\//, '')  // "owner/repo"

    // Extract description
    description = article.find('p.col-9')?.text()?.trim() ?? ''

    // Extract stars count (e.g., "1,234")
    starsText = article.find('a[href$="/stargazers"]')?.text()?.trim() ?? '0'
    stars = parseInt(starsText.replace(/,/g, ''), 10) || 0

    // Extract language
    language = article.find('[itemprop="programmingLanguage"]')?.text()?.trim() ?? null

    // Extract today's stars (e.g., "123 stars today")
    todayText = article.find('span.d-inline-block.float-sm-right')?.text()?.trim() ?? ''
    todayStars = parseInt(todayText.replace(/,/g, ''), 10) || 0

    results.push({
      title: fullName,
      url: `https://github.com/${fullName}`,
      content: description,
      metadata: { stars, language, todayStars }
    })
  END

  RETURN results
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| `html` | empty string | No limit | Empty → returns [] | Minimal HTML with 1 article → returns 1 item |
| `config.config.url` | N/A | N/A | Missing → use default URL | N/A |
| Stars text | "0" | "999,999" | Missing → 0 | Comma-separated numbers parsed correctly |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Network error (page unreachable) | undici fetch throws | Error propagates to caller | Pipeline retry policy handles |
| HTTP non-200 response | Response status check | Throw Error with status code | Pipeline retry policy |
| Malformed HTML (no articles) | cheerio finds 0 articles | Return empty array | Normal — no data this run |
| Missing repo path in article | href is null/empty | Skip that article | Continue processing others |

## State Diagram

N/A — stateless feature.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A | happy path | VS-1 | Valid trending HTML with 3 repos | Returns 3 RawItems with correct title (owner/repo), url, content, metadata.stars | Not parsing HTML at all |
| B | happy path | VS-1 | HTML with repo having 1,234 stars | metadata.stars === 1234 (comma stripped) | Not parsing comma-separated numbers |
| C | happy path | VS-1 | HTML with repo description and language | content has description, metadata.language populated | Missing field extraction |
| D | boundary | §Algorithm boundary | Empty HTML string | Returns empty array [] | Crash on empty input |
| E | boundary | §Algorithm boundary | HTML with no article elements | Returns empty array [] | Crash on missing elements |
| F | boundary | §Algorithm boundary | Article missing href | Skips that article, returns others | Index error on null href |
| G | error | VS-2, §Error handling | Network error (fetch throws) | Error propagates to caller | Swallowed exception |
| H | error | §Error handling | HTTP 503 response | Throws error with status info | Silent failure on non-200 |
| I | happy path | VS-1 | Config with custom URL | Uses custom URL from config | Ignoring config URL |
| J | boundary | §Algorithm boundary | Config with no URL in config field | Uses default github.com/trending URL | Crash on missing config |

Negative tests (D, E, F, G, H, J) = 6 out of 10 = 60% ≥ 40% ✓

## Tasks

### Task 1: Write failing tests
**Files**: `src/adapters/github-trending-adapter.test.ts`

### Task 2: Implement minimal code
**Files**: `src/adapters/github-trending-adapter.ts`, `src/adapters/index.ts`

### Task 3-6: Coverage, Refactor, Mutation, Example

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions
- [x] All verification_steps traced to Test Inventory rows
- [x] Algorithm pseudocode covers parseTrendingPage
- [x] Boundary table covers all parameters
- [x] Error handling table covers all Raises entries
- [x] Test Inventory negative ratio >= 40% (60%)
- [x] Every skipped section has explicit "N/A — [reason]"
