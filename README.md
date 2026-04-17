# Athena

MCP-based data aggregation service for OpenClaw Agent. Crawls, normalizes, deduplicates, and stores AI/tech content into PostgreSQL with vector search, exposed via MCP tools and REST endpoints.

## Quick Start

```bash
cp .env.example .env   # edit with your keys
docker compose up -d
```

## Environment Variables

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `DATABASE_URL` | Yes | — | PostgreSQL connection string (`postgresql://user:pass@host:5432/athena`) |
| `DASHSCOPE_API_KEY` | Yes | — | Alibaba Tongyi embedding API key ([获取](https://dashscope.console.aliyun.com/)) |
| `MINIMAX_API_KEY` | No | — | MiniMax AI key for AIBrowser adapter ([获取](https://www.minimaxi.com/)). 未设置则 AI Browser adapter 禁用 |
| `GITHUB_TOKEN` | No | — | GitHub PAT for higher API rate limits. 未设置则 GitHub API adapter 禁用 |
| `PORT` | No | `3000` | HTTP server port |
| `LOG_LEVEL` | No | `info` | pino log level (`trace`/`debug`/`info`/`warn`/`error`/`fatal`) |
| `CRON_SCHEDULE` | No | `0 2 * * *` | Daily crawl cron (UTC) |
| `DEDUP_THRESHOLD` | No | `0.85` | Cosine similarity threshold for semantic dedup |

### Proxy Settings

| Variable | Default | Description |
|----------|---------|-------------|
| `HTTP_PROXY_URL` | `http://host.docker.internal:10808` | HTTP proxy for general fetch |
| `PROXY_SERVER` | `http://172.17.0.1:10808` | Proxy for Playwright browser |
| `MINIMAX_PROXY` | falls back to `PROXY_SERVER` | Proxy override for MiniMax API calls |
| `HTTPS_PROXY` / `HTTP_PROXY` | — | Docker compose 注入的代理（指向 `172.17.0.1:10808`） |

### Runtime Paths

| Variable | Default | Description |
|----------|---------|-------------|
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | `/usr/bin/chromium-browser` | Chromium binary path. 本地运行需设为 `/usr/bin/google-chrome` 或实际路径 |

## Docker Deployment

`docker-compose.yml` 定义两个服务：

- **app** — Athena 服务（端口 3000），通过 `environment` 从宿主机注入环境变量
- **db** — PostgreSQL 16 + pgvector（端口 5432），数据持久化到 `pgdata` volume

API Key **不会**打入镜像，需通过以下方式注入：

```bash
# 方式 1：.env 文件（与 docker-compose.yml 同目录）
cp .env.example .env
# 编辑 .env 填入 key，然后：
docker compose up -d

# 方式 2：命令行 export
export MINIMAX_API_KEY=sk-cp-xxx DASHSCOPE_API_KEY=sk-xxx
docker compose up -d
```

## Local Development

```bash
# 安装依赖
npm ci

# 数据库初始化（需要本地 PostgreSQL + pgvector）
npm run db:push    # 同步 schema
npm run db:seed    # 写入默认 source configs

# 启动
npm run dev        # tsx 热重载
# 或
npm run build && npm start
```

## API Endpoints

| Endpoint | Method | Description |
|----------|--------|-------------|
| `/health` | GET | Health check（DB + embedding 状态） |
| `/mcp` | POST | MCP Streamable HTTP transport |
| `/api/pipeline/run` | POST | 手动触发爬取 pipeline |
| `/api/news` | GET | 查询新闻（参数：`type`, `source`, `limit`, `offset`） |

## Tech Stack

Node.js 20 / TypeScript / Express 5 / MCP SDK / Drizzle ORM / PostgreSQL 16 + pgvector / Playwright / pino
