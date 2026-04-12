# Athena — Design Document

**Date**: 2026-03-22
**Status**: Approved
**SRS Reference**: docs/plans/2026-03-22-athena-srs.md

## 1. Design Drivers

| Driver | Source | Impact on Design |
|--------|--------|-----------------|
| Single user (OpenClaw Agent) | SRS §3 | No auth, no multi-tenancy, single-process sufficient |
| No UI | CON-001 | No frontend; MCP tools are the sole interface |
| MCP HTTP SSE transport | CON-003 | Express + MCP SDK Streamable HTTP transport |
| TypeScript | CON-005 | Node.js runtime, type-safe ORM, Zod validation |
| PostgreSQL + pgvector | CON-006 | Drizzle ORM for schema, pgvector for vector ops |
| Config-only data source extension | NFR-002 | Adapter pattern with registry + config table |
| Module independence | NFR-003 | 3-layer architecture with clean module boundaries |
| Structured JSON logging | NFR-004 | pino logger throughout |
| Health check endpoint | NFR-005 | Express `/health` route checking DB + embedding service |
| Docker + direct-run | CON-007 | Multi-stage Dockerfile + docker-compose.yml |
| Daily batch, not real-time | CON-002 | node-cron scheduler, no message queue needed |
| Model context window limit | FR-013 | ResponseSizeLimiter with AI summarization on oversized responses |

## 2. Approach Selection

**Selected: Modular Monolith (Approach A)**

Single Node.js process with internal module boundaries (MCP Server layer, Business layer, Data layer). All components run in-process and communicate via direct function calls.

**Alternatives considered:**
- **Two-Process Split** — query server + pipeline worker as separate processes. Rejected: adds deployment complexity with no benefit for a single-user, daily-batch system.
- **Event-Driven with Message Queue** — Redis/RabbitMQ decoupling. Rejected: massive over-engineering for 10K-50K records and one consumer.

**Justification**: Daily crawl runs at off-peak hours (e.g., 02:00 UTC), so resource contention with query service is negligible. Module boundaries via TypeScript modules satisfy NFR-003 without process isolation.

## 3. Architecture

### 3.1 Architecture Overview

Athena is a modular monolith comprising three layers:
- **MCP Server Layer** — Express HTTP server with MCP Streamable HTTP transport, 3 registered tools, parameter validation, health check
- **Business Layer** — QueryService (search, trending, news), PipelineService (crawl orchestration, dedup, normalization), EmbeddingService (Tongyi DashScope API wrapper)
- **Data Layer** — ContentRepository (CRUD + vector search), TrendingRepository (star time-series), SourceAdapterRegistry (config-driven adapter management)

### 3.2 Logical View

```mermaid
graph TB
    subgraph "MCP Server Layer"
        EXP[Express Server]
        MCP[MCP Handler<br/>3 Tools]
        HEALTH["/health Endpoint"]
        VAL[Parameter Validator]
    end

    subgraph "Business Layer"
        QS[QueryService<br/>search / trending / news]
        PS[PipelineService<br/>crawl orchestration]
        ES[EmbeddingService<br/>Tongyi DashScope]
        CRON[CronScheduler<br/>node-cron]
        RSL[ResponseSizeLimiter<br/>token estimation + summarization]
        SUMM[SummarizationService<br/>MiniMax API]
    end

    subgraph "Data Layer"
        CR[ContentRepository<br/>CRUD + vector search]
        TR[TrendingRepository<br/>star time-series]
        SAR[SourceAdapterRegistry]
        SA1[GitHubAdapter]
        SA2[NewsAdapters]
        SA3[ModelBlogAdapters]
    end

    subgraph "External"
        DB[(PostgreSQL<br/>+ pgvector)]
        GH[GitHub API/Trending]
        NEWS[News Sites]
        BLOGS[Model Vendor Blogs]
        DS[Tongyi DashScope API]
    end

    EXP --> MCP
    EXP --> HEALTH
    MCP --> VAL
    VAL --> QS
    MCP --> RSL
    RSL --> SUMM
    QS --> CR
    QS --> ES
    CRON --> PS
    PS --> SAR
    PS --> CR
    PS --> ES
    SAR --> SA1
    SAR --> SA2
    SAR --> SA3
    CR --> DB
    TR --> DB
    SA1 --> GH
    SA2 --> NEWS
    SA3 --> BLOGS
    ES --> DS
```

### 3.3 Component Diagram

```mermaid
graph LR
    Agent((OpenClaw Agent)) -->|MCP over HTTP SSE| EXP[Express Server :3000]
    EXP -->|POST /mcp| MCP[MCP Handler]
    EXP -->|GET /health| HEALTH[Health Check]

    MCP -->|search_context| QS[QueryService]
    MCP -->|get_trending| QS
    MCP -->|get_news| QS
    MCP -->|size limit| RSL[ResponseSizeLimiter]
    RSL -->|summarize| MM[MiniMax API]

    QS -->|semantic search| CR[ContentRepository]
    QS -->|query embedding| ES[EmbeddingService]

    CR -->|SQL + vector ops| DB[(PostgreSQL + pgvector)]
    ES -->|REST API| DS[Tongyi DashScope]

    CRON[node-cron] -->|daily trigger| PS[PipelineService]
    PS -->|fetch| SAR[SourceAdapterRegistry]
    PS -->|normalize + store| CR
    PS -->|generate embedding| ES

    SAR -->|HTTP scraping| EXT[External Sites]
```

### 3.4 Tech Stack Decisions

| Decision | Choice | Justification |
|----------|--------|---------------|
| Runtime | Node.js 20 LTS + TypeScript 5.x | CON-005; LTS ensures stability |
| MCP SDK | @modelcontextprotocol/sdk ^1.12.0 | Official SDK; Streamable HTTP transport (CON-003) |
| HTTP Server | Express ^5.1.0 | MCP SDK examples use Express; mature ecosystem |
| ORM | Drizzle ORM ^0.44.0 | Type-safe, lightweight, excellent raw SQL support for pgvector queries |
| DB Client | pg ^8.16.0 | Standard PostgreSQL driver for Node.js |
| Vector Support | pgvector ^0.2.0 | Node.js bindings for pgvector extension |
| Scheduler | node-cron ^3.0.3 | Lightweight cron for daily schedule (FR-005) |
| HTML Parser | cheerio ^1.0.0 | Fast jQuery-like HTML parsing for web scraping |
| HTTP Client | undici ^7.9.0 | Modern, fast HTTP client (Node.js native) |
| Logger | pino ^9.7.0 | JSON structured logging (NFR-004) |
| Validation | zod ^3.25.0 | MCP SDK dependency; used for tool input schemas |
| Env Config | dotenv ^16.5.0 | Environment variable management |
| Test Framework | vitest ^3.2.0 | Fast, TypeScript-native testing |
| Coverage | @vitest/coverage-v8 ^3.2.0 | V8-based coverage for vitest |
| Mutation Testing | stryker-js | Mutation score ≥ 80% quality gate |

## 4. Key Feature Designs

### 4.1 Feature: MCP Server + Query Engine (FR-001, FR-002, FR-003, FR-004, FR-010)

#### 4.1.1 Overview

The MCP Server exposes 3 tools (`search_context`, `get_trending`, `get_news`) via Streamable HTTP transport. Each tool validates parameters, delegates to QueryService, and returns structured results.

#### 4.1.2 Class Diagram

```mermaid
classDiagram
    class McpServerSetup {
        -server: McpServer
        -transport: NodeStreamableHTTPServerTransport
        +registerTools(): void
        +start(port: number): void
    }

    class QueryService {
        -contentRepo: ContentRepository
        -trendingRepo: TrendingRepository
        -embeddingService: EmbeddingService
        +searchContext(query: string, limit: number, offset: number): Promise~SearchResult~
        +getTrending(limit: number, offset: number): Promise~TrendingResult~
        +getNews(type: string, source: string, limit: number, offset: number): Promise~NewsResult~
    }

    class EmbeddingService {
        -apiKey: string
        -apiUrl: string
        -logger: Logger
        +generateEmbedding(text: string): Promise~number[]~
        +generateBatchEmbeddings(texts: string[]): Promise~number[][]~
        +isAvailable(): Promise~boolean~
    }

    class ContentRepository {
        -db: DrizzleInstance
        +semanticSearch(embedding: number[], limit: number, offset: number): Promise~ContentItem[]~
        +findBySource(source: string, limit: number, offset: number): Promise~ContentItem[]~
        +findNews(type: string, source: string, limit: number, offset: number): Promise~ContentItem[]~
        +insert(item: NormalizedItem): Promise~void~
        +findByUrl(url: string): Promise~ContentItem | null~
        +countByQuery(embedding: number[]): Promise~number~
    }

    class TrendingRepository {
        -db: DrizzleInstance
        +findTrending(limit: number, offset: number): Promise~TrendingItem[]~
        +recordStarCount(repoUrl: string, stars: number): Promise~void~
        +getGrowth(repoUrl: string, days: number): Promise~number | null~
    }

    class ParameterValidator {
        +validatePagination(limit: number, offset: number): void
        +validateQuery(query: string): void
        +validateSource(source: string, validSources: string[]): void
        +validateType(type: string, validTypes: string[]): void
    }

    McpServerSetup --> QueryService : delegates
    McpServerSetup --> ParameterValidator : validates
    QueryService --> ContentRepository : queries
    QueryService --> TrendingRepository : queries
    QueryService --> EmbeddingService : generates query embedding
```

#### 4.1.3 Sequence Diagram — search_context

```mermaid
sequenceDiagram
    participant Agent as OpenClaw Agent
    participant MCP as MCP Handler
    participant Val as ParameterValidator
    participant QS as QueryService
    participant ES as EmbeddingService
    participant CR as ContentRepository
    participant DB as PostgreSQL

    Agent->>MCP: search_context(query, limit, offset)
    MCP->>Val: validatePagination(limit, offset)
    alt Invalid params
        Val-->>MCP: throw InvalidParamError
        MCP-->>Agent: MCP Error Response
    end
    MCP->>Val: validateQuery(query)
    MCP->>QS: searchContext(query, limit, offset)
    QS->>ES: generateEmbedding(query)
    alt Embedding service unavailable
        ES-->>QS: throw EmbeddingUnavailableError
        QS-->>MCP: error: "embedding service unavailable"
        MCP-->>Agent: MCP Error Response
    end
    ES-->>QS: queryVector
    QS->>CR: semanticSearch(queryVector, limit, offset)
    CR->>DB: SELECT ... ORDER BY embedding <=> $1 LIMIT $2 OFFSET $3
    DB-->>CR: rows
    CR-->>QS: ContentItem[]
    QS->>CR: countByQuery(queryVector)
    CR-->>QS: total
    QS-->>MCP: {results, total}
    MCP-->>Agent: Tool Result
```

#### 4.1.4 Design Notes

- Parameter validation is shared across all 3 tools via `ParameterValidator`
- `search_context` generates a query embedding on every call; no query caching in v1
- `get_trending` joins `contents` with `star_history` using a window function for weekly growth
- `get_news` uses a `type` parameter to distinguish general news from model updates; valid sources are loaded from `source_configs` table at startup

### 4.2 Feature: Data Collection Pipeline (FR-005, FR-006, FR-007, FR-008, FR-009)

#### 4.2.1 Overview

The pipeline runs daily via node-cron, iterating through all enabled source adapters, fetching raw data, normalizing it, deduplicating by URL and content similarity, generating embeddings, and storing results.

#### 4.2.2 Class Diagram

```mermaid
classDiagram
    class PipelineService {
        -adapterRegistry: SourceAdapterRegistry
        -contentRepo: ContentRepository
        -embeddingService: EmbeddingService
        -retryPolicy: RetryPolicy
        -logger: Logger
        +runDaily(): Promise~PipelineRunSummary~
        -processSource(adapter: SourceAdapter, config: SourceConfig): Promise~SourceResult~
        -normalizeItem(raw: RawItem, source: string): NormalizedItem
        -checkUrlDuplicate(url: string): Promise~boolean~
        -checkSemanticDuplicate(embedding: number[]): Promise~boolean~
    }

    class SourceAdapterRegistry {
        -adapters: Map~string, SourceAdapter~
        -configRepo: SourceConfigRepository
        +register(adapter: SourceAdapter): void
        +getEnabledAdapters(): Promise~AdapterWithConfig[]~
    }

    class SourceAdapter {
        <<interface>>
        +name: string
        +type: SourceType
        +fetch(config: SourceConfig): Promise~RawItem[]~
    }

    class RetryPolicy {
        -maxRetries: number
        -baseDelay: number
        -logger: Logger
        +execute~T~(fn: () => Promise~T~): Promise~T~
    }

    class NormalizedItem {
        +title: string
        +url: string
        +source: string
        +content: string
        +date: Date
        +category: string
        +tags: string[]
        +author: string | null
        +language: string
        +summary: string
        +sourceSpecific: Record~string, unknown~
    }

    class RawItem {
        +title: string
        +url: string
        +content: string
        +metadata: Record~string, unknown~
    }

    PipelineService --> SourceAdapterRegistry : gets adapters
    PipelineService --> ContentRepository : stores data
    PipelineService --> EmbeddingService : generates embeddings
    PipelineService --> RetryPolicy : wraps fetch calls
    SourceAdapterRegistry --> SourceAdapter : manages
    PipelineService ..> NormalizedItem : produces
    SourceAdapter ..> RawItem : produces
```

#### 4.2.3 Flow Diagram — Pipeline Execution

```mermaid
flowchart TD
    A(["Start: Cron Trigger"]) --> B[Get Enabled Adapters from Registry]
    B --> C[Initialize PipelineRun record]
    C --> D[Select Next Adapter]

    D --> E[RetryPolicy.execute: adapter.fetch]
    E --> F{Fetch Success?}
    F -- NO --> G[Log Error, Mark Source Failed]
    F -- YES --> H[For Each RawItem]

    H --> I[Normalize to NormalizedItem]
    I --> J{URL Exists in DB?}
    J -- YES --> K[Log: duplicate URL, skip]
    J -- NO --> L[Generate Embedding]

    L --> M{Embedding Success?}
    M -- NO --> N[Store with status=pending]
    M -- YES --> O{Semantic Similar > Threshold?}

    O -- YES --> P[Log: semantic duplicate, discard]
    O -- NO --> Q[Store with status=completed]

    G --> R{More Adapters?}
    K --> R
    N --> R
    P --> R
    Q --> R

    R -- YES --> D
    R -- NO --> S[Update PipelineRun Summary]
    S --> T(["End: Pipeline Complete"])
```

#### 4.2.4 Design Notes

- Pipeline processes sources sequentially to avoid overwhelming external sites
- URL dedup check happens before embedding generation (saves API calls)
- Semantic dedup happens after embedding generation (requires vector comparison)
- The `embedding_pending` entries are retried in the next pipeline run by querying `embedding_status = 'pending'`
- Dedup threshold is read from config (default 0.85) at pipeline start

### 4.3 Feature: Source Adapters (NFR-002)

#### 4.3.1 Overview

Each data source has a dedicated adapter implementing the `SourceAdapter` interface. Configuration is stored in the `source_configs` table. Adding a new source requires: (1) implementing the adapter class, (2) adding a row to `source_configs`.

#### 4.3.2 Class Diagram

```mermaid
classDiagram
    class SourceAdapter {
        <<interface>>
        +name: string
        +type: SourceType
        +fetch(config: SourceConfig): Promise~RawItem[]~
    }

    class GitHubTrendingAdapter {
        +name: "github-trending"
        +type: "github"
        +fetch(config): Promise~RawItem[]~
        -parseTrendingPage(html: string): RawItem[]
    }

    class GitHubApiAdapter {
        +name: "github-api"
        +type: "github"
        +fetch(config): Promise~RawItem[]~
        -fetchRepoDetails(owner: string, repo: string): Promise~RepoDetail~
    }

    class HackerNewsAdapter {
        +name: "hackernews"
        +type: "news"
        +fetch(config): Promise~RawItem[]~
        -parseHNPage(html: string): RawItem[]
    }

    class GenericBlogAdapter {
        +name: string
        +type: SourceType
        +fetch(config): Promise~RawItem[]~
        -parseWithSelectors(html: string, selectors: CSSSelectors): RawItem[]
    }

    SourceAdapter <|.. GitHubTrendingAdapter
    SourceAdapter <|.. GitHubApiAdapter
    SourceAdapter <|.. HackerNewsAdapter
    SourceAdapter <|.. GenericBlogAdapter
```

#### 4.3.3 Design Notes

- `GenericBlogAdapter` uses CSS selectors from config to extract data, covering: TechCrunch, The Verge, Ars Technica, aiera, almosthuman, qbitai, and model vendor blogs
- Each adapter handles its own HTML structure; when a site changes, only one adapter needs updating
- Config format in `source_configs.config` (JSONB): `{ url, selectors: { title, content, date, author }, headers, rateLimit }`
- Adapters use undici for HTTP requests and cheerio for HTML parsing

### 4.4 Feature: Embedding Service (FR-009)

#### 4.4.1 Overview

Wraps the Alibaba Tongyi DashScope embedding API. Provides single and batch embedding generation with error handling.

#### 4.4.2 Sequence Diagram

```mermaid
sequenceDiagram
    participant PS as PipelineService
    participant ES as EmbeddingService
    participant DS as Tongyi DashScope API

    PS->>ES: generateEmbedding(title + summary + content)
    ES->>DS: POST /api/v1/services/embeddings/text-embedding-v3
    alt API Success
        DS-->>ES: { embeddings: [vector] }
        ES-->>PS: number[]
    else API Rate Limited
        DS-->>ES: 429 Too Many Requests
        ES->>ES: wait + retry (up to 2 times)
        ES->>DS: retry request
        DS-->>ES: { embeddings: [vector] }
        ES-->>PS: number[]
    else API Unavailable
        DS-->>ES: 5xx / timeout
        ES-->>PS: throw EmbeddingUnavailableError
    end
```

#### 4.4.3 Design Notes

- Uses `text-embedding-v3` model from DashScope (1024 dimensions by default)
- Batch embedding sends up to 25 texts per API call (DashScope limit)
- Input text is truncated to 8192 tokens (model max) by combining `title + " " + summary + " " + content`
- API key is stored in `DASHSCOPE_API_KEY` environment variable
- Rate limiting: built-in 100ms delay between API calls in batch mode

### 4.5 Feature: AI-Powered Browser Adapter (FR-011)

<!-- Wave 2: Added 2026-04-07 — AI + Browser Automation for robust content extraction -->

#### 4.5.1 Overview

The AIBrowserAdapter provides a more robust alternative to CSS selector-based adapters for sites with dynamic JavaScript rendering or unstable HTML structures. It uses Playwright for browser automation (Chromium) and MiniMax AI API for semantic content extraction.

#### 4.5.2 Class Diagram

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

#### 4.5.3 Sequence Diagram — AI Browser Extraction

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

#### 4.5.4 Design Notes

- **Browser automation**: Uses Playwright with Chromium in headless mode. Waits for `networkidle` to ensure JavaScript-rendered content is fully loaded.
- **Content extraction**: Prioritizes semantic HTML elements (`<article>`, `[role="article"]`, list structures) and extracts both text and link information.
- **AI extraction**: Sends extracted content to MiniMax API (`abab6.5s-chat` model) with a structured prompt that requests JSON output with article fields.
- **Retry logic**: 3 retries with exponential backoff (1s, 4s, 16s) for API rate limits and transient errors.
- **URL resolution**: Relative URLs in AI-extracted content are resolved to absolute form using the base URL.
- **Configuration**: Config in `source_configs.config` (JSONB): `{ url, waitForSelector?, waitForTimeout? }`
- **Environment**: Requires `MINIMAX_API_KEY` environment variable.

#### 4.5.5 Integration Surface

| Provides | Requires | Contract ID |
|----------|----------|-------------|
| `RawItem[]` with title, url, content, metadata | SourceConfig with `url` | §6.2 ADAPTER-001 |
| `name: string` for registry | MINIMAX_API_KEY env var | §6.2 ADAPTER-002 |

### 4.6 Feature: Default Source Configuration Seeding (FR-012)

<!-- Wave 2: Added 2026-04-11 — Default source_configs seeding with env-based config validation -->

#### 4.6.1 Overview

A database seed script that inserts default enabled configurations for all 11 built-in adapters into the `source_configs` table. Adapters that require API keys check for corresponding environment variables; if missing, the adapter is registered with `enabled=false` and a warning is logged.

#### 4.6.2 Class Diagram

```mermaid
classDiagram
    class SeedRunner {
        -db: DrizzleInstance
        -logger: Logger
        +run(): Promise~void~
        -getAdapterDefaults(): AdapterDefault[]
        -resolveEnabled(adapter: AdapterDefault): boolean
        -upsertConfig(adapter: AdapterDefault): Promise~void~
    }

    class AdapterDefault {
        +name: string
        +type: SourceType
        +config: Record~string, unknown~
        +requiredEnvVars: string[]
    }

    SeedRunner --> AdapterDefault : iterates
```

#### 4.6.3 Sequence Diagram — Seed Execution

```mermaid
sequenceDiagram
    participant CLI as npm run db:seed
    participant SR as SeedRunner
    participant ENV as Environment
    participant DB as PostgreSQL

    CLI->>SR: run()
    SR->>SR: getAdapterDefaults() → 11 adapters
    loop For each adapter
        SR->>ENV: check requiredEnvVars
        alt All required env vars present
            SR->>DB: UPSERT source_config (enabled=true)
        else Missing env var
            SR->>SR: log warning: "adapter X disabled, missing Y"
            SR->>DB: UPSERT source_config (enabled=false)
        end
    end
    SR->>SR: log summary: "Seeded N adapters (M enabled, K disabled)"
    SR-->>CLI: done
```

#### 4.6.4 Adapter Default Configuration Table

| name | type | requiredEnvVars | config |
|------|------|----------------|--------|
| github | github | [] | `{}` |
| github-api | github | ["GITHUB_TOKEN"] | `{}` |
| hackernews | hackernews | [] | `{}` |
| techcrunch | techcrunch | [] | `{}` |
| theverge | theverge | [] | `{}` |
| ars | ars | [] | `{}` |
| aiera | aiera | [] | `{}` |
| almosthuman | almosthuman | [] | `{}` |
| qbitai | qbitai | [] | `{}` |
| openai | openai | [] | `{}` |
| ai-browser | ai-browser | ["MINIMAX_API_KEY"] | `{}` |

#### 4.6.5 Design Notes

- **Idempotent**: Uses UPSERT (INSERT ... ON CONFLICT DO UPDATE) to allow re-running without duplicates
- **Config validation**: Checks `process.env` for each adapter's `requiredEnvVars` before setting `enabled`
- **Logging**: Uses pino to log which adapters are enabled/disabled and why
- **npm script**: Registered as `db:seed` in package.json scripts
- **Docker integration**: docker-compose can call `npm run db:seed` as part of startup sequence

#### 4.6.6 Integration Surface

| Provides | Requires | Contract ID |
|----------|----------|-------------|
| 11 `source_configs` rows | DATABASE_URL env var | §6.2 ADAPTER-001 |
| Config validation warnings | pino logger | N/A |

### 4.7 Feature: Response Size Limiting with AI Summarization (FR-013, NFR-006)

<!-- Wave 3: Added 2026-04-12 — Limit MCP tool response size to prevent exceeding model context window -->

#### 4.7.1 Overview

A response processing layer that wraps all MCP tool responses. When the estimated token count of a serialized response exceeds a configurable maximum, the system invokes the MiniMax AI API to summarize the content. Falls back to field-level truncation if the AI service is unavailable.

#### 4.7.2 Class Diagram

```mermaid
classDiagram
    class ResponseSizeLimiter {
        -maxTokens: number
        -summarizationService: SummarizationService
        -logger: Logger
        +processResponse(toolName: string, response: CallToolResult): Promise~CallToolResult~
        -estimateTokens(text: string): number
        -needsSummarization(response: CallToolResult): boolean
    }

    class SummarizationService {
        -apiKey: string
        -apiUrl: string
        -logger: Logger
        +summarize(jsonContent: string, targetTokens: number): Promise~string~
        -callMiniMaxAPI(messages: MiniMaxMessage[]): Promise~string~
        -isAvailable(): Promise~boolean~
    }

    ResponseSizeLimiter --> SummarizationService : delegates AI calls
```

#### 4.7.3 Sequence Diagram — Response Processing

```mermaid
sequenceDiagram
    participant Tool as MCP Tool Handler
    participant RSL as ResponseSizeLimiter
    participant SS as SummarizationService
    participant MM as MiniMax API

    Tool->>RSL: processResponse(toolName, rawResult)
    RSL->>RSL: estimateTokens(JSON.stringify(rawResult))
    alt Tokens <= MAX_RESPONSE_TOKENS
        RSL-->>Tool: rawResult (unchanged)
    else Tokens > MAX_RESPONSE_TOKENS
        RSL->>SS: summarize(jsonContent, targetTokens)
        SS->>SS: isAvailable()
        alt MiniMax available
            SS->>MM: POST /v1/chat/completions (summarize prompt)
            MM-->>SS: summarized JSON string
            SS->>SS: parse and validate response
            SS-->>RSL: summarized content
            RSL->>RSL: attach metadata: {_summarized: true, ...}
            RSL-->>Tool: summarized CallToolResult
        else MiniMax unavailable
            RSL->>RSL: truncateFields(rawResult, targetTokens)
            RSL->>RSL: attach metadata: {_truncated: true, _fallback: "truncation"}
            RSL-->>Tool: truncated CallToolResult
        end
    end
```

#### 4.7.4 Flow Diagram — Size Limiting Decision

```mermaid
flowchart TD
    A(["Start: Tool returns raw result"]) --> B["Estimate tokens (chars / 4)"]
    B --> C{tokens <= MAX_RESPONSE_TOKENS?}
    C -- YES --> D["Return result as-is"]
    C -- NO --> E{MiniMax available?}
    E -- YES --> F["Send to MiniMax for summarization"]
    F --> G{Summarization success?}
    G -- YES --> H["Attach _summarized metadata"]
    G -- NO --> I["Fall through to truncation"]
    E -- NO --> I
    I --> J["Truncate long fields + reduce result count"]
    J --> K["Attach _truncated metadata"]
    H --> L(["End: Return processed result"])
    K --> L
    D --> L
```

#### 4.7.5 Design Notes

- **Token estimation**: `Math.ceil(jsonString.length / 4)` — conservative estimate for mixed CJK/Latin content. CJK characters typically use 1-2 tokens each, while English uses ~4 chars/token, so dividing by 4 is a safe upper bound.
- **Summarization prompt**: Instructs MiniMax to condense the JSON response while preserving structure (array of items), reducing verbose fields (summary, description), and removing items if necessary.
- **Fallback truncation**: When AI summarization is unavailable, the system:
  1. Truncates long text fields (summary capped at 100 chars, description at 50 chars)
  2. Reduces result array to fit within the token limit (removes from the end)
  3. Preserves the `total` count and pagination metadata
- **Configuration**: `MAX_RESPONSE_TOKENS` env var (default: 4000). Set to `0` for unlimited.
- **Applied to**: All MCP tools that return structured data (`get_news`, `get_trending`, `search_context`, `pipeline_run`, `pipeline_history`).
- **MiniMax API reuse**: Uses the same MiniMax API endpoint and key as AIBrowserAdapter (IFR-009). The `SummarizationService` is a separate class sharing the same API pattern.
- **No new dependencies**: Reuses existing MiniMax API integration pattern.

#### 4.7.6 Integration Surface

| Provides | Requires | Contract ID |
|----------|----------|-------------|
| Size-limited CallToolResult | MAX_RESPONSE_TOKENS env var | N/A |
| AI-summarized response | MINIMAX_API_KEY env var | IFR-009 |
| Fallback truncation | None (self-contained) | N/A |

## 5. Data Model

```mermaid
erDiagram
    CONTENTS {
        uuid id PK
        varchar title
        varchar url UK "UNIQUE"
        varchar source
        text content
        timestamp date
        varchar category
        varchar[] tags
        varchar author
        varchar language
        text summary
        jsonb source_specific
        vector embedding
        varchar embedding_status "completed | pending"
        timestamp created_at
        timestamp updated_at
    }

    STAR_HISTORY {
        serial id PK
        varchar repo_url FK
        integer stars_count
        date recorded_at
    }

    SOURCE_CONFIGS {
        serial id PK
        varchar name UK "UNIQUE"
        varchar type "github | news | blog | model_vendor"
        boolean enabled
        jsonb config
        timestamp created_at
    }

    PIPELINE_RUNS {
        serial id PK
        timestamp started_at
        timestamp completed_at
        varchar status "running | completed | failed"
        integer sources_success
        integer sources_failed
        integer items_added
        integer items_skipped
    }

    CONTENTS ||--o{ STAR_HISTORY : "repo_url → url"
    SOURCE_CONFIGS ||--o{ CONTENTS : "name → source"
```

**Indexes:**
- `contents.url` — UNIQUE index (FR-006 URL dedup)
- `contents.source` — B-tree index (filter by source)
- `contents.date` — B-tree DESC index (sort by date)
- `contents.embedding` — pgvector IVFFlat index (semantic search; created after initial data load)
- `star_history(repo_url, recorded_at)` — UNIQUE composite index

**Vector index strategy:**
- Initial phase (< 1000 records): exact search (no index needed, pgvector scans all vectors)
- Growth phase (> 1000 records): create IVFFlat index with `lists = sqrt(n)` parameter
- Migration: a one-time SQL command; no schema change needed

## 6. API / Interface Design

### 6.1 MCP Tools

#### search_context

```typescript
// Input schema
{
  query: string,        // Required, non-empty
  limit?: number,       // Default 10, must be positive
  offset?: number       // Default 0, must be non-negative
}

// Output
{
  results: Array<{
    title: string,
    url: string,
    source: string,
    summary: string,
    date: string,       // ISO 8601
    category: string,
    tags: string[],
    similarity: number  // cosine similarity score
  }>,
  total: number,
  // Present only when response size limiting was applied:
  _summarized?: boolean,
  originalTokenEstimate?: number,
  summarizedTokenEstimate?: number,
  itemsRemoved?: number,
  // Present only when fallback truncation was applied:
  _truncated?: boolean,
  _fallback?: "truncation"
}
```

#### get_trending

```typescript
// Input schema
{
  limit?: number,       // Default 10, must be positive
  offset?: number       // Default 0, must be non-negative
}

// Output
{
  results: Array<{
    name: string,       // "owner/repo"
    description: string,
    url: string,
    stars: number,
    weeklyGrowth: number,
    topics: string[]
  }>,
  total: number,
  // Size limiting metadata (same as search_context)
  _summarized?: boolean,
  originalTokenEstimate?: number,
  summarizedTokenEstimate?: number,
  itemsRemoved?: number,
  _truncated?: boolean,
  _fallback?: "truncation"
}
```

#### get_news

```typescript
// Input schema
{
  type?: "all" | "model_updates",  // Default "all"
  source?: string,                  // Must be known source name
  limit?: number,                   // Default 10, must be positive
  offset?: number                   // Default 0, must be non-negative
}

// Output
{
  results: Array<{
    title: string,
    url: string,
    source: string,
    summary: string,
    date: string,       // ISO 8601
    tags: string[]
  }>,
  total: number,
  // Size limiting metadata (same as search_context)
  _summarized?: boolean,
  originalTokenEstimate?: number,
  summarizedTokenEstimate?: number,
  itemsRemoved?: number,
  _truncated?: boolean,
  _fallback?: "truncation"
}
```

### 6.2 HTTP Endpoints

| Method | Path | Purpose | Trace |
|--------|------|---------|-------|
| POST | /mcp | MCP Streamable HTTP transport (tool calls) | IFR-001 |
| GET | /mcp | MCP SSE stream (server-to-client events) | IFR-001 |
| GET | /health | System health check | NFR-005 |

### 6.3 External Interfaces

| Interface | Protocol | Auth | Rate Limit | Trace |
|-----------|----------|------|------------|-------|
| GitHub REST API v3 | HTTPS/JSON | GITHUB_TOKEN (PAT) | 5000 req/hour | IFR-002 |
| GitHub Trending | HTTPS/HTML | None | Respect robots.txt | IFR-003 |
| News Sites (HN, TC, Verge, Ars) | HTTPS/HTML | None | 1 req/sec per site | IFR-004 |
| Chinese AI News (aiera, almosthuman, qbitai) | HTTPS/HTML | None | 1 req/sec per site | IFR-005 |
| Model Vendor Blogs | HTTPS/HTML or RSS | None | 1 req/sec per site | IFR-006 |
| Tongyi DashScope | HTTPS/JSON | DASHSCOPE_API_KEY | Per-plan limits | IFR-007 |
| MiniMax AI API | HTTPS/JSON | MINIMAX_API_KEY | Per-plan limits | IFR-009 |
| MiniMax Summarization (reuse IFR-009) | HTTPS/JSON | MINIMAX_API_KEY | Per-plan limits | IFR-010 |

## 7. UI/UX Approach

[Not applicable — CON-001: No UI]

## 8. Third-Party Dependencies

| Library / Framework | Version | Purpose | License | Compatibility Notes |
|---|---|---|---|---|
| @modelcontextprotocol/sdk | ^1.12.0 | MCP Server + Streamable HTTP Transport | MIT | Node.js >= 18; uses zod internally |
| express | ^5.1.0 | HTTP server for MCP transport + health check | MIT | Node.js >= 18 |
| drizzle-orm | ^0.44.0 | Type-safe PostgreSQL ORM | Apache-2.0 | Requires pg driver |
| drizzle-kit | ^0.31.0 | Database migration tool | MIT | Works with drizzle-orm ^0.44 |
| pg | ^8.16.0 | PostgreSQL client driver | MIT | Node.js >= 14 |
| pgvector | ^0.2.0 | pgvector Node.js support | MIT | Requires pg, PostgreSQL pgvector extension |
| node-cron | ^3.0.3 | Cron-based task scheduling | ISC | Node.js >= 6 |
| cheerio | ^1.0.0 | HTML parsing and extraction | MIT | Node.js >= 18 |
| undici | ^7.9.0 | HTTP client for web scraping | MIT | Node.js >= 18 (also bundled with Node 20) |
| playwright | ^1.51.0 | Browser automation for AI adapter | Apache-2.0 | Node.js >= 18; Chromium browser binary |
| pino | ^9.7.0 | JSON structured logging | MIT | Node.js >= 18 |
| zod | ^3.25.0 | Schema validation for MCP tools | MIT | No runtime deps |
| dotenv | ^16.5.0 | Environment variable loading | BSD-2-Clause | No runtime deps |
| typescript | ^5.8.0 | TypeScript compiler | Apache-2.0 | Dev dependency |
| vitest | ^3.2.0 | Test framework | MIT | Dev dependency; Node.js >= 18 |
| @vitest/coverage-v8 | ^3.2.0 | V8 code coverage | MIT | Dev dependency; requires vitest ^3.2 |
| @stryker-mutator/core | ^8.8.0 | Mutation testing framework | Apache-2.0 | Dev dependency |
| @stryker-mutator/vitest-runner | ^8.8.0 | Stryker vitest integration | Apache-2.0 | Dev dependency; requires @stryker-mutator/core ^8.8 |

### 8.1 Version Constraints

- All runtime dependencies require Node.js >= 18; project targets Node.js 20 LTS
- `pgvector` npm package requires PostgreSQL with `pgvector` extension installed (≥ 0.5.0)
- `@modelcontextprotocol/sdk` uses `zod` internally; project reuses same zod version to avoid duplication
- No copyleft (GPL/AGPL) licenses in the dependency tree

### 8.2 Dependency Graph

```mermaid
graph LR
    App[Athena]
    App --> MCP["@mcp/sdk ^1.12"]
    App --> EXP["express ^5.1"]
    App --> DRZ["drizzle-orm ^0.44"]
    App --> PG["pg ^8.16"]
    App --> PGV["pgvector ^0.2"]
    App --> CRON["node-cron ^3.0"]
    App --> CHR["cheerio ^1.0"]
    App --> UND["undici ^7.9"]
    App --> PINO["pino ^9.7"]
    App --> ZOD["zod ^3.25"]

    MCP --> ZOD
    MCP --> EXP
    DRZ --> PG
    PGV --> PG
```

## 9. Testing Strategy

| Test Type | Tool | Scope | Target |
|-----------|------|-------|--------|
| Unit | vitest | Services, repositories (mocked DB), adapters (mocked HTTP), validators | Line ≥ 90%, Branch ≥ 80% |
| Integration | vitest + real PostgreSQL | Repository layer with real pgvector queries | All CRUD + vector search paths |
| MCP Tool | vitest + MCP Client SDK | End-to-end tool call → response | All 3 tools, happy + error paths |
| Mutation | stryker-js + vitest runner | Business logic (services, validators) | Mutation score ≥ 80% |

**SRS Acceptance Criteria Coverage:**
- FR-001 through FR-004: MCP tool integration tests simulate Agent calls
- FR-005: Unit test for cron scheduling + pipeline orchestration mock
- FR-006: Unit test with duplicate URL scenarios
- FR-007: Unit test with similar/dissimilar content pairs
- FR-008: Unit test per adapter normalization output
- FR-009: Integration test with DashScope API mock
- FR-010: Integration test with real pgvector cosine search
- NFR-001: Manual review process (not automated)
- NFR-002: Integration test adding a test adapter with config only
- NFR-003: Each module has independent test suite
- NFR-004: Log output format validation
- NFR-005: HTTP GET /health response validation

## 10. Deployment / Infrastructure

### Docker Deployment

```
# Multi-stage build
FROM node:20-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:20-alpine
WORKDIR /app
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY package.json ./
EXPOSE 3000
CMD ["node", "dist/index.js"]
```

### docker-compose.yml

```yaml
services:
  app:
    build: .
    ports: ["3000:3000"]
    environment:
      DATABASE_URL: postgresql://athena:athena@db:5432/athena
      DASHSCOPE_API_KEY: ${DASHSCOPE_API_KEY}
      GITHUB_TOKEN: ${GITHUB_TOKEN}
      CRON_SCHEDULE: "0 2 * * *"
    depends_on:
      db:
        condition: service_healthy

  db:
    image: pgvector/pgvector:pg16
    environment:
      POSTGRES_USER: athena
      POSTGRES_PASSWORD: athena
      POSTGRES_DB: athena
    volumes: ["pgdata:/var/lib/postgresql/data"]
    healthcheck:
      test: ["CMD-SHELL", "pg_isready -U athena"]
      interval: 5s
      retries: 5

volumes:
  pgdata:
```

### Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| DATABASE_URL | Yes | — | PostgreSQL connection string |
| DASHSCOPE_API_KEY | Yes | — | Alibaba Tongyi DashScope API key |
| GITHUB_TOKEN | No | — | GitHub PAT for GitHubApiAdapter; seed disables adapter if missing |
| MINIMAX_API_KEY | No | — | MiniMax AI API key for AIBrowserAdapter; seed disables adapter if missing |
| CRON_SCHEDULE | No | `0 2 * * *` | Daily crawl schedule (cron syntax) |
| PORT | No | `3000` | HTTP server port |
| LOG_LEVEL | No | `info` | Pino log level |
| DEDUP_THRESHOLD | No | `0.85` | Semantic dedup cosine similarity threshold |

## 11. Development Plan

### 11.1 Milestones

| Milestone | Scope | Exit Criteria |
|---|---|---|
| M1: Foundation | Project skeleton, DB schema + migration, config, logging, base abstractions | Build passes, DB migration succeeds, pino logging works |
| M2: Core Pipeline | SourceAdapter interface, PipelineService, URL dedup, normalization, EmbeddingService, semantic dedup, GitHub adapters | Data can be crawled, normalized, deduplicated, and stored with embeddings |
| M3: Query Engine | MCP Server setup, 3 query tools, semantic search, parameter validation | Agent can call all 3 tools and get correct results |
| M4: Polish & Release | Remaining news/blog adapters, star time-series, trending classification, /health, Docker | All quality gates pass, all adapters functional, Docker deployment works |

### 11.2 Task Decomposition & Priority

| Priority | Feature(s) | Dependencies | Milestone | Rationale |
|---|---|---|---|---|
| P0 | Project skeleton + build config | None | M1 | Foundation for everything |
| P0 | DB schema + Drizzle migration | None | M1 | All features need the database |
| P0 | Config module (dotenv + env vars) | None | M1 | All modules need configuration |
| P0 | Logger module (pino) | None | M1 | All modules need logging |
| P1 | SourceAdapter interface + Registry | P0 | M2 | Pipeline needs adapter abstraction |
| P1 | ContentRepository (CRUD) | P0 | M2 | Pipeline and queries need data access |
| P1 | EmbeddingService (DashScope) | P0 | M2 | Pipeline and search need embeddings |
| P1 | Data normalization (FR-008) | P1-ContentRepo | M2 | Pipeline needs normalization |
| P1 | URL dedup (FR-006) | P1-ContentRepo | M2 | Pipeline needs dedup before storage |
| P1 | Semantic dedup (FR-007) | P1-EmbeddingService | M2 | Pipeline needs content dedup |
| P1 | PipelineService (FR-005) | P1-all above | M2 | Orchestrates the full pipeline |
| P1 | GitHubTrendingAdapter | P1-SourceAdapter | M2 | First concrete adapter |
| P1 | GitHubApiAdapter | P1-SourceAdapter | M2 | Complements trending with API data |
| P1 | MCP Server setup (Express + SDK) | P0 | M3 | Query layer foundation |
| P1 | QueryService + semantic search (FR-001/010) | P1-ContentRepo, P1-EmbeddingService | M3 | Core search capability |
| P1 | get_trending tool (FR-002) | P1-QueryService | M3 | Trending query tool |
| P1 | get_news tool (FR-003/004) | P1-QueryService | M3 | News + model updates query tool |
| P1 | Parameter validation | P1-MCP Server | M3 | Input validation for all tools |
| P2 | HackerNewsAdapter | P1-SourceAdapter | M4 | Extended news source |
| P2 | TechCrunchAdapter | P1-SourceAdapter | M4 | Extended news source |
| P2 | TheVergeAdapter | P1-SourceAdapter | M4 | Extended news source |
| P2 | ArsAdapter | P1-SourceAdapter | M4 | Extended news source |
| P2 | AieraAdapter | P1-SourceAdapter | M4 | Chinese AI news |
| P2 | AlmostHumanAdapter | P1-SourceAdapter | M4 | Chinese AI news |
| P2 | QbitaiAdapter | P1-SourceAdapter | M4 | Chinese AI news |
| P2 | OpenAIBlogAdapter | P1-SourceAdapter | M4 | Model vendor blog |
| P2 | AnthropicBlogAdapter | P1-SourceAdapter | M4 | Model vendor blog |
| P2 | GoogleAIBlogAdapter | P1-SourceAdapter | M4 | Model vendor blog |
| P2 | MetaAIBlogAdapter | P1-SourceAdapter | M4 | Model vendor blog |
| P2 | AIBrowserAdapter (FR-011) | P1-SourceAdapter | M4 | AI-powered content extraction for dynamic sites |
| P2 | Star time-series (FR-002a) | P1-GitHubAdapter | M4 | Trending growth calculation |
| P2 | Trending classification (FR-002b) | P1-GitHubAdapter | M4 | Topic-based classification |
| P3 | /health endpoint (NFR-005) | P0 | M4 | Operational monitoring |
| P3 | Docker + docker-compose (CON-007) | All above | M4 | Deployment packaging |
| P3 | Default Source Config Seeding (FR-012) | #2, #3, #4 | M4 | Seed script for default adapter configs with env validation |
| P2 | Response Size Limiting with AI Summarization (FR-013) | #15, #38 | M4 | Limit MCP tool response token count via AI summarization |

### 11.3 Dependency Chain

```mermaid
graph LR
    SKEL[Project Skeleton<br/>P0] --> DB[DB Schema<br/>P0]
    SKEL --> CFG[Config Module<br/>P0]
    SKEL --> LOG[Logger Module<br/>P0]

    DB --> CR[ContentRepository<br/>P1]
    DB --> TR[TrendingRepository<br/>P1]
    CFG --> ES[EmbeddingService<br/>P1]

    CR --> NORM[Data Normalization<br/>P1]
    CR --> URLDUP[URL Dedup<br/>P1]
    ES --> SEMDUP[Semantic Dedup<br/>P1]

    NORM --> PIPE[PipelineService<br/>P1]
    URLDUP --> PIPE
    SEMDUP --> PIPE
    ES --> PIPE

    SKEL --> SAI[SourceAdapter Interface<br/>P1]
    SAI --> GHT[GitHub Trending Adapter<br/>P1]
    SAI --> GHA[GitHub API Adapter<br/>P1]
    GHT --> PIPE
    GHA --> PIPE

    SKEL --> MCP[MCP Server Setup<br/>P1]
    CR --> QS[QueryService<br/>P1]
    ES --> QS
    TR --> QS

    QS --> TOOL1[search_context Tool<br/>P1]
    QS --> TOOL2[get_trending Tool<br/>P1]
    QS --> TOOL3[get_news Tool<br/>P1]
    MCP --> TOOL1
    MCP --> TOOL2
    MCP --> TOOL3

    SAI --> NEWS[News Adapters x4<br/>P2]
    SAI --> CNAI[Chinese AI Adapters x3<br/>P2]
    SAI --> BLOG[Model Blog Adapters x4<br/>P2]
    SAI --> AIBR[AIBrowserAdapter<br/>P2]

    GHA --> STAR[Star Time-Series<br/>P2]
    GHT --> CAT[Trending Classification<br/>P2]

    SKEL --> HEALTH["/health Endpoint<br/>P3"]

    MCP --> RSL["Response Size Limiter<br/>P2"]
    AIBR --> RSL
    RSL --> SUMM["SummarizationService<br/>P2"]

    style PIPE fill:#f9f,stroke:#333
    style TOOL1 fill:#bbf,stroke:#333
    style TOOL2 fill:#bbf,stroke:#333
    style TOOL3 fill:#bbf,stroke:#333
```

### 11.4 Risk & Mitigation

| Risk | Impact | Likelihood | Mitigation |
|---|---|---|---|
| Website HTML structure changes break adapters | Med | High | Adapters are modular; single adapter failure doesn't affect others; FR-005 skip-on-failure design |
| DashScope API rate limits or outages | High | Med | embedding_pending retry mechanism; batch API calls with 100ms delay; alert in pipeline summary log |
| pgvector IVFFlat inefficient at small data volume | Low | Med | Use exact search initially; switch to IVFFlat only when data exceeds ~1000 rows |
| GitHub rate limiting (5000 req/hour) | Low | Low | Use GITHUB_TOKEN for higher limits; daily batch keeps request count low |
| cheerio fails on JavaScript-rendered pages | Med | Med | Verify each target site renders server-side; if SPA detected, note for future headless browser adapter |
| MiniMax API unavailable for response summarization | Med | Low | Fallback to field-level truncation; graceful degradation preserves core functionality |
| AI summarization produces malformed JSON | Med | Low | Validate summarized output; fall back to truncation on parse failure |

## 12. Open Questions / Risks

None — all design questions resolved during approval sessions.
