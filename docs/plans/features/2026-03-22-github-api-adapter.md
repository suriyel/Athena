# Feature Detailed Design: GitHubApiAdapter (Feature #14)

**Date**: 2026-03-22
**Feature**: #14 — GitHubApiAdapter
**Priority**: high
**Dependencies**: #8 SourceAdapter interface + Registry
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.3
**SRS Reference**: FR-002

## Context

GitHubApiAdapter uses the GitHub REST API v3 to fetch repository details (description, stars, forks, open_issues, topics) for a list of repo full_names provided via config. It complements GitHubTrendingAdapter by providing richer metadata. Supports optional GITHUB_TOKEN for higher rate limits.

## Design Alignment

From §4.3.2 Class Diagram:
```mermaid
classDiagram
    class GitHubApiAdapter {
        +name: "github-api"
        +type: "github"
        +fetch(config): Promise~RawItem[]~
        -fetchRepoDetails(owner: string, repo: string): Promise~RepoDetail~
    }
    SourceAdapter <|.. GitHubApiAdapter
```

- **Key classes**: GitHubApiAdapter implementing SourceAdapter interface
- **Interaction flow**: PipelineService → SourceAdapterRegistry → GitHubApiAdapter.fetch(config) → GitHub API → RawItem[]
- **Third-party deps**: undici (HTTP fetch, already in project)
- **Deviations**: none

## SRS Requirement

### FR-002: GitHub Trending Projects Query

**Priority**: Must
**EARS**: When the Agent requests trending projects via the `get_trending` MCP tool, the system shall return repositories ranked by weekly star growth rate.

GitHubApiAdapter contributes to FR-002 by fetching detailed repo metadata (stars, forks, open_issues, topics) that enriches the trending data. The adapter's `fetch()` receives a config containing a list of repository full_names (e.g., from GitHubTrendingAdapter output stored in contents table), queries GitHub API for each, and returns RawItem[] with full metadata.

## Component Data-Flow Diagram

N/A — single-class feature, see Interface Contract below.

GitHubApiAdapter is a single class with one public method (`fetch`) and one private method (`fetchRepoDetails`). No internal component collaboration.

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `fetch` | `fetch(config: SourceConfig): Promise<RawItem[]>` | config.config contains `{ repos: string[] }` listing repo full_names (owner/repo) | Returns RawItem[] where each item has title=full_name, url=github repo URL, content=description, metadata={stars, forks, open_issues, topics} | Throws Error if HTTP request fails (non-2xx) |
| `fetchRepoDetails` | `private fetchRepoDetails(owner: string, repo: string): Promise<RepoDetail>` | owner and repo are valid GitHub identifiers | Returns RepoDetail with full_name, description, stargazers_count, forks_count, open_issues_count, topics | Throws Error on HTTP failure |

**Verification step traceability:**
- VS-1 (valid token → RawItem[] with detailed metadata) → `fetch` postcondition
- VS-2 (no token → unauthenticated API with warning) → `fetch` handles missing token

**Design rationale:**
- Repos list comes from config rather than being hardcoded, allowing PipelineService to pass trending repos discovered by GitHubTrendingAdapter
- Optional token: adapter works without GITHUB_TOKEN but with lower rate limits (60/hr vs 5000/hr)

## Internal Sequence Diagram

N/A — single-class implementation, error paths documented in Algorithm §5 error handling table.

## Algorithm / Core Logic

### fetch

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: config] --> B[Extract repos list and token from config]
    B --> C{repos empty?}
    C -->|Yes| D[Return empty array]
    C -->|No| E[For each owner/repo]
    E --> F[fetchRepoDetails with optional auth header]
    F --> G{Success?}
    G -->|Yes| H[Map to RawItem with metadata]
    G -->|No| I[Log warning, skip repo]
    H --> J{More repos?}
    I --> J
    J -->|Yes| E
    J -->|No| K[Return RawItem array]
```

#### Pseudocode

```
FUNCTION fetch(config: SourceConfig) -> RawItem[]
  cfg = config.config as { repos?: string[], token?: string }
  repos = cfg.repos ?? []
  token = cfg.token ?? process.env.GITHUB_TOKEN ?? ''

  IF token is empty THEN
    log.warn("No GITHUB_TOKEN — using unauthenticated API (lower rate limit)")
  END IF

  results: RawItem[] = []

  FOR EACH fullName IN repos
    [owner, repo] = fullName.split('/')
    IF !owner OR !repo THEN
      log.warn("Invalid repo format, skipping", { fullName })
      CONTINUE
    END IF
    TRY
      detail = AWAIT fetchRepoDetails(owner, repo, token)
      results.push({
        title: detail.full_name,
        url: `https://github.com/${detail.full_name}`,
        content: detail.description ?? '',
        metadata: {
          stars: detail.stargazers_count,
          forks: detail.forks_count,
          open_issues: detail.open_issues_count,
          topics: detail.topics ?? [],
          category: 'github',
          date: new Date().toISOString(),
          language: detail.language ?? null,
          summary: detail.description ?? '',
        }
      })
    CATCH error
      log.warn("Failed to fetch repo details, skipping", { fullName, error })
    END TRY
  END FOR

  RETURN results
END

FUNCTION fetchRepoDetails(owner: string, repo: string, token: string) -> RepoDetail
  headers = { 'User-Agent': 'Athena/1.0', 'Accept': 'application/vnd.github.v3+json' }
  IF token THEN
    headers['Authorization'] = `Bearer ${token}`
  END IF

  response = AWAIT fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers })
  IF !response.ok THEN
    THROW Error(`GitHub API error: HTTP ${response.status}`)
  END IF
  RETURN AWAIT response.json()
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| repos | [] (empty array) | unbounded | Empty: returns [] | 1 repo: single API call |
| token | '' (empty string) | valid PAT | Empty: unauthenticated, warn logged | Valid: Authorization header set |
| fullName format | 'a/b' (shortest valid) | any valid path | Missing '/': skip with warning | Exactly one '/': valid |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| HTTP 401/403 (bad/expired token) | response.status | Throw Error with status | PipelineService retry policy handles |
| HTTP 404 (repo not found) | response.status | Log warning, skip repo | Continue to next repo |
| HTTP 429 (rate limited) | response.status | Throw Error with status | PipelineService retry policy handles |
| Network error | fetch throws | Throw Error | PipelineService retry policy handles |
| Invalid repo format (no '/') | split check | Log warning, skip | Continue to next repo |

## State Diagram

N/A — stateless feature.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A1 | happy path | VS-1, FR-002 | config with repos=['owner/repo'], mock API returns {full_name, description, stargazers_count: 1500, forks_count: 200, open_issues_count: 50, topics: ['ai']} | RawItem with title='owner/repo', url='https://github.com/owner/repo', metadata.stars=1500, metadata.forks=200, metadata.open_issues=50, metadata.topics=['ai'] | Missing field mapping |
| A2 | happy path | VS-1 | config with repos=['a/b', 'c/d'], mock API returns details for both | Returns 2 RawItem[], each with correct metadata | Only first repo processed |
| A3 | happy path | VS-1 | config with token set, mock API verifies Authorization header | fetch called with 'Bearer <token>' header | Token not passed to API |
| B1 | error | VS-2 | config with no token and no GITHUB_TOKEN env var | Warns about unauthenticated API, still makes requests without Authorization header | Missing token crashes |
| B2 | error | §5d HTTP 404 | Mock API returns 404 for one repo, 200 for another | First repo skipped with warning, second returned | 404 crashes entire fetch |
| B3 | error | §5d Network error | Mock API throws TypeError('fetch failed') | Error propagated to caller (PipelineService handles retry) | Network error swallowed silently |
| C1 | boundary | §5c repos empty | config with repos=[] | Returns empty array [] | Empty array crashes |
| C2 | boundary | §5c invalid format | config with repos=['invalidformat', 'a/b'] | 'invalidformat' skipped with warning, 'a/b' processed | Invalid format crashes |
| C3 | boundary | §5c null description | Mock API returns repo with description=null | RawItem.content='' (empty string fallback) | null description causes TypeError |
| C4 | boundary | §5c no topics | Mock API returns repo with no topics field | metadata.topics=[] | Missing topics crashes |

**Negative test ratio**: 7 error/boundary out of 10 total = 70% (>= 40% threshold met)

## Tasks

### Task 1: Write failing tests
**Files**: `src/adapters/github-api-adapter.test.ts`
**Steps**:
1. Create test file with imports, mock fetch function
2. Write tests for each row in Test Inventory (A1-A3, B1-B3, C1-C4)
3. Run: `npx vitest run src/adapters/github-api-adapter.test.ts`
4. **Expected**: All tests FAIL (module not yet implemented)

### Task 2: Implement minimal code
**Files**: `src/adapters/github-api-adapter.ts`
**Steps**:
1. Create GitHubApiAdapter class implementing SourceAdapter
2. Implement fetch() and fetchRepoDetails() per Algorithm §5
3. Run: `npx vitest run src/adapters/github-api-adapter.test.ts`
4. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage`
2. Check: line >= 90%, branch >= 80%
3. If below: add tests for uncovered paths

### Task 4: Refactor
1. Check for duplication with GitHubTrendingAdapter
2. Run full test suite: `npx vitest run`

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate='src/adapters/github-api-adapter.ts'`
2. Check: mutation score >= 80%
3. If below: add assertions that kill surviving mutants

### Task 6: Create example
1. Create `examples/14-github-api-adapter.ts`
2. Update `examples/README.md`
3. Run example to verify

## Verification Checklist
- [x] All verification_steps traced to Interface Contract postconditions
  - VS-1 → fetch postcondition (RawItem[] with detailed metadata)
  - VS-2 → fetch handles missing token
- [x] All verification_steps traced to Test Inventory rows
  - VS-1 → A1, A2, A3
  - VS-2 → B1
- [x] Algorithm pseudocode covers all non-trivial methods (fetch, fetchRepoDetails)
- [x] Boundary table covers all algorithm parameters (repos, token, fullName format)
- [x] Error handling table covers all Raises entries (401/403, 404, 429, network, invalid format)
- [x] Test Inventory negative ratio >= 40% (70%)
- [x] Every skipped section has explicit "N/A — [reason]"
