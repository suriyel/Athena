# Athena — Scenario-Based Examples

Usage examples for external developers and AI Code Agents. These demonstrate realistic usage workflows for consuming Athena via MCP (Model Context Protocol).

## Prerequisites

- Node.js >= 20
- TypeScript 5.x
- Running Athena server: `npm run dev` or `npm start`
- Environment: DATABASE_URL, DASHSCOPE_API_KEY configured
- MCP SDK: @modelcontextprotocol/sdk ^1.12.0

## Examples

| # | Scenario | File | How to run |
|---|---------|------|------------|
| 1 | MCP Client Quickstart | [01-mcp-client-quickstart.ts](01-mcp-client-quickstart.ts) | `npx tsx examples/scenarios/01-mcp-client-quickstart.ts` |
| 2 | Semantic Search Deep Dive | [02-semantic-search-deep-dive.ts](02-semantic-search-deep-dive.ts) | `npx tsx examples/scenarios/02-semantic-search-deep-dive.ts` |
| 3 | Trending Analysis | [03-trending-analysis.ts](03-trending-analysis.ts) | `npx tsx examples/scenarios/03-trending-analysis.ts` |
| 4 | News and Model Updates Monitoring | [04-news-and-model-updates.ts](04-news-and-model-updates.ts) | `npx tsx examples/scenarios/04-news-and-model-updates.ts` |
| 5 | Custom Data Source Integration | [05-custom-data-source-integration.ts](05-custom-data-source-integration.ts) | `npx tsx examples/scenarios/05-custom-data-source-integration.ts` |
| 6 | Seed and Discover — Bootstrap to Search | [06-seed-and-discover.ts](06-seed-and-discover.ts) | `npx tsx examples/scenarios/06-seed-and-discover.ts` |
| 7 | AI Browser — Intelligent Content Extraction | [07-ai-browser-intelligent-extraction.ts](07-ai-browser-intelligent-extraction.ts) | `npx tsx examples/scenarios/07-ai-browser-intelligent-extraction.ts` |

---

## Tool Reference

| Tool | Input Schema | Description |
|------|------|-------------|
| `search_context` | `query: string` (required, non-empty)<br>`limit?: number` (Default: 10, positive)<br>`offset?: number` (Default: 0, non-negative) | Semantic search across all collected data. Returns results ranked by cosine similarity. |
| `get_trending` | `limit?: number` (Default: 10, positive)<br>`offset?: number` (Default: 0, non-negative) | GitHub trending repositories by weekly star growth. |
| `get_news` | `type?: "all" or "model_updates"` (Default: "all")<br>`source?: string` (Optional, Filter by source)<br>`limit?: number` (Default: 10, positive)<br>`offset?: number` (Default: 0, non-negative) | Tech news and AI model vendor updates. |

---

## Architecture Overview

Athena is a modular monolith with three layers:
- **MCP Server Layer** - Express HTTP server, MCP tools, health check
- **Business Layer** - QueryService, PipelineService, EmbeddingService
- **Data Layer** - ContentRepository, TrendingRepository, SourceAdapterRegistry

- **MCP Client** → `search_context`, `get_trending`, `get_news`
- **Embedding Service** → Tongyi DashScope API
- **PostgreSQL** → pgvector similarity search

- **Source Adapters** → GitHub, News sites, Model Vendor Blogs

