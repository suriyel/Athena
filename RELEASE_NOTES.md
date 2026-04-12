# Release Notes — Athena

## [Unreleased]

### System Testing Complete (v5 — 40 features)
- **ST Verdict**: Conditional-Go ✓
- **Test Coverage**: 991 tests, 990 passed (1 network flaky), 11 skipped
- **Line Coverage**: 96.82% (threshold: 90%)
- **Branch Coverage**: 95.64% (threshold: 80%)
- **Mutation Score**: 81.44% (threshold: 80%)
- **Features**: 40/40 passing
- **ST Report**: docs/plans/2026-04-12-st-report-v5.md
- **D1 Fix**: ResponseSizeLimiter wired into MCP tool pipeline — all 7 tools now apply size limiting
- **Cross-Feature Integration**: 12 tests across 6 boundaries with real DB + 3 smoke tests
- **E2E Live Server**: 13 scenarios verified, core flows pass
- **Exploratory Testing**: 5 charters — 1 Major defect found and fixed
- **Defects**: 1 Major (fixed), 2 Minor documented

### Usage Examples
- New scenario `examples/scenarios/08-response-size-management.ts` — MCP client workflow with response size detection and adaptive pagination
- New example `examples/40-response-size-limiting.ts` — ResponseSizeLimiter API demonstration

### Fixed
- **D1**: Wired ResponseSizeLimiter into MCP tool handlers — FR-013 response size limiting now active for all tools (was implemented but not integrated)

### Added
- **FR-013: Response Size Limiting with AI Summarization** — MCP tool responses that exceed a configurable token limit (default 4000) are automatically summarized via MiniMax AI API. Falls back to field-level truncation when AI is unavailable. Metadata fields (`_summarized`, `_truncated`) indicate when processing was applied. Configurable via `MAX_RESPONSE_TOKENS` env var.
- **NFR-006: Summarization Performance** — AI summarization adds ≤ 10 seconds latency per response.
- **IFR-010: MiniMax Summarization Interface** — Reuses MiniMax AI API for response summarization tasks.

## [2.0.0] - 2026-04-12

### System Testing Complete (v4 — re-verification)
- **ST Verdict**: Go ✓
- **Test Coverage**: 920 tests run, 920 passed (100% excl. 11 skipped)
- **Line Coverage**: 96.74% (threshold: 90%)
- **Branch Coverage**: 95.75% (threshold: 80%)
- **Mutation Score**: 81.43% (threshold: 80%)
- **Features**: 39/39 passing
- **ST Report**: docs/plans/2026-04-12-st-report-v4.md
- **Cross-Feature Integration**: 15 tests across 6 boundaries with real DB + 3 smoke tests
- **Full-Pipeline Smoke**: 3 tests (crawl→store→query, semantic search, trending)
- **E2E Live Server**: 8 scenarios verified against running MCP server
- **Exploratory Testing**: 5 charters (error injection, boundaries, adapters, config, data integrity)
- **Defects**: 2 Major (fixed), 10 Minor documented

### Fixed
- **E1**: Added MAX_LIMIT=1000 to ParameterValidator — prevents unbounded DB queries via MCP tools
- **E3**: Fixed `get_trending` total count to return true total (was returning page size) — enables correct pagination
- **D3**: Fixed ST integration test isolation — sparse orthogonal embeddings prevent semantic dedup collisions with production data

### System Testing Complete (v3 — re-verification)
- **ST Verdict**: Go ✓
- **Test Coverage**: 982 tests run, 982 passed (99.99% excl. 11 skipped)
- **Line Coverage**: 96.74% (threshold: 90%)
- **Branch Coverage**: 95.75% (threshold: 80%)
- **Mutation Score**: 82.21% (threshold: 80%)
- **Features**: 39/39 passing
- **ST Report**: docs/plans/2026-04-12-st-report.md
- **Cross-Feature Integration**: 15 tests across 6 boundaries with real DB + 3 smoke tests
- **Full-Pipeline Smoke**: 3 tests (crawl→store→query, semantic search, trending)
- **E2E Live Server**: 8 scenarios verified against running MCP server
- **Defects**: 4 Minor (0 Critical/Major — 2 spec divergences, 1 deferred, 1 documented)

### Added
- **FR-011**: AI-Powered Browser Adapter (Wave 1) — Playwright-based adapter with MiniMax AI API for semantic content extraction from JavaScript-rendered pages
  - networkidle wait strategy, exponential backoff retry (3x), relative URL resolution
- **FR-012**: Default source config seeding (Wave 2) — `npm run db:seed` inserts configurations for all 11 built-in adapters into `source_configs` table with env-var validation
  - Adapters requiring API keys (github-api, ai-browser) are disabled with warning if key is missing
  - Idempotent upsert behavior for re-runs

### Usage Examples
- 7 scenario-based examples in `examples/scenarios/`:
  - 01-mcp-client-quickstart.ts — MCP client setup and tool calls
  - 02-semantic-search-deep-dive.ts — Advanced search with pagination
  - 03-trending-analysis.ts — GitHub trending with growth patterns
  - 04-news-and-model-updates.ts — News monitoring with filters
  - 05-custom-data-source-integration.ts — Custom adapter integration
  - 06-seed-and-discover.ts — Full bootstrap: seed → verify → query
  - 07-ai-browser-intelligent-extraction.ts — AI browser extraction scenarios

### Fixed
- Fixed `seed-cli.ts` to use `logger.error` instead of `console.error` (NFR-004 compliance)

## [1.0.0] - 2026-04-07

### System Testing Complete
- **ST Verdict**: Go ✓
- **Test Coverage**: 1,676 tests run, 1,674 passed (99.88%)
- **Line Coverage**: 91.83% (threshold: 90%)
- **Branch Coverage**: 94.62% (threshold: 80%)
- **Features**: 37/37 passing
- **ST Report**: docs/plans/2026-04-06-st-report.md

### Usage Examples
- 5 scenario-based examples added to `examples/scenarios/`:
  - 01-mcp-client-quickstart.ts — MCP client setup and tool calls
  - 02-semantic-search-deep-dive.ts — Advanced search with pagination
  - 03-trending-analysis.ts — GitHub trending with growth patterns
  - 04-news-and-model-updates.ts — News monitoring with filters
  - 05-custom-data-source-integration.ts — Custom adapter integration

## [Unreleased]

### Added
- Feature #33: Health check endpoint — GET /health returns JSON with overall status ('ok'/'degraded'), per-component status (db/embedding), and uptime; always returns HTTP 200 so container probes distinguish alive-but-degraded from dead
- Initial project scaffold
- Feature #1: Project skeleton + build config (TypeScript, vitest, stryker, 3-layer directory structure)
- Feature #2: DB schema + Drizzle migration (contents, star_history, source_configs, pipeline_runs tables with pgvector support)
- Feature #3: Config module (dotenv-based config with DATABASE_URL validation, sensible defaults, NaN fallback)
- Feature #4: Logger module (pino-based JSON structured logging, configurable LOG_LEVEL)
- Feature #5: ContentRepository (CRUD + vector search — insert, findByUrl, semanticSearch with pgvector cosine, findBySource, findNews with model_updates filter, countByQuery)
- Feature #6: TrendingRepository (star time-series — recordStarCount with upsert, getGrowth with sliding window, findTrending with CTE-based weekly growth ranking)
- Feature #7: EmbeddingService (DashScope API — generateEmbedding, generateBatchEmbeddings, isAvailable with 429 retry, exponential backoff, batch chunking)
- Feature #8: SourceAdapter interface + Registry (SourceAdapter interface with RawItem contract, SourceAdapterRegistry with config-driven getEnabledAdapters, SourceConfigRepository for source_configs table)
- Feature #9: Data normalization (normalizeItem pure function — github/news/model_vendor source types, source-specific field extraction, graceful missing-field defaults with warnings)
- Feature #10: URL deduplication (UrlDeduplicationService — checkDuplicate + processItem, skips duplicate URLs with logging, delegates to ContentRepository.findByUrl)
- Feature #11: Semantic deduplication (SemanticDeduplicationService — checkSemantic with configurable cosine similarity threshold, delegates to ContentRepository.semanticSearch)
- Feature #12: PipelineService (daily data collection pipeline — RetryPolicy with 3x exponential backoff factor 4, CronScheduler with node-cron, PipelineService orchestrating adapters → normalize → URL dedup → embed → semantic dedup → store, pipeline_runs tracking)
- Feature #13: GitHubTrendingAdapter
- Feature #14: GitHubApiAdapter (GitHub REST API v3 — fetch repo details with stars, forks, open_issues, topics; optional token auth with unauthenticated fallback) (scrapes github.com/trending with cheerio, extracts owner/repo, description, stars, language, todayStars as RawItem[])
- Feature #15: MCP Server setup (Express + MCP SDK Streamable HTTP transport — POST/GET/DELETE /mcp routes, session management with per-session StreamableHTTPServerTransport, McpServer instance for tool registration)
- Feature #16: Parameter validation (ParameterValidator — validatePagination, validateQuery, validateSource, validateType with descriptive error messages matching SRS)
- Feature #17: QueryService + semantic search (FR-001, FR-010 — searchContext generates query embedding via EmbeddingService, performs cosine similarity search via ContentRepository, returns ranked SearchResultItem[] with total count)
- Feature #18: get_trending MCP tool (FR-002 — QueryService.getTrending enriches TrendingRepository data with ContentRepository content details, createGetTrendingHandler with default limit=10/offset=0, param validation, URL-based name fallback)
- Feature #19: get_news MCP tool (FR-003, FR-004 — createGetNewsHandler with type/source/limit/offset params, QueryService.getNews mapping ContentItem to NewsItem, ContentRepository.countNews for total, ParameterValidator for source/type enum validation)
- Feature #20: HackerNewsAdapter (scrapes news.ycombinator.com front page using cheerio, extracts stories with title, URL, site domain, score, commentCount as RawItem[], injectable fetch for testability)
- Feature #21: TechCrunchAdapter (CSS-selector-driven adapter following GenericBlogAdapter pattern, configurable article/title/content/author/date selectors, config header merging, relative URL resolution)
- Feature #22: TheVergeAdapter (scrapes The Verge AI/tech section using cheerio with CSS selectors from config, follows GenericBlogAdapter pattern, injectable fetch, relative URL resolution)
- Feature #23: ArsAdapter (scrapes Ars Technica AI section using cheerio with CSS selectors from config, follows GenericBlogAdapter pattern, injectable fetch, relative URL resolution)
- Feature #24: AieraAdapter (scrapes aiera.com.cn Chinese AI news using cheerio with CSS selectors from config, follows GenericBlogAdapter pattern)
- Feature #25: AlmostHumanAdapter (scrapes almosthuman.cn Chinese AI news using cheerio with CSS selectors from config, follows GenericBlogAdapter pattern)
- Feature #26: QbitaiAdapter (scrapes qbitai.com 量子位 Chinese AI news using cheerio with CSS selectors from config, follows GenericBlogAdapter pattern)
- Feature #27: OpenAIBlogAdapter (scrapes OpenAI blog for model release announcements using cheerio, type model_vendor for FR-004, enriches metadata with model_name detection and release_type classification)
- Feature #28: AnthropicBlogAdapter (scrapes Anthropic blog for model release announcements using cheerio, type model_vendor, detects Claude model variants and release types)
- Feature #29: GoogleAIBlogAdapter (scrapes Google AI Blog for model release announcements using cheerio, type model_vendor, detects Gemini/PaLM/Gemma/Bard model families and release types)
- Feature #30: MetaAIBlogAdapter (scrapes ai.meta.com/blog for model release announcements using cheerio, type model_vendor, detects Llama 4/3.x/2, Code Llama, SAM 2, Imagine model families and release types)
- Feature #31: Star time-series (FR-002a) — PipelineService now injects TrendingRepository and calls recordStarCount() for each GitHub adapter item after normalization, recording daily star counts in star_history regardless of dedup outcome; enables weekly growth rate calculation for get_trending MCP tool
- Feature #32: Trending classification (FR-002b) — normalizeItem now maps metadata.topics to NormalizedItem.tags for github source items; GitHub topic labels (e.g. "machine-learning", "python") are stored in contents.tags and returned as topics: string[] in get_trending MCP results
- Feature #33: Health check endpoint (NFR-005) — GET /health returns JSON with overall status ('ok'/'degraded'), per-component status (db/embedding), and uptime; always returns HTTP 200 so container probes distinguish alive-but-degraded from dead
- Feature #34: Docker deployment (CON-007) — Multi-stage Dockerfile optimizes image size (excludes src/, devDeps from runtime); docker-compose.yml orchestrates app + PostgreSQL with healthcheck and volume persistence; .dockerignore excludes unnecessary files while preserving package-lock.json
- Feature #35: Structured JSON logging (NFR-004) — All system components (MCP server, query service, pipeline, adapters, repositories) output JSON-formatted structured logs via pino with required fields (timestamp, level, msg); zero console.log usage in production code; supports configurable LOG_LEVEL for debugging and monitoring
- Feature #36: Module independence (NFR-003) — Verified that all three architectural layers (MCP Server, Business, Data) can be tested in isolation with their own test suites; adapters: 324 tests, services: 170 tests, server: 78 tests, repositories: 63 tests all pass independently with mocked dependencies
- Feature #37: Data source extensibility (NFR-002) — Verified that new data sources can be added with only (1) a new adapter class implementing SourceAdapter interface and (2) a source_configs database row; no changes to PipelineService or QueryService code required
- Feature #38: AI Browser Adapter (FR-011) — Playwright-based adapter for JavaScript-rendered pages; uses MiniMax AI API for semantic content extraction; supports networkidle wait strategy, optional waitForSelector/waitForTimeout, content truncation (30KB), exponential backoff retry (3x, 500ms base delay), and relative URL resolution

### Changed
- (none yet)

### Fixed
- (none yet)

---

_Format: [Keep a Changelog](https://keepachangelog.com/) — Updated after every git commit._
