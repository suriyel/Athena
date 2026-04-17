# Athena

MCP-based data aggregation service for OpenClaw Agent. Crawls, normalizes, deduplicates, and stores AI/tech content into PostgreSQL with vector search, exposed via MCP tools and REST endpoints.

## Quick Start

```bash
cp .env.example .env   # edit with your keys and proxy settings
docker compose up -d
```

> **部署前必做：** 确认代理 IP 和端口。运行以下命令查看宿主机代理服务监听的地址和端口：
> ```bash
> ss -tlnp | grep -E '(clash|v2ray|xray|sing|mihomo|10808|10809|7890)'
> ```
> 然后在 `.env` 和 `docker-compose.yml` 中更新对应的 proxy 地址。详见下方 [Proxy Settings](#proxy-settings)。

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

Athena 依赖宿主机代理访问境外网站（GitHub、arXiv 等）。部署前必须确认代理地址正确。

**第一步 — 查找代理服务实际监听的 IP 和端口：**

```bash
# 方法 1：查看代理进程监听端口
ss -tlnp | grep -E '(clash|v2ray|xray|sing-box|mihomo)'

# 方法 2：常见端口逐一测试
for port in 10808 10809 7890 7891; do
  code=$(curl -x http://127.0.0.1:$port -m 3 -s -o /dev/null -w "%{http_code}" https://github.com 2>/dev/null)
  echo "127.0.0.1:$port -> HTTP $code"
done
```

**第二步 — 更新配置：**

| Variable | Default | Description |
|----------|---------|-------------|
| `HTTPS_PROXY` | — | `.env` 中设置，本地开发用。格式：`http://127.0.0.1:<port>` |
| `HTTP_PROXY` | — | Docker compose 自动注入，容器内用。格式：`http://172.17.0.1:<port>` |
| `HTTP_PROXY_URL` | `http://host.docker.internal:10808` | proxy-fetch 出站请求代理（容器内） |
| `PROXY_SERVER` | `http://172.17.0.1:10808` | Playwright / AI Browser 代理 |
| `MINIMAX_PROXY` | 同 `PROXY_SERVER` | MiniMax API 调用代理覆盖 |

- **本地开发**：编辑 `.env`，设 `HTTPS_PROXY=http://127.0.0.1:<port>`
- **Docker 部署**：编辑 `docker-compose.yml` 的 `environment` 段，将 `172.17.0.1:<port>` 改为实际端口

> 示例 — 代理监听在 `10809` 端口：
> ```yaml
> # docker-compose.yml
> HTTPS_PROXY: http://172.17.0.1:10809
> HTTP_PROXY: http://172.17.0.1:10809
> ```

### Runtime Paths

| Variable | Default | Description |
|----------|---------|-------------|
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` | `/usr/bin/chromium-browser` | Chromium binary path. 本地运行需设为 `/usr/bin/google-chrome` 或实际路径 |

## Docker Deployment

`docker-compose.yml` 定义两个服务：

- **app** — Athena 服务（端口 3000），通过 `environment` 从宿主机注入环境变量
- **db** — PostgreSQL 16 + pgvector（端口 5432），数据持久化到 `pgdata` volume

部署步骤：

```bash
# 1. 查看代理端口（替换下面的 10808 为实际端口）
ss -tlnp | grep -E '(clash|v2ray|xray|sing-box|mihomo)'

# 2. 创建配置
cp .env.example .env
# 编辑 .env，填入 API key 并设置 HTTPS_PROXY=http://127.0.0.1:<port>

# 3. 如果代理端口不是 10808，同步修改 docker-compose.yml 中的端口
#    将 172.17.0.1:10808 改为 172.17.0.1:<实际端口>

# 4. 启动
docker compose up -d
```

API Key **不会**打入镜像，必须通过 `.env` 文件或环境变量注入。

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
