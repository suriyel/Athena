# Athena — Software Requirements Specification

<!-- SRS Review: PASS after 2 cycle(s) — 2026-03-22 -->

**Date**: 2026-03-22
**Status**: Approved
**Standard**: Aligned with ISO/IEC/IEEE 29148
**Template**: docs/templates/srs-template.md

---

## 1. Purpose & Scope

### 1.1 Purpose

Athena is an MCP (Model Context Protocol) based data aggregation service that provides structured, multi-source, high-quality data query capabilities for the OpenClaw Agent. It supports deep research scenarios by collecting, processing, and serving data from GitHub, tech news sites, blogs, and AI model vendor updates.

### 1.2 In Scope

- Multi-source data collection (GitHub trending, tech news, AI model vendor blogs, Chinese AI news sites)
- Offline data processing pipeline (URL deduplication, content-level semantic deduplication, structured normalization, embedding generation)
- MCP Tool query interface via HTTP SSE (3 tools: `search_context`, `get_trending`, `get_news`)
- Daily scheduled data crawling with retry logic
- Semantic search using vector embeddings (Alibaba Tongyi Embedding model + pgvector)
- Structured logging and health check endpoint
- Docker and direct-run deployment support

### 1.3 Out of Scope

- UI interface
- Real-time data crawling
- User account system
- Recommendation algorithms
- Data accuracy guarantees
- Real-time streaming data

---

## 2. Glossary & Definitions

| Term | Definition | Do NOT confuse with |
|------|-----------|---------------------|
| MCP | Model Context Protocol — a protocol for exposing tools to LLMs via standardized interfaces | Generic RPC protocols |
| Agent | OpenClaw Agent — the sole consumer of this system, an AI agent that autonomously calls MCP tools for deep research | Human users |
| Deep Research | Multi-source information analysis process performed by the Agent | Simple keyword search |
| Embedding | Dense vector representation of text content, used for semantic similarity search | Keyword-based indexing |
| HTTP SSE | HTTP Server-Sent Events — the MCP transport protocol used for remote Agent-Server communication | WebSocket or stdio transport |
| Trending | GitHub repositories ranked by star growth rate within a time window | GitHub's official "Explore" page |
| pgvector | PostgreSQL extension for vector similarity search | Dedicated vector databases (Qdrant, Milvus) |
| Tongyi Embedding | Alibaba Cloud's DashScope embedding model API for generating text vectors | OpenAI embeddings |
| Data Source Adapter | A configuration-driven module for fetching and parsing data from a specific external source | Plugin/extension code |

---

## 3. Stakeholders & User Personas

| Persona | Technical Level | Key Needs | Access Level |
|---------|----------------|-----------|--------------|
| OpenClaw Agent (sole user) | Automated AI agent | Structured, relevant, deduplicated data across multiple sources via MCP tools | Full MCP tool access |

### 3.1 Use Case View

```mermaid
graph LR
    Agent((OpenClaw Agent))

    subgraph System Boundary
        UC1["FR-001: Unified Semantic Search"]
        UC2["FR-002: GitHub Trending Projects"]
        UC3["FR-003: News Query"]
        UC4["FR-004: Model Updates Query"]
        UC5["FR-005: Scheduled Data Collection"]
        UC6["FR-006: URL Deduplication"]
        UC7["FR-007: Content Deduplication"]
        UC8["FR-008: Data Normalization"]
        UC9["FR-009: Embedding Generation"]
        UC10["FR-010: Semantic Search Engine"]
        UC11["FR-013: Response Size Limiting"]
    end

    Agent --> UC1
    Agent --> UC2
    Agent --> UC3
    Agent --> UC4
```

*Note: UC5–UC10 are internal system capabilities not directly invoked by the Agent, but support the query use cases.*

---

## 4. Functional Requirements

### FR-001: Unified Semantic Search

**Priority**: Must
**EARS**: When the Agent submits a text query via the `search_context` MCP tool, the system shall return the top N most semantically relevant results across all data sources, ranked by embedding cosine similarity.
**Acceptance Criteria**:
- Given query="AI coding tools" and default limit, when Agent calls `search_context(query="AI coding tools")`, then system returns top 10 results sorted by cosine similarity descending
- Given query="AI coding tools" and limit=5, when Agent calls `search_context(query="AI coding tools", limit=5)`, then system returns exactly 5 results
- Given query="xyznonexistent12345", when Agent calls `search_context`, then system returns an empty list `[]`
- Given query with pagination parameters, when Agent calls `search_context(query="AI", offset=10, limit=10)`, then system returns results 11-20
- Given `search_context(query="AI", limit=-1)`, then the system returns an MCP error response: `"invalid parameter: limit must be a positive integer"`
- Given `search_context(query="AI", offset=-1)`, then the system returns an MCP error response: `"invalid parameter: offset must be a non-negative integer"`
- Given `search_context(query="")`, then the system returns an MCP error response: `"invalid parameter: query must be a non-empty string"`

### FR-002: GitHub Trending Projects Query

**Priority**: Must
**EARS**: When the Agent requests trending projects via the `get_trending` MCP tool, the system shall return repositories ranked by weekly star growth rate.
**Acceptance Criteria**:
- Given a request for trending projects, when Agent calls `get_trending()`, then system returns top 10 repositories each containing: repo name, owner, description, stars count, weekly star growth count, category (GitHub topics), and repository URL
- Given `get_trending(limit=5)`, then system returns exactly 5 repositories
- Given `get_trending(offset=10, limit=10)`, then system returns repositories 11-20
- Given GitHub data has not been collected yet (empty database), when Agent calls `get_trending()`, then system returns an empty list `[]`
- Given `get_trending(limit=-1)`, then the system returns an MCP error response: `"invalid parameter: limit must be a positive integer"`
- Given `get_trending(offset=-5)`, then the system returns an MCP error response: `"invalid parameter: offset must be a non-negative integer"`

### FR-002a: Trending Time-Series Data

**Priority**: Should
**EARS**: When trend data is stored, the system shall record daily star counts to enable weekly growth rate calculation.
**Acceptance Criteria**:
- Given a repository is tracked, when daily collection runs, then the system stores the current star count with a timestamp
- Given a repository has 7+ days of history, when growth rate is calculated, then it equals `(stars_today - stars_7_days_ago)`
- Given a repository has only 3 days of history, when growth rate is calculated, then it equals `(stars_today - stars_3_days_ago)` (computed from available data)

### FR-002b: Trending Category Classification

**Priority**: Should
**EARS**: When trend data is returned, the system shall classify each repository using its GitHub topic labels.
**Acceptance Criteria**:
- Given a repository has GitHub topics ["machine-learning", "python"], when included in trending results, then its category field contains `["machine-learning", "python"]`
- Given a repository has no GitHub topics, when included in trending results, then its category field is an empty list `[]`

### FR-003: News Query

**Priority**: Must
**EARS**: When the Agent requests latest news via the `get_news` MCP tool, the system shall return structured news entries filtered by date, optionally filtered by source.
**Acceptance Criteria**:
- Given collected news exists, when Agent calls `get_news()`, then system returns top 10 news entries sorted by date descending, each containing: title, url, source, summary, date, tags
- Given `get_news(source="hackernews")`, then system returns only HackerNews entries
- Given `get_news(limit=5, offset=10)`, then system returns news entries 11-15
- Given no news has been collected, when Agent calls `get_news()`, then system returns an empty list `[]`
- Given `get_news(source="nonexistent_source")`, then the system returns an MCP error response: `"invalid parameter: unknown source 'nonexistent_source'"`
- Given `get_news(limit=-1)`, then the system returns an MCP error response: `"invalid parameter: limit must be a positive integer"`

### FR-004: Model Updates Query

**Priority**: Must
**EARS**: When the Agent requests model updates via the `get_news` MCP tool with type filter, the system shall return updates from AI model vendor official blogs.
**Acceptance Criteria**:
- Given model update entries exist, when Agent calls `get_news(type="model_updates")`, then system returns entries from model vendor blogs (OpenAI, Anthropic, Google, Meta) sorted by date descending
- Given `get_news(type="model_updates", source="openai")`, then system returns only OpenAI blog entries
- Given `get_news(type="model_updates", source="unknown_vendor")`, then the system returns an MCP error response: `"invalid parameter: unknown source 'unknown_vendor'"`
- Given `get_news(type="invalid_type")`, then the system returns an MCP error response: `"invalid parameter: unknown type 'invalid_type'"`

*Note: FR-003 and FR-004 share the `get_news` MCP tool, distinguished by the `type` parameter.*

### FR-005: Scheduled Data Collection

**Priority**: Must
**EARS**: The system shall crawl all configured data sources once per day at a configurable fixed time.
**Acceptance Criteria**:
- Given a configured schedule time of 02:00 UTC, when the clock reaches 02:00 UTC, then the system begins crawling all configured data sources sequentially
- Given a data source fetch fails, when the system retries, then it uses exponential backoff (1s, 4s, 16s) with a maximum of 3 retries
- Given a data source remains unavailable after 3 retries, then the system logs the error and skips to the next data source
- Given all data sources have been processed (success or skipped), then the system logs a summary with counts of success/failure per source

### FR-006: URL-Level Deduplication

**Priority**: Must
**EARS**: If a URL already exists in the database, the system shall not store a duplicate entry.
**Acceptance Criteria**:
- Given URL "https://example.com/article-1" already exists in the database, when a new crawl fetches the same URL, then the system skips storage and logs "duplicate URL skipped"
- Given URL "https://example.com/article-2" does not exist, when crawled, then the system stores it as a new entry

### FR-007: Content-Level Semantic Deduplication

**Priority**: Must
**EARS**: If two content items have embedding cosine similarity above a configurable threshold (default 0.85), the system shall deduplicate by keeping only the earlier entry.
**Acceptance Criteria**:
- Given content A (stored) and content B (new) have cosine similarity 0.92 (above threshold 0.85), when content B is processed, then the system discards content B and logs "semantic duplicate detected"
- Given content A and content C have cosine similarity 0.70 (below threshold), when content C is processed, then the system stores content C as a new entry
- Given the threshold is configured to 0.90 via configuration file, when content with similarity 0.87 is processed, then the system stores it (below configured threshold)

### FR-008: Data Normalization

**Priority**: Must
**EARS**: The system shall normalize all crawled data into a unified schema before storage.

**Unified Schema** (see IFR-008 for storage details):

| Field Group | Fields | Applies To |
|-------------|--------|-----------|
| Base | title, url, source, content, date | All sources |
| Metadata | category, tags, author, language, summary | All sources |
| Source-specific (GitHub) | stars, forks, open_issues, topics | GitHub repositories |
| Source-specific (News) | publisher, section | News articles |
| Source-specific (Model Updates) | model_name, release_type | Model vendor blog posts |

**Acceptance Criteria**:
- Given a GitHub repository is crawled, then the normalized record contains all Base fields, all Metadata fields, and the GitHub source-specific fields
- Given a news article is crawled, then the normalized record contains all Base fields, all Metadata fields, and the News source-specific fields
- Given a model vendor blog post is crawled, then the normalized record contains all Base fields, all Metadata fields, and the Model Updates source-specific fields
- Given crawled data is missing a non-required field (e.g., no author), then the system sets it to null and logs a warning

### FR-009: Embedding Generation

**Priority**: Must
**EARS**: The system shall generate vector embeddings for all stored content using the configured embedding service (see IFR-007).
**Acceptance Criteria**:
- Given a new content entry is stored after normalization, when embedding generation runs, then the system calls the configured embedding service with the content's title + summary + content text and stores the resulting vector
- Given the embedding service is temporarily unavailable, when embedding generation fails, then the system marks the entry as "embedding_pending" and retries in the next pipeline run
- Given an entry already has an embedding, when the pipeline runs, then the system skips embedding generation for that entry

### FR-010: Semantic Search Engine

**Priority**: Must
**EARS**: When semantic search is requested (by FR-001), the system shall retrieve results using cosine similarity search on stored embeddings.
**Acceptance Criteria**:
- Given a query text, when FR-001 invokes semantic search, then the system generates an embedding for the query text using the configured embedding service (see IFR-007) and performs a cosine similarity search against stored embeddings
- Given the query embedding is generated, when search executes, then results are returned in descending order of cosine similarity
- Given the embedding service is unavailable for query embedding, then the system returns an error response indicating "embedding service unavailable"

### FR-011: AI-Powered Browser Adapter

<!-- Wave 2: Added 2026-04-07 — AI + Browser Automation for robust content extraction -->

**Priority**: Should
**EARS**: When a data source requires JavaScript rendering or has unstable HTML structure, the system shall use an AI-powered browser adapter that renders pages via Playwright and extracts article data via MiniMax AI API.
**Acceptance Criteria**:
- Given a source_config with `adapter_type='ai-browser'`, when PipelineService runs, then AIBrowserAdapter fetches the page using Playwright with `waitUntil: 'networkidle'`
- Given a rendered page with article content, when AIBrowserAdapter processes it, then MiniMax API returns structured JSON with title, url, summary, date, source fields
- Given MiniMax API returns rate limit error (429), when AIBrowserAdapter retries, then it uses exponential backoff (1s, 4s, 16s) up to 3 retries
- Given MiniMax API is unavailable after retries, when AIBrowserAdapter fails, then it throws an error handled by PipelineService retry policy
- Given relative URLs in extracted content, when AIBrowserAdapter parses AI response, then URLs are resolved to absolute form using the base URL

### FR-012: Default Source Configuration Seeding

<!-- Wave 2: Added 2026-04-11 — Default source_configs seeding with env-based config validation -->

**Priority**: Should
**EARS**: When the system administrator runs the database seed command (`npm run db:seed`), the system shall insert default configurations for all 11 built-in adapters into the `source_configs` table, setting `enabled=true` for adapters whose required environment variables are present and `enabled=false` with a warning log for those whose required environment variables are missing.
**Acceptance Criteria**:
- Given an empty `source_configs` table, when `npm run db:seed` is executed, then 11 records are inserted (github, github-api, hackernews, techcrunch, theverge, ars, aiera, almosthuman, qbitai, openai, ai-browser)
- Given GITHUB_TOKEN is set and MINIMAX_API_KEY is not set, when `npm run db:seed` is executed, then github-api has `enabled=true` and ai-browser has `enabled=false` with a warning log
- Given existing `source_configs` records, when `npm run db:seed` is re-executed, then the script is idempotent (upsert behavior, no duplicates)
- Given all required environment variables are present, when `npm run db:seed` is executed, then all 11 adapters have `enabled=true`
- Given seeded source_configs with at least one enabled adapter, when the Athena backend is running and a pipeline run is triggered, then at least one source fetch succeeds (`sourcesSuccess >= 1`)

### FR-013: Response Size Limiting with AI Summarization

<!-- Wave 3: Added 2026-04-12 — Limit MCP tool response size to prevent exceeding model context window -->

**Priority**: Must
**EARS (Event-driven)**: When an MCP tool response's estimated token count exceeds a configurable maximum (`MAX_RESPONSE_TOKENS`, default 4000), the system shall invoke an AI summarization service to condense the response content to fit within the limit.
**EARS (Unwanted behavior)**: If the AI summarization service is unavailable when a response exceeds the limit, the system shall fall back to field-level truncation (capping long text fields, reducing result count) and include a warning indicator.
**EARS (Ubiquitous)**: The system shall estimate token count for all MCP tool responses by dividing the JSON-serialized character count by 4.
**Acceptance Criteria**:
- Given an MCP tool response with estimated tokens ≤ MAX_RESPONSE_TOKENS (default 4000), when the response is serialized, then it is returned as-is without modification
- Given an MCP tool response with estimated tokens > MAX_RESPONSE_TOKENS, when the response is processed, then the system invokes the AI summarization service to produce a condensed version fitting within the limit
- Given a successfully summarized response, when returned to the Agent, then it includes metadata `{ _summarized: true, originalTokenEstimate: N, summarizedTokenEstimate: M, itemsRemoved: K }`
- Given the AI summarization service is unavailable, when a response exceeds the limit, then the system truncates long text fields (summary capped at 100 chars, description at 50 chars) and reduces result count to fit within the limit, including `{ _truncated: true, _fallback: "truncation" }`
- Given MAX_RESPONSE_TOKENS=8000 is configured via environment variable, when a response of ~6000 tokens is processed, then it is returned as-is
- Given the `search_context` tool returns 50 results totaling ~12000 tokens, when MAX_RESPONSE_TOKENS=4000, then the summarized response fits within ~4000 estimated tokens
- Given MAX_RESPONSE_TOKENS=0 or unset, when the system starts, then no response size limiting is applied (unlimited)

---

### 4.1 Process Flows

#### Flow: Daily Data Pipeline

```mermaid
flowchart TD
    A(["Start: Scheduled Trigger (daily)"]) --> B[Fetch Next Data Source]
    B --> C{Fetch Success?}

    C -- NO --> D{Retry Count < 3?}
    D -- YES --> E[Wait: Exponential Backoff]
    E --> B
    D -- NO --> F[Log Error & Skip Source]

    C -- YES --> G[Normalize Data to Unified Schema]

    G --> H{Duplicate URL?}
    H -- YES --> I[Log & Skip]
    H -- NO --> J[Store Raw Data]

    J --> K{Content Similar > Threshold?}
    K -- YES --> L[Log & Discard Duplicate]
    K -- NO --> M[Generate Embedding via Tongyi API]

    M --> N{Embedding Success?}
    N -- NO --> O[Mark as embedding_pending]
    N -- YES --> P[Store Structured Data + Embedding in pgvector]

    F --> Q{More Sources?}
    I --> Q
    L --> Q
    O --> Q
    P --> Q

    Q -- YES --> B
    Q -- NO --> R[Log Pipeline Summary]
    R --> S(["End: Data Updated"])
```

#### Flow: Query Execution (search_context)

```mermaid
flowchart TD
    A(["Start: Agent calls search_context"]) --> B[Parse Query Parameters]
    B --> BA{Valid Parameters?}
    BA -- NO --> BB[Return MCP Error: invalid parameter]
    BA -- YES --> C[Generate Query Embedding via Embedding Service]
    C --> D{Embedding Success?}

    D -- NO --> E[Return Error: embedding service unavailable]
    D -- YES --> F[Cosine Similarity Search on Stored Embeddings]

    F --> G[Apply Pagination: offset + limit]
    G --> H[Return Results as Structured JSON]

    BB --> I(["End"])
    E --> I
    H --> I
```

#### Flow: Trending Query (get_trending)

```mermaid
flowchart TD
    A(["Start: Agent calls get_trending"]) --> B{Valid Parameters?}
    B -- NO --> C[Return MCP Error: invalid parameter]
    B -- YES --> D[Query Repositories Ordered by Weekly Star Growth]
    D --> E{Data Exists?}
    E -- NO --> F["Return Empty List []"]
    E -- YES --> G[Apply Pagination: offset + limit]
    G --> H[Return Results with name, stars, growth, topics]
    C --> I(["End"])
    F --> I
    H --> I
```

#### Flow: News Query (get_news)

```mermaid
flowchart TD
    A(["Start: Agent calls get_news"]) --> B{Valid Parameters?}
    B -- NO --> Z[Return MCP Error: invalid parameter]

    B -- YES --> C{type = model_updates?}
    C -- YES --> D[Filter: source IN model vendor blogs]
    C -- NO --> E[Filter: all news sources]

    D --> F{source param provided?}
    E --> F

    F -- YES --> G{Source known?}
    G -- NO --> Z
    G -- YES --> H[Additional Filter by source name]
    F -- NO --> I[No additional filter]

    H --> J[Sort by date descending & Apply Pagination]
    I --> J

    J --> K{Results found?}
    K -- NO --> L["Return Empty List []"]
    K -- YES --> M[Return Structured Results]

    Z --> N(["End"])
    L --> N
    M --> N
```

---

## 5. Non-Functional Requirements

| ID | Category (ISO 25010) | Requirement | Measurable Criterion | Measurement Method |
|----|---------------------|-------------|---------------------|-------------------|
| NFR-001 | Reliability | Content-level deduplication accuracy | Accuracy ≥ 95% (false positive rate ≤ 5%) | Manual review of 100 randomly sampled deduplication decisions per month |
| NFR-002 | Portability | Data source extensibility via configuration | Adding a new data source requires only configuration file changes, no code changes | Verify by adding a test data source with config-only changes |
| NFR-003 | Maintainability | Module independence | Collection, processing, and query modules are independently deployable and testable | Each module has its own test suite and can be tested in isolation |
| NFR-004 | Maintainability | Structured logging | All system components output JSON-formatted structured logs | Log output validation in integration tests |
| NFR-005 | Reliability | Health check endpoint | System exposes `/health` endpoint returning system status | HTTP GET `/health` returns 200 with component status JSON |
| NFR-006 | Performance | Summarization latency | AI summarization adds ≤ 10 seconds per response | Measure end-to-end latency from tool response to summarized response |

---

## 6. Interface Requirements

| ID | External System | Direction | Protocol | Data Format |
|----|----------------|-----------|----------|-------------|
| IFR-001 | OpenClaw Agent | Inbound | MCP over HTTP SSE | JSON (MCP tool call/response) |
| IFR-002 | GitHub API | Outbound | REST/HTTPS | JSON |
| IFR-003 | GitHub Trending Page | Outbound | HTTPS (HTML scraping) | HTML → parsed JSON |
| IFR-004 | Tech News Sites (HackerNews, TechCrunch, The Verge, Ars Technica) | Outbound | HTTPS (HTML scraping) | HTML → parsed JSON |
| IFR-005 | Chinese AI News Sites (aiera.com.cn, almosthuman.cn, qbitai.com) | Outbound | HTTPS (HTML scraping) | HTML → parsed JSON |
| IFR-006 | Model Vendor Blogs (OpenAI, Anthropic, Google, Meta) | Outbound | HTTPS (HTML scraping / RSS) | HTML/XML → parsed JSON |
| IFR-007 | Alibaba Tongyi DashScope API | Outbound | REST/HTTPS | JSON (embedding request/response) |
| IFR-008 | PostgreSQL + pgvector | Internal | PostgreSQL wire protocol | SQL + vector operations |
| IFR-009 | MiniMax AI API | Outbound | REST/HTTPS | JSON (chat completion for content extraction) |
| IFR-010 | MiniMax AI API (Summarization) | Outbound | REST/HTTPS | JSON (chat completion for response summarization) |

---

## 7. Constraints

| ID | Constraint | Rationale |
|----|-----------|-----------|
| CON-001 | No UI | System is consumed only by OpenClaw Agent via MCP |
| CON-002 | No real-time crawling | Data is collected on a daily schedule only |
| CON-003 | MCP protocol compatible (HTTP SSE transport) | Must conform to MCP specification for Agent interoperability |
| CON-004 | MCP tool count ≤ 10 | Avoid model tool selection confusion; current design uses 3 tools |
| CON-005 | TypeScript technology stack | Project language decision |
| CON-006 | PostgreSQL + pgvector for data storage | Storage technology decision |
| CON-007 | Deployment via Docker and direct-run | Must support both deployment methods |

---

## 8. Assumptions & Dependencies

| ID | Assumption | Impact if Invalid |
|----|-----------|------------------|
| ASM-001 | Target website HTML structures remain stable | Crawlers will break; requires adapter updates |
| ASM-002 | GitHub API, news sites, and model vendor blogs are accessible from deployment environment | Data collection will fail for inaccessible sources |
| ASM-003 | Crawled content is parseable into structured text | Normalization will produce incomplete records |
| ASM-004 | Alibaba Tongyi DashScope embedding API is available and accessible | Embedding generation and semantic search will be unavailable |
| ASM-005 | PostgreSQL with pgvector extension is available in deployment environment | System cannot store or query vector embeddings |

---

## 9. Acceptance Criteria Summary

| Requirement | Pass/Fail Criteria |
|-------------|-------------------|
| FR-001 | `search_context` returns semantically ranked results; empty list for no matches; pagination works; invalid params return MCP error |
| FR-002 | `get_trending` returns repos ranked by weekly star growth; contains all required fields; invalid params return MCP error |
| FR-002a | Daily star counts are recorded; weekly growth is calculable; partial history uses available data |
| FR-002b | Repositories include GitHub topic labels as categories |
| FR-003 | `get_news` returns date-sorted news; source filter works; pagination works; invalid params/source return MCP error |
| FR-004 | `get_news(type="model_updates")` returns model vendor blog entries only; unknown vendor/type returns MCP error |
| FR-005 | Daily crawl executes at configured time; retries 3x with exponential backoff; skips failed sources |
| FR-006 | Duplicate URLs are not re-stored |
| FR-007 | Content above similarity threshold is deduplicated; threshold is configurable |
| FR-008 | All data normalized to unified schema with base + metadata + source-specific fields |
| FR-009 | Embeddings generated via Tongyi API; pending entries retried next run |
| FR-010 | Cosine similarity search returns ordered results; error on API unavailability |
| FR-011 | AI Browser Adapter renders JS pages with Playwright; extracts articles via MiniMax API; retries on rate limit |
| FR-012 | Seed script inserts 11 default adapter configs; env-var validation controls enabled status; idempotent upsert |
| FR-013 | Responses within token limit returned as-is; oversized responses summarized via AI; fallback truncation when AI unavailable; metadata indicates processing applied |
| NFR-001 | Deduplication accuracy ≥ 95% on sampled review |
| NFR-002 | New data source addable with config-only changes |
| NFR-003 | Modules independently testable |
| NFR-004 | All logs are JSON structured |
| NFR-005 | `/health` endpoint returns 200 with status |
| NFR-006 | AI summarization adds ≤ 10 seconds latency per response |

---

## 10. Traceability Matrix

| Requirement ID | Source (stakeholder need) | Verification Method |
|---------------|-------------------------|-------------------|
| FR-001 | Agent needs unified cross-source data search | Automated integration test |
| FR-002 | Agent needs to discover trending GitHub projects | Automated integration test |
| FR-002a | Supports FR-002 growth rate calculation | Unit test on time-series storage |
| FR-002b | Supports FR-002 category classification | Unit test on topic extraction |
| FR-003 | Agent needs latest tech news | Automated integration test |
| FR-004 | Agent needs AI model release updates | Automated integration test |
| FR-005 | System must keep data fresh daily | Scheduled job verification test |
| FR-006 | Prevent storage waste from duplicate URLs | Unit test with duplicate URL input |
| FR-007 | Prevent near-duplicate content pollution | Unit test with similar content pairs |
| FR-008 | Consistent data format across sources | Unit test per source adapter normalization |
| FR-009 | Enable semantic search capability | Integration test with Tongyi API mock |
| FR-010 | Core search engine for FR-001 | Integration test with pgvector |
| FR-011 | Robust content extraction for dynamic sites | Integration test with Playwright + MiniMax API mock |
| FR-012 | Operational bootstrap for default data sources | Integration test: seed → verify source_configs rows + enabled status |
| FR-013 | Prevent oversized MCP responses from exceeding model context window | Unit + integration test: token estimation, summarization, fallback truncation |
| NFR-001 | Data quality for Agent consumption | Periodic manual review |
| NFR-002 | Future data source expansion | Configuration-only addition test |
| NFR-003 | Independent development and testing | Module isolation test |
| NFR-004 | Debugging and monitoring capability | Log format validation test |
| NFR-005 | Operational monitoring | HTTP health check test |
| NFR-006 | Summarization performance | Latency measurement in integration test |

---

## 11. Open Questions

None — all questions resolved during elicitation.
