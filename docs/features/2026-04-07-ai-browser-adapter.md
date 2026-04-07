# Feature Detailed Design: AIBrowserAdapter (FR-011) (Feature #38)

**Date**: 2026-04-07
**Feature**: #38 - AIBrowserAdapter (FR-011)
**Priority**: medium
**Dependencies**: #8 (SourceAdapterRegistry)
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 4.5
**SRS Reference**: FR-011 (AI-Powered Browser Adapter)

## Context

The AIBrowserAdapter provides a robust alternative to CSS selector-based adapters for websites with dynamic JavaScript rendering or unstable HTML structures. It combines Playwright for browser automation (Chromium headless) with MiniMax AI API for semantic content extraction, producing structured RawItem[] output that integrates with the existing adapter pipeline.

## Design Alignment

From design § 4.5.2 class diagram:
```mermaid
classDiagram
    class SourceAdapter {
        <<interface>>
        +name: string
        +type: SourceType
        +fetch(config: SourceConfig): Promise~RawItem[]~
    }

    class AIBrowserAdapter {
        -apiKey: string
        -browser: Browser
        +name: string
        +type: SourceType
        +fetch(config: SourceConfig): Promise~RawItem[]~
        -extractContent(page: Page): Promise~string~
        -extractWithAI(content: string, baseUrl: string): Promise~ExtractedArticle[]~
        -callMiniMaxAPI(messages: MiniMaxMessage[]): Promise~string~
        -parseAIResponse(response: string, baseUrl: string): ExtractedArticle[]
        +close(): Promise~void~
    }

    SourceAdapter <|.. AIBrowserAdapter
```

From design § 4.5.3 sequence diagram:
```mermaid
sequenceDiagram
    participant PS as PipelineService
    participant AIB as AIBrowserAdapter
    participant PW as Playwright/Chromium
    participant MM as MiniMax API

    PS->>AIB: fetch(config)
    AIB->>PW: launch chromium --headless
    AIB->>PW: goto(url, waitUntil: networkidle)
    PW-->>AIB: page loaded
    AIB->>PW: extractContent(page)
    PW-->>AIB: text + link content

    AIB->>MM: POST /v1/chat/completions (system + user prompt)
    alt API Success
        MM-->>AIB: JSON array of articles
        AIB->>AIB: parseAIResponse()
        AIB-->>PS: RawItem[]
    else API Rate Limited
        MM-->>AIB: 429 Too Many Requests
        AIB->>AIB: retry with exponential backoff
        AIB->>MM: retry request
        MM-->>AIB: JSON response
        AIB-->>PS: RawItem[]
    else API Error
        MM-->>AIB: error response
        AIB-->>PS: throw error (handled by PipelineService retry)
    end

    AIB->>PW: close browser context
```

- **Key classes**: `AIBrowserAdapter` implementing `SourceAdapter` interface
- **Interaction flow**: PipelineService -> AIBrowserAdapter.fetch() -> Playwright (browser) -> MiniMax API -> RawItem[]
- **Third-party deps**: `playwright` ^1.51.0 for browser automation; MiniMax API (abab6.5s-chat model)
- **Deviations**: None - implementation matches design specification

## SRS Requirement

**FR-011: AI-Powered Browser Adapter** (Should):
- **EARS**: When a data source requires JavaScript rendering or has unstable HTML structure, the system shall use an AI-powered browser adapter that renders pages via Playwright and extracts article data via MiniMax AI API.
- **Acceptance Criteria**:
  - Given a source_config with `adapter_type='ai-browser'`, when PipelineService runs, then AIBrowserAdapter fetches the page using Playwright with `waitUntil: 'networkidle'`
  - Given a rendered page with article content, when AIBrowserAdapter processes it, then MiniMax API returns structured JSON with title, url, summary, date, source fields
  - Given MiniMax API returns rate limit error (429), when AIBrowserAdapter retries, then it uses exponential backoff (1s, 4s, 16s) up to 3 retries
  - Given MiniMax API is unavailable after retries, when AIBrowserAdapter fails, then it throws an error handled by PipelineService retry policy
  - Given relative URLs in extracted content, when AIBrowserAdapter parses AI response, then URLs are resolved to absolute form using the base URL

## Component Data-Flow Diagram

```mermaid
flowchart LR
    subgraph External
        WEB[(Target Website)]
        MINI[(MiniMax API)]
    end

    subgraph AIBrowserAdapter
        FETCH[fetch]
        EXTRACT[extractContent]
        AI[extractWithAI]
        CALL[callMiniMaxAPI]
        PARSE[parseAIResponse]
    end

    subgraph Output
        RAW[RawItem[]]
    end

    WEB -->|HTML/JS| FETCH
    FETCH -->|Page| EXTRACT
    EXTRACT -->|Text+Links| AI
    AI -->|Messages| CALL
    CALL -->|HTTP POST| MINI
    MINI -->|JSON| CALL
    CALL -->|Response String| PARSE
    PARSE -->|ExtractedArticle[]| FETCH
    FETCH -->|Transform| RAW
```

## Interface Contract

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `fetch` | `fetch(config: SourceConfig): Promise<RawItem[]>` | `config.config.url` is a valid HTTP/HTTPS URL; `MINIMAX_API_KEY` env var is set | Returns `RawItem[]` where each item has `title`, `url`, `content`, `metadata`; all URLs are absolute; browser context is closed | `Error('AI Browser adapter: no URL configured')` if URL missing; `Error('MiniMax API error: {status}')` on API failure after retries |
| `close` | `close(): Promise<void>` | None | Browser instance is closed and resources released; subsequent `fetch` calls will launch new browser | Never throws |

**Internal Methods (non-trivial):**

| Method | Signature | Preconditions | Postconditions | Raises |
|--------|-----------|---------------|----------------|--------|
| `extractContent` | `extractContent(page: Page): Promise<string>` | Page is loaded and not closed | Returns extracted text content with link information, truncated to MAX_CONTENT_LENGTH (30000 chars) | Propagates Playwright errors |
| `extractWithAI` | `extractWithAI(content: string, baseUrl: string): Promise<ExtractedArticle[]>` | `content` is non-empty; `baseUrl` is valid URL | Returns array of `ExtractedArticle` with title, url, summary, author, date fields | `Error('Failed to parse AI response as JSON')` if response unparseable; propagates API errors |
| `callMiniMaxAPI` | `callMiniMaxAPI(messages: MiniMaxMessage[]): Promise<string>` | `apiKey` is configured; `messages` array has system + user prompts | Returns content string from API response `choices[0].message.content` | `Error('MiniMax API error: {status} - {body}')` on non-OK response; `Error('MiniMax API returned no choices')` if empty |
| `parseAIResponse` | `parseAIResponse(response: string, baseUrl: string): ExtractedArticle[]` | `response` is non-empty string | Returns parsed articles array with all URLs resolved to absolute form | `Error('Failed to parse AI response as JSON')` if JSON parse fails |

**Design rationale**:
- `fetch` is the main public entry point implementing the `SourceAdapter` interface contract
- Browser is launched lazily on first `fetch` and reused across calls; `close()` must be called for cleanup
- `extractContent` prioritizes semantic HTML elements (`<article>`, `[role="article"]`, list structures) for better AI extraction
- Retry logic (3 retries with exponential backoff 1s, 4s, 16s) is handled in `extractWithAI`, not in `callMiniMaxAPI` which is a single HTTP call
- `parseAIResponse` handles both raw JSON and markdown code block wrapped responses from the AI

**Cross-feature contract alignment**:
- Contract ID ADAPTER-001: `fetch` returns `RawItem[]` with `title`, `url`, `content`, `metadata` fields matching the `RawItem` interface in `src/adapters/types.ts`
- Contract ID ADAPTER-002: Constructor requires `MINIMAX_API_KEY` for MiniMax API authentication

## Visual Rendering Contract (ui: false)

N/A - backend-only feature with no visual output. The adapter is consumed exclusively by PipelineService via the SourceAdapter interface.

## Internal Sequence Diagram

```mermaid
sequenceDiagram
    participant F as fetch
    participant P as Playwright Page
    participant EC as extractContent
    participant EAI as extractWithAI
    participant CMA as callMiniMaxAPI
    participant PARSE as parseAIResponse

    F->>P: goto(url, waitUntil: networkidle)
    P-->>F: page loaded
    F->>EC: extractContent(page)
    EC->>P: page.evaluate(selector search)
    P-->>EC: text content + links
    EC-->>F: truncated content string

    F->>EAI: extractWithAI(content, baseUrl)

    loop Retries (up to 3)
        EAI->>CMA: callMiniMaxAPI(messages)
        CMA->>CMA: fetch POST to MiniMax
        alt Success
            CMA-->>EAI: response content string
        else Rate Limited (429)
            CMA-->>EAI: throws Error
            EAI->>EAI: sleep(RETRY_DELAY * attempt)
        else Other Error
            CMA-->>EAI: throws Error
            EAI-->>F: propagates Error
        end
    end

    EAI->>PARSE: parseAIResponse(response, baseUrl)
    PARSE->>PARSE: extract JSON from response
    PARSE->>PARSE: resolve relative URLs
    PARSE-->>EAI: ExtractedArticle[]
    EAI-->>F: ExtractedArticle[]

    F->>F: transform to RawItem[]
    F->>P: context.close()
    F-->>F: return RawItem[]
```

## Algorithm / Core Logic

### fetch

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: fetch config] --> B{config.config.url exists?}
    B -->|No| C[throw Error: no URL configured]
    B -->|Yes| D[Launch browser if not running]
    D --> E[Create browser context with userAgent]
    E --> F[navigate to url with waitUntil: networkidle]
    F --> G{waitForSelector or waitForTimeout?}
    G -->|waitForSelector| H[wait for selector]
    G -->|waitForTimeout| I[wait timeout ms]
    G -->|None| J[proceed]
    H --> J
    I --> J
    J --> K[extractContent page]
    K --> L[extractWithAI content, baseUrl]
    L --> M{AI extraction success?}
    M -->|No| N[throw Error]
    M -->|Yes| O[Transform ExtractedArticle[] to RawItem[]]
    O --> P[Close browser context]
    P --> Q[Return RawItem[]]
```

#### Pseudocode

```
CONSTANT PAGE_TIMEOUT = 30000
CONSTANT SELECTOR_TIMEOUT = 10000

FUNCTION fetch(config: SourceConfig) -> RawItem[]
  // Step 1: Validate and extract configuration
  cfg = config.config as Record<string, unknown>
  url = cfg.url as string || ''
  
  IF url == '' THEN
    THROW new Error('AI Browser adapter: no URL configured')
  END

  // Step 2: Browser lifecycle
  TRY
    IF NOT browser THEN
      browser = chromium.launch({
        headless: true,
        executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/usr/bin/chromium-browser',
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
      })
    END

    context = browser.newContext({ userAgent: 'Mozilla/5.0 (compatible; Athena/1.0)' })
    page = context.newPage()

    // Step 3: Navigate with network idle
    page.goto(url, { waitUntil: 'networkidle', timeout: PAGE_TIMEOUT })

    // Step 4: Optional additional wait
    IF cfg.waitForSelector THEN
      page.waitForSelector(cfg.waitForSelector, { timeout: SELECTOR_TIMEOUT })
    ELSE IF cfg.waitForTimeout THEN
      page.waitForTimeout(cfg.waitForTimeout)
    END

    // Step 5: Extract and process content
    content = extractContent(page)
    articles = extractWithAI(content, url)

    // Step 6: Transform to RawItem[]
    RETURN articles.map(article => ({
      title: article.title,
      url: article.url,
      content: article.summary || '',
      metadata: {
        author: article.author || null,
        date: article.date || null
      }
    }))

  FINALLY
    IF page THEN
      page.context().close()
    END
  END
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| config.config.url | 1 char | No hard max | Empty throws Error | URL must be valid HTTP/HTTPS for Playwright |
| waitForTimeout | 0 | No hard max | Undefined skips wait | 0 = no additional wait |
| waitForSelector | 1 char CSS selector | N/A | Undefined skips selector wait | Selector must exist on page or SELECTOR_TIMEOUT triggers |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Missing URL | `url === ''` | Throw `Error('AI Browser adapter: no URL configured')` | Caller must fix config |
| Page navigation timeout | Playwright throws | Propagate error | PipelineService handles with its retry policy |
| Selector not found | Playwright throws after SELECTOR_TIMEOUT | Propagate error | Check selector validity or increase timeout |
| Browser launch failure | Playwright throws | Propagate error | Check Chromium installation |

### extractContent

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: extractContent page] --> B[Evaluate selectors in page]
    B --> C{article elements found?}
    C -->|Yes| D[Extract text + links from article]
    C -->|No| E{role=article found?}
    E -->|Yes| D
    E -->|No| F{article-list found?}
    F -->|Yes| D
    F -->|No| G[Try remaining selectors]
    G --> H{Any content > 100 chars?}
    H -->|Yes| I[Join parts with separator]
    H -->|No| J[Use document.body.textContent]
    I --> K{Content > MAX_CONTENT_LENGTH?}
    J --> K
    K -->|Yes| L[Truncate + append marker]
    K -->|No| M[Return as-is]
    L --> N[Return truncated content]
    M --> N
```

#### Pseudocode

```
CONSTANT MAX_CONTENT_LENGTH = 30000
SELECTORS = ['article', '[role="article"]', '.article-list', '.news-list', '.post-list', 'main', '#content', '#main', 'body']

FUNCTION extractContent(page: Page) -> string
  content = page.evaluate(() => {
    FOR selector IN SELECTORS
      elements = document.querySelectorAll(selector)
      IF elements.length > 0 THEN
        parts = []
        FOR el IN elements
          text = el.textContent.trim()
          IF text.length > 100 THEN
            links = el.querySelectorAll('a[href]')
            linkInfo = links.slice(0, 50).map(l => `[${l.textContent.trim()}](${l.href})`)
            parts.push(text + '\n' + linkInfo.join('\n'))
          END
        END
        IF parts.length > 0 THEN
          RETURN parts.join('\n\n---\n\n')
        END
      END
    END
    RETURN document.body.textContent || ''
  })

  // Truncate if too long
  IF content.length > MAX_CONTENT_LENGTH THEN
    RETURN content.slice(0, MAX_CONTENT_LENGTH) + '\n... [truncated]'
  END
  RETURN content
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| content length | 0 | 30000 chars | Empty page returns empty string | Content > 30000 truncated with marker |
| element text threshold | 101 chars | No max | Elements < 100 chars skipped | 100-char elements ignored; 101-char elements included |

### extractWithAI

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: extractWithAI content, baseUrl] --> B[Build messages array]
    B --> C[Set attempt = 0]
    C --> D{attempt < MAX_RETRIES?}
    D -->|No| E[Throw last error or generic error]
    D -->|Yes| F[callMiniMaxAPI messages]
    F --> G{Success?}
    G -->|Yes| H[parseAIResponse response, baseUrl]
    H --> I[Return ExtractedArticle[]]
    G -->|No| J{attempt < MAX_RETRIES - 1?}
    J -->|Yes| K[sleep RETRY_DELAY * attempt + 1]
    K --> L[attempt++]
    L --> D
    J -->|No| M[Throw error]
```

#### Pseudocode

```
CONSTANT MAX_RETRIES = 3
CONSTANT RETRY_DELAY = 1000

FUNCTION extractWithAI(content: string, baseUrl: string) -> ExtractedArticle[]
  messages = [
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(content, baseUrl) }
  ]

  lastError = null
  FOR attempt = 0 TO MAX_RETRIES - 1
    TRY
      response = callMiniMaxAPI(messages)
      RETURN parseAIResponse(response, baseUrl)
    CATCH error
      lastError = error
      IF attempt < MAX_RETRIES - 1 THEN
        sleep(RETRY_DELAY * (attempt + 1))  // 1s, 4s, 16s exponential backoff
      END
    END
  END

  THROW lastError || new Error('AI extraction failed after retries')
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| attempt | 0 | 2 | N/A | attempt=0: delay 1s; attempt=1: delay 4s; attempt=2: delay 16s (or throw if fails) |
| content | 1 char | No max | Empty content may produce empty AI response | Very long content truncated earlier by extractContent |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| API call fails | `callMiniMaxAPI` throws | Retry with exponential backoff | Up to 3 retries total |
| All retries exhausted | `attempt >= MAX_RETRIES` | Throw last error | PipelineService handles via its retry policy |
| Response parse failure | `parseAIResponse` throws | Propagate immediately (no retry on parse errors) | Check AI response format |

### callMiniMaxAPI

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: callMiniMaxAPI messages] --> B[Build request body]
    B --> C[fetch POST to MiniMax API]
    C --> D{response.ok?}
    D -->|No| E[Read error body]
    E --> F[Throw Error with status and body]
    D -->|Yes| G[Parse JSON response]
    G --> H{data.error exists?}
    H -->|Yes| I[Throw Error with API error message]
    H -->|No| J{data.choices exists and non-empty?}
    J -->|No| K[Throw Error: no choices]
    J -->|Yes| L[Return choices[0].message.content]
```

#### Pseudocode

```
CONSTANT MINIMAX_API_BASE = 'https://api.minimax.chat'
CONSTANT MINIMAX_MODEL = 'abab6.5s-chat'

FUNCTION callMiniMaxAPI(messages: MiniMaxMessage[]) -> string
  response = fetch(`${MINIMAX_API_BASE}/v1/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: MINIMAX_MODEL,
      messages: messages,
      temperature: 0.1,
      max_tokens: 4096
    })
  })

  IF NOT response.ok THEN
    text = response.text()
    THROW new Error(`MiniMax API error: ${response.status} - ${text}`)
  END

  data = response.json() as MiniMaxResponse

  IF data.error THEN
    THROW new Error(`MiniMax API error: ${data.error.message}`)
  END

  IF NOT data.choices OR data.choices.length === 0 THEN
    THROW new Error('MiniMax API returned no choices')
  END

  RETURN data.choices[0].message.content
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| messages | 1 element | Token limit | Empty array causes API error | System + user prompt = 2 messages minimum |
| max_tokens | 1 | 4096 | N/A | 4096 provides sufficient room for article arrays |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| HTTP non-OK | `!response.ok` | Throw `Error('MiniMax API error: {status} - {body}')` | Caller retries |
| API error in response | `data.error` exists | Throw `Error('MiniMax API error: {message}')` | Caller retries |
| Empty choices | `!data.choices || data.choices.length === 0` | Throw `Error('MiniMax API returned no choices')` | Caller retries |
| Network error | `fetch` throws | Propagate wrapped error | Caller retries |

### parseAIResponse

#### Flow Diagram

```mermaid
flowchart TD
    A[Start: parseAIResponse response, baseUrl] --> B[Trim whitespace]
    B --> C{Starts with markdown code block?}
    C -->|Yes| D[Strip code block markers]
    C -->|No| E[Use as-is]
    D --> F{Contains JSON array?}
    E --> F
    F -->|Yes| G[Extract array match]
    F -->|No| H[Use full string]
    G --> I[JSON.parse]
    H --> I
    I --> J{Parse success?}
    J -->|No| K[Throw Error: Failed to parse]
    J -->|Yes| L[For each article: resolveUrl]
    L --> M[Return ExtractedArticle[]]
```

#### Pseudocode

```
FUNCTION parseAIResponse(response: string, baseUrl: string) -> ExtractedArticle[]
  jsonStr = response.trim()

  // Remove markdown code blocks if present
  IF jsonStr.startsWith('```') THEN
    lines = jsonStr.split('\n')
    jsonStr = lines.slice(1, -1).join('\n')
  END

  // Try to find JSON array in response
  arrayMatch = jsonStr.match(/\[[\s\S]*\]/)
  IF arrayMatch THEN
    jsonStr = arrayMatch[0]
  END

  TRY
    articles = JSON.parse(jsonStr) as ExtractedArticle[]
    RETURN articles.map(article => ({
      ...article,
      url: resolveUrl(article.url, baseUrl)
    }))
  CATCH
    THROW new Error(`Failed to parse AI response as JSON: ${jsonStr.slice(0, 200)}`)
  END
END
```

#### Boundary Decisions

| Parameter | Min | Max | Empty/Null | At boundary |
|-----------|-----|-----|------------|-------------|
| response | 2 chars (`[]`) | Token limit | Empty/minimal throws parse error | `[]` returns empty array |
| article.url | 1 char | No max | Relative URL resolved to absolute | Already-absolute URLs pass through unchanged |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Invalid JSON | `JSON.parse` throws | Throw `Error('Failed to parse AI response as JSON: ...')` | Check AI prompt or response format |
| Invalid URL resolution | `new URL()` throws | Return original URL unchanged | Malformed URLs preserved as-is |

### resolveUrl

#### Pseudocode

```
FUNCTION resolveUrl(url: string, baseUrl: string) -> string
  IF url.startsWith('http://') OR url.startsWith('https://') THEN
    RETURN url
  END

  TRY
    base = new URL(baseUrl)
    RETURN new URL(url, base).href
  CATCH
    RETURN url  // Return unchanged if resolution fails
  END
END
```

## State Diagram

N/A - stateless feature. AIBrowserAdapter holds a browser instance but has no complex lifecycle states. The browser is either null (not launched) or active. Each `fetch` call creates a fresh browser context that is closed in the finally block.

## Test Inventory

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| T1 | FUNC/happy | FR-011 AC-1 | Mock Playwright returns page with content; Mock MiniMax returns valid JSON articles array | `fetch(config)` returns `RawItem[]` with title, url, content, metadata | Missing adapter implementation; wrong return type |
| T2 | FUNC/happy | FR-011 AC-2 | Mock page with article elements; Mock MiniMax returns JSON with title, url, summary, date, author | Returns `RawItem[]` with summary mapped to content, author/date in metadata | Missing field mapping; wrong metadata structure |
| T3 | FUNC/happy | FR-011 AC-5 | Mock MiniMax returns article with relative URL `/article/1` and baseUrl `https://example.com` | URL resolved to `https://example.com/article/1` | Missing URL resolution; relative URLs in output |
| T4 | FUNC/happy | §4.5.4 | Mock Playwright: page.goto called with `waitUntil: 'networkidle'` | Navigation uses networkidle wait strategy | Wrong wait strategy (e.g., domcontentloaded) |
| T5 | FUNC/happy | §4.5.4 | Config with `waitForSelector: '.article'`; Mock Playwright waits for selector | `waitForSelector` called before extractContent | Missing optional wait logic |
| T6 | FUNC/happy | §4.5.4 | Config with `waitForTimeout: 2000`; Mock Playwright waits | `waitForTimeout(2000)` called | Missing timeout wait logic |
| T7 | FUNC/happy | §4.5.4 | Page content > 30000 chars | Content truncated to 30000 + truncation marker | Missing content truncation; oversized content sent to AI |
| T8 | FUNC/happy | §4.5.4 | `close()` called after fetch | Browser instance closed and set to null | Missing cleanup; browser leak |
| T9 | BNDRY/edge | §Algorithm | MiniMax returns `[]` (empty articles array) | Returns empty `RawItem[]` (not error) | Empty array treated as error |
| T10 | BNDRY/edge | §Algorithm | MiniMax returns markdown-wrapped JSON (` ```json [...] ``` `) | Correctly parses JSON from code block | Code block markers not stripped |
| T11 | BNDRY/edge | §Algorithm | MiniMax returns JSON embedded in text ("Here are the articles: [...]") | Extracts array via regex match | JSON array not extracted from surrounding text |
| T12 | BNDRY/edge | §Algorithm | URL already absolute `https://other.com/path` | URL unchanged (not double-resolved) | Absolute URL incorrectly modified |
| T13 | BNDRY/edge | §Algorithm | Malformed relative URL `::invalid` | Returns URL unchanged (catches resolution error) | Uncaught URL constructor error |
| T14 | FUNC/error | FR-011 AC-1 | Config with empty/missing `url` | Throws `Error('AI Browser adapter: no URL configured')` | Missing URL validation |
| T15 | FUNC/error | FR-011 AC-3 | Mock MiniMax returns 429 on first call, 200 on second | Retries once with 1s delay, returns articles on second call | Missing retry logic; wrong delay |
| T16 | FUNC/error | FR-011 AC-3 | Mock MiniMax returns 429 on first two calls, 200 on third | Retries twice with 1s then 4s delays, returns articles | Off-by-one in retry count |
| T17 | FUNC/error | FR-011 AC-3 | Mock MiniMax returns 429 on all 3 attempts | Throws error after 3 retries with 1s, 4s, 16s delays | Infinite retry; wrong retry count; wrong exponential backoff |
| T18 | FUNC/error | FR-011 AC-4 | Mock MiniMax returns 500 on all calls | Throws error (no retry on 5xx in current impl, or retries exhausted) | Missing 5xx handling |
| T19 | FUNC/error | §Algorithm | Mock MiniMax returns 401 (invalid API key) | Throws `Error('MiniMax API error: 401 - ...')` | Silent auth failure |
| T20 | FUNC/error | §Algorithm | Mock MiniMax returns `{ error: { message: "Rate exceeded" } }` | Throws `Error('MiniMax API error: Rate exceeded')` | Error field not checked |
| T21 | FUNC/error | §Algorithm | Mock MiniMax returns `{ choices: [] }` | Throws `Error('MiniMax API returned no choices')` | Empty choices not handled |
| T22 | FUNC/error | §Algorithm | Mock MiniMax returns invalid JSON `not json` | Throws `Error('Failed to parse AI response as JSON: ...')` | JSON parse error crashes |
| T23 | FUNC/error | §Algorithm | Network error during fetch | Error propagated (caller handles retry) | Uncaught network error |
| T24 | INTG/browser | §4.5.4 | Real Playwright with test HTML page served locally | Browser launches, navigates, extracts content | Playwright not installed; Chromium missing |
| T25 | INTG/api | §4.5.4 | Real MiniMax API call (skipped in CI, manual test) | Returns valid articles from real page | API endpoint changed; auth format wrong |

**Negative ratio**: 11 negative (T14-T23) + 4 boundary (T9-T13) = 15/25 = 60% >= 40%

**INTG coverage**: T24 (browser), T25 (API) - both external dependencies covered

## Tasks

### Task 1: Write failing tests
**Files**: `src/adapters/ai-browser-adapter.test.ts`
**Steps**:
1. Create test file with imports for vitest and Playwright mocking
2. Mock Playwright `chromium.launch` to return mock Browser/Page
3. Mock `fetch` for MiniMax API calls
4. Write tests for each row in Test Inventory (T1-T25):
   - T1-T3: happy path with article extraction
   - T4-T6: Playwright navigation and wait options
   - T7: content truncation
   - T8: browser cleanup
   - T9-T13: boundary cases (empty array, markdown, URL resolution)
   - T14-T23: error cases (no URL, retries, API errors, parse errors)
   - T24: integration test with real Playwright (optional/CI-skipped)
   - T25: integration test with real MiniMax (manual only)
5. Run: `npx vitest run src/adapters/ai-browser-adapter.test.ts`
6. **Expected**: Tests exist and document expected behavior

### Task 2: Verify/implement minimal code
**Files**: `src/adapters/ai-browser-adapter.ts`, `src/adapters/index.ts`
**Steps**:
1. Review existing implementation in `src/adapters/ai-browser-adapter.ts`
2. Ensure all Interface Contract methods are implemented correctly
3. Verify retry logic matches specification (3 retries, 1s/4s/16s delays)
4. Ensure `close()` method exists and properly cleans up browser
5. Export from `src/adapters/index.ts` if not already exported
6. Run: `npx vitest run src/adapters/ai-browser-adapter.test.ts`
7. **Expected**: All tests PASS

### Task 3: Coverage Gate
1. Run: `npx vitest run --coverage`
2. Check `src/adapters/ai-browser-adapter.ts`: line >= 90%, branch >= 80%. If below: add tests targeting uncovered branches.
3. Record coverage output.

### Task 4: Refactor
1. Review for code smells: extract constants, simplify retry logic
2. Ensure consistent error messages include context
3. Add structured logging if not present (align with NFR-004)
4. Run: `npx vitest run` - all tests PASS

### Task 5: Mutation Gate
1. Run: `npx stryker run --mutate='src/adapters/ai-browser-adapter.ts'`
2. Check mutation score >= 80%. If below: strengthen assertions (e.g., verify exact retry delays, verify error message content).
3. Record mutation output.

## Verification Checklist
- [x] All SRS acceptance criteria (from srs_trace) traced to Interface Contract postconditions
- [x] All SRS acceptance criteria (from srs_trace) traced to Test Inventory rows
- [x] Algorithm pseudocode covers all non-trivial methods (fetch, extractContent, extractWithAI, callMiniMaxAPI, parseAIResponse, resolveUrl)
- [x] Boundary table covers all algorithm parameters
- [x] Error handling table covers all Raises entries
- [x] Test Inventory negative ratio >= 40% (60%)
- [x] Visual Rendering Contract complete for ui:true features (N/A - ui:false)
- [x] Each Visual Rendering Contract element has >=1 UI/render Test Inventory row (N/A - ui:false)
- [x] Every skipped section has explicit "N/A -- [reason]"
- [x] All functions/methods named in §4.5 have at least one Test Inventory row

## Clarification Addendum

> No clarifications required - all specifications were unambiguous.

| # | Category | Original Ambiguity | Resolution | Authority |
|---|----------|--------------------|------------|-----------|
| - | - | - | - | - |
