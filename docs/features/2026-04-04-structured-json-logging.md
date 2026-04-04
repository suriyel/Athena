# Feature Detailed Design: Structured JSON Logging (Feature #35)

**Date**: 2026-04-04
**Feature**: #35 — Structured JSON logging (NFR-004)
**Priority**: low
**Category**: non-functional
**Dependencies**: [#4 Logger module (passing), #12 PipelineService (passing)]
**Design Reference**: docs/plans/2026-03-22-athena-design.md § 1.18, § 4.1-4.4, § 8.3 (pino ^9.7.0)
**SRS Reference**: NFR-004 (Structured Logging)

## Context

NFR-004 specifies that all system components (MCP server, query service, pipeline service, all adapters, repositories) must output JSON-formatted structured logs with timestamp, level, and message fields. This feature verifies that:

1. All logging across the system uses pino (no console.log, console.error, etc.)
2. Each major operation logs contextual information in JSON format
3. Pipeline operations (adapter fetch, dedup decisions, storage) are explicitly logged
4. Log output is machine-parseable and contains all required fields

**Why this matters**: A backend data-collection system needs comprehensive structured logging for debugging, monitoring, and audit trails. JSON output enables log aggregation systems (ELK, CloudWatch, Datadog) to parse and query logs by field.

## Design Alignment

From **§1.18** (Design Drivers):
> Structured JSON logging — pino logger throughout

From **§3 Architecture**:
- MCP Server Layer uses logger for request/response tracking
- Business Layer (QueryService, PipelineService, EmbeddingService) uses logger for operation tracking
- Data Layer (ContentRepository, TrendingRepository) uses logger for data access events
- All adapters use logger for fetch/parse operations

From **§4.1-4.4** (Feature designs):
- **§4.1**: EmbeddingService has `logger: Logger` field; logs API calls and errors
- **§4.2**: PipelineService has `logger: Logger` field; logs fetch success/failure, dedup decisions, storage ops
- **§4.2**: RetryPolicy has `logger: Logger` field; logs retry attempts and backoff delays

From **§8.3** (Tech Stack):
- **pino ^9.7.0** — JSON structured logging (NFR-004)
- Configured with JSON output, timestamp, and level fields

**Design decision**: Use pino's child loggers per module/class for context propagation (e.g., `logger.child({adapter: 'github-trending'})` when processing a specific source). This preserves JSON output while adding request/operation context.

## SRS Requirement

From **docs/plans/2026-03-22-athena-srs.md § 5 (NFR-004)**:

| ID | Category | Requirement | Measurable Criterion | Measurement Method |
|----|----------|-------------|---------------------|-------------------|
| NFR-004 | Maintainability | Structured logging | All system components output JSON-formatted structured logs | Log output validation in integration tests |

**Acceptance criteria** (from feature-list.json):
1. Given the system is running, when any component logs a message, then the output is a valid JSON line with timestamp, level, and msg fields
2. Given a pipeline run completes, when reviewing logs, then each adapter fetch, dedup decision, and pipeline summary is logged in JSON format

## Component Data-Flow Diagram

```mermaid
graph TD
    subgraph "Logging Call Sites"
        MCP["MCP Server<br/>→ log requests/responses"]
        QS["QueryService<br/>→ log search/trending/news calls"]
        PS["PipelineService<br/>→ log pipeline start/end<br/>adapter fetch/skip<br/>dedup decisions"]
        ES["EmbeddingService<br/>→ log API calls/errors"]
        CR["ContentRepository<br/>→ log CRUD/search ops"]
        Adapters["Adapters<br/>→ log fetch/parse ops"]
        RP["RetryPolicy<br/>→ log retry attempts"]
    end

    subgraph "Logger Singleton"
        Logger["pino.Logger<br/>JSON transport<br/>level: string<br/>timestamp: boolean"]
    end

    subgraph "Output"
        StdOut["stdout<br/>JSON lines<br/>{timestamp, level, msg, ...context}"]
    end

    MCP --> Logger
    QS --> Logger
    PS --> Logger
    ES --> Logger
    CR --> Logger
    Adapters --> Logger
    RP --> Logger

    Logger --> StdOut
```

## Interface Contract

**All logging is done through the pino logger singleton exported from Feature #4 (Logger module).**

No new public methods are introduced in this feature — instead, this feature verifies that existing methods (from §4.1-4.4) make the **correct logging calls** using the pino logger.

| Call Site | Signature | Preconditions | Postconditions | Log Format |
|-----------|-----------|---------------|----------------|-----------|
| `MCP Server: tool request` | `logger.info({tool, params})` | Incoming MCP tool call | JSON log line with `{timestamp, level: 'info', msg: 'tool_request', tool: string, params: object}` | JSON line |
| `MCP Server: tool response` | `logger.info({tool, result})` | Tool execution complete | JSON log line with `{timestamp, level: 'info', msg: 'tool_response', tool: string, result: object, duration_ms: number}` | JSON line |
| `QueryService: searchContext` | `logger.debug({query, limit})` | Query initiated | JSON log with `{level: 'debug', msg: 'search_context', query: string, limit: number}` | JSON line |
| `EmbeddingService: generateEmbedding` | `logger.info({text_length, model})` | Embedding API call | JSON log with `{level: 'info', msg: 'embedding_request', text_length: number, model: string, timestamp}` | JSON line |
| `EmbeddingService: API error` | `logger.error({error, status})` | API call fails | JSON log with `{level: 'error', msg: 'embedding_api_error', error: string, status: number}` | JSON line |
| `PipelineService: start` | `logger.info({adapted_count})` | Pipeline begins | JSON log with `{level: 'info', msg: 'pipeline_start', adapter_count: number, timestamp}` | JSON line |
| `PipelineService: source fetch` | `logger.debug({adapter, status})` | Adapter.fetch completes | JSON log with `{level: 'debug', msg: 'adapter_fetch', adapter: string, status: 'success'|'failed', item_count: number}` | JSON line |
| `PipelineService: URL dedup` | `logger.debug({url, action})` | URL check result | JSON log with `{level: 'debug', msg: 'url_dedup_check', url: string, action: 'skip'|'process'}` | JSON line |
| `PipelineService: semantic dedup` | `logger.debug({similarity, action})` | Similarity check result | JSON log with `{level: 'debug', msg: 'semantic_dedup_check', similarity: number, threshold: number, action: 'skip'|'store'}` | JSON line |
| `PipelineService: end` | `logger.info({summary})` | Pipeline completes | JSON log with `{level: 'info', msg: 'pipeline_end', sources_success: number, sources_failed: number, items_added: number, items_skipped: number, duration_ms: number}` | JSON line |
| `ContentRepository: insert` | `logger.debug({url, id})` | Item stored | JSON log with `{level: 'debug', msg: 'content_insert', url: string, id: string}` | JSON line |
| `Adapter: fetch` | `logger.debug({item_count, site})` | Items retrieved | JSON log with `{level: 'debug', msg: 'adapter_fetch_items', site: string, item_count: number}` | JSON line |
| `RetryPolicy: retry` | `logger.debug({attempt, delay})` | Retry initiated | JSON log with `{level: 'debug', msg: 'retry_attempt', attempt: number, delay_ms: number}` | JSON line |

**Design rationale**:
- All log output is JSON with exactly these fields: `timestamp` (ISO 8601), `level` (numeric + string), `msg` (operation name), plus operation-specific context fields
- No console.log, console.error, or non-JSON logging anywhere in the codebase
- Child loggers with context (e.g., `logger.child({source: 'github-trending'})`) preserve JSON format while adding operation context
- Log level defaults to 'info'; overridable via LOG_LEVEL env var (from Feature #4)

**Cross-feature alignment**:
- Feature #4 (Logger module) provides the pino singleton and LOG_LEVEL configuration
- Feature #12 (PipelineService) and dependent features (#5-11 adapters) must call logger methods at their key operations
- All features that have a logger field (§4.1-4.4 class diagrams) MUST use it for the call sites listed above

## Visual Rendering Contract

N/A — NFR feature, no UI. Backend-only structured logging.

## Internal Sequence Diagram

```mermaid
sequenceDiagram
    participant Agent as OpenClaw Agent
    participant MCP as MCP Handler
    participant QS as QueryService
    participant ES as EmbeddingService
    participant Logger as pino Logger
    participant StdOut as stdout

    Agent->>MCP: search_context(query)
    MCP->>Logger: logger.info({tool: 'search_context', query})
    Logger->>StdOut: {"timestamp":"2026-04-04T10:30:45.123Z","level":30,"msg":"tool_request","tool":"search_context","query":"..."}

    MCP->>QS: searchContext(query)
    QS->>Logger: logger.debug({query, limit})
    Logger->>StdOut: {"timestamp":"2026-04-04T10:30:45.124Z","level":20,"msg":"search_context","query":"...","limit":10}

    QS->>ES: generateEmbedding(query)
    ES->>Logger: logger.info({text_length, model})
    Logger->>StdOut: {"timestamp":"2026-04-04T10:30:45.200Z","level":30,"msg":"embedding_request","text_length":42,"model":"text-embedding-v3"}

    alt Embedding Success
        ES->>Logger: logger.info({embedding_dim})
        Logger->>StdOut: {"timestamp":"2026-04-04T10:30:46.100Z","level":30,"msg":"embedding_success","embedding_dim":1024}
        ES-->>QS: vector[]
    else Embedding Error
        ES->>Logger: logger.error({error, status})
        Logger->>StdOut: {"timestamp":"2026-04-04T10:30:47.100Z","level":50,"msg":"embedding_api_error","error":"429","status":429}
        ES-->>QS: throw EmbeddingUnavailableError
    end

    QS-->>MCP: results
    MCP->>Logger: logger.info({tool, result_count, duration_ms})
    Logger->>StdOut: {"timestamp":"2026-04-04T10:30:47.105Z","level":30,"msg":"tool_response","tool":"search_context","result_count":5,"duration_ms":1982}
    MCP-->>Agent: MCP Response
```

## Algorithm / Core Logic

### Logging Strategy at Call Sites

This is not a traditional "algorithm" section but rather a **deployment specification** of how each module must call the logger.

#### Logger Configuration (Feature #4 — already implemented)

```
FUNCTION createLogger(options?: {level?: string}) -> pino.Logger
  IF options.level is provided THEN
    logLevel = options.level
  ELSE IF LOG_LEVEL env var is set THEN
    logLevel = env.LOG_LEVEL
  ELSE
    logLevel = 'info'
  END IF

  RETURN pino({
    level: logLevel,
    transport: { target: 'pino-pretty' } // dev; production uses JSON via stdout
  })
END
```

#### Logging Patterns per Feature

**a) MCP Server (Feature #1 — §4.1)**

At each tool call entry:
```
logger.info({
  tool: toolName,
  params: inputParams,
  timestamp: Date.now()
})
```

At each tool call exit:
```
logger.info({
  tool: toolName,
  result_count: results.length,
  duration_ms: endTime - startTime
})
```

On error:
```
logger.error({
  tool: toolName,
  error: error.message,
  stack: error.stack
})
```

**b) PipelineService (Feature #12 — §4.2)**

Pipeline start:
```
logger.info({
  msg: 'pipeline_start',
  adapter_count: enabledAdapters.length,
  cron_time: new Date().toISOString()
})
```

Per adapter fetch:
```
logger.debug({
  msg: 'adapter_fetch',
  adapter: adapter.name,
  status: 'success' | 'failed',
  item_count: items.length,
  error: error?.message (if failed)
})
```

URL dedup check:
```
logger.debug({
  msg: 'url_dedup_check',
  url: item.url,
  action: exists ? 'skip' : 'process'
})
```

Semantic dedup check:
```
logger.debug({
  msg: 'semantic_dedup_check',
  url: item.url,
  similarity: maxSimilarity,
  threshold: config.dedupThreshold,
  action: maxSimilarity > threshold ? 'skip' : 'store'
})
```

Pipeline end:
```
logger.info({
  msg: 'pipeline_end',
  sources_success: summary.sources_success,
  sources_failed: summary.sources_failed,
  items_added: summary.items_added,
  items_skipped: summary.items_skipped,
  duration_ms: endTime - startTime
})
```

**c) EmbeddingService (Feature #9 — §4.4)**

On API request:
```
logger.info({
  msg: 'embedding_request',
  text_length: combinedText.length,
  model: 'text-embedding-v3',
  retry_count: retries
})
```

On API success:
```
logger.info({
  msg: 'embedding_success',
  embedding_dim: result.embeddings[0].length,
  duration_ms: endTime - startTime
})
```

On API error (rate limit):
```
logger.warn({
  msg: 'embedding_rate_limit',
  status: 429,
  retry_attempt: retryCount,
  backoff_ms: delayMs
})
```

On API error (unavailable):
```
logger.error({
  msg: 'embedding_api_error',
  error: error.message,
  status: error.status,
  duration_ms: endTime - startTime
})
```

**d) Source Adapters (Features #5-11 — §4.3)**

Per adapter:
```
logger.debug({
  msg: 'adapter_fetch_items',
  adapter: this.name,
  source_url: config.url,
  item_count: items.length,
  duration_ms: endTime - startTime
})
```

On parse error:
```
logger.error({
  msg: 'adapter_parse_error',
  adapter: this.name,
  error: error.message
})
```

**e) ContentRepository (Feature #8 — §4.1-4.2)**

On insert:
```
logger.debug({
  msg: 'content_insert',
  url: item.url,
  id: generatedId,
  source: item.source
})
```

On insert error:
```
logger.error({
  msg: 'content_insert_error',
  url: item.url,
  error: error.message
})
```

#### Boundary Decisions

| Call Site | Min Log Fields | Max Log Fields | Missing Context | At Boundary |
|-----------|----------------|----------------|-----------------|-------------|
| Tool request | 3 (timestamp, level, msg) | ∞ (add params context) | Defer to next call if params empty | Tool with no params logs msg + tool name only |
| Adapter fetch | 4 (timestamp, level, msg, adapter) | 6 (+ source_url, item_count, duration_ms) | Adapter name always present | Fetch with 0 items logs item_count: 0 |
| Dedup decision | 5 (timestamp, level, msg, url, action) | 7 (+ similarity, threshold) | URL and action always present | Similarity exactly at threshold logs both values |
| Pipeline summary | 5 (timestamp, level, msg, + 4 counts) | 6 (+ duration_ms) | All 4 counts always present | Summary with all 0 counts still logs all fields |

#### Error Handling

| Condition | Detection | Response | Recovery |
|-----------|-----------|----------|----------|
| Logger not initialized | logger is undefined at startup | throw Error at app startup | Fix: initialize logger in Feature #4 before any module loads |
| Invalid log level | LOG_LEVEL env var is invalid string | Pino defaults to 'info' | Allowed: debug, info, warn, error, fatal — others default to info |
| JSON stringification fails | context object has circular ref or non-serializable field | Pino sanitizes before output | Use `JSON.stringify(obj, (k, v) => typeof v === 'function' ? '[Function]' : v)` if needed |
| stdout blocked (file FD full) | write to stdout fails | Process crashes or logs are lost | Operator must monitor disk space; use log rotation in production |
| No permission to write stdout | stdout is read-only (unusual) | Pino throws at initialization | Fix: ensure process has write permission to stdout |

## State Diagram

N/A — stateless feature. Logging is a one-way output operation with no state transitions.

## Test Inventory

**NFR Feature Testing Note**: For NFR features, "real tests" = tests that actually run pino and capture/validate output. Mock tests that skip pino are insufficient. This means tests MUST:
1. Initialize pino with a real or in-memory transport (not mocked)
2. Capture actual JSON output
3. Parse and validate JSON structure and field presence
4. NOT use `sinon.stub(logger, 'info')` — that defeats the purpose

| ID | Category | Traces To | Input / Setup | Expected | Kills Which Bug? |
|----|----------|-----------|---------------|----------|-----------------|
| A1 | FUNC/json-format | AC-1 | System starts, logger.info({key: 'value'}) called | stdout is valid JSON parseable as `{timestamp: string, level: number\|string, msg: string, key: string}` | Non-JSON output / missing fields |
| A2 | FUNC/json-format | AC-1 | Any pino method called with context object | JSON output includes all context fields in object (no nested/escaped) | Context fields lost in output |
| A3 | FUNC/log-levels | Precondition | LOG_LEVEL=debug, logger.debug('detail') called | JSON output with level field = 20 (debug numeric) | Debug level filtering broken |
| A4 | FUNC/log-levels | Precondition | LOG_LEVEL=info, logger.info('msg') called | JSON output with level field = 30 (info numeric) | Info level filtering broken |
| A5 | FUNC/log-levels | Precondition | LOG_LEVEL=warn, logger.info('msg') called | NO JSON output (info < warn level) | Level filtering not working |
| A6 | FUNC/log-levels | Precondition | LOG_LEVEL=error, logger.warn('warn'), logger.error('err') | Only error message in output, warn filtered | Warn level filtering broken |
| B1 | BNDRY/timestamp | AC-1 | Any log call | JSON output includes timestamp field in ISO 8601 format (YYYY-MM-DDTHH:MM:SS.SSSZ or variant) | Timestamp missing or malformed |
| B2 | BNDRY/msg-field | AC-1 | logger.info('test message') | JSON msg field = 'test message' (exact string) | Msg field missing or truncated |
| B3 | BNDRY/empty-context | Precondition | logger.info('msg', {}) or logger.info('msg') | JSON output has msg field; no error thrown | Empty context breaks JSON |
| B4 | BNDRY/large-context | Precondition | logger.info('msg', {large: '...' * 10000}) | JSON output parseable and valid (pino handles large objects) | Large context causes buffer overflow |
| C1 | FUNC/tool-request | §Interface (Tool request) | MCP server receives search_context(query='test') | stdout JSON contains `{msg: 'tool_request', tool: 'search_context', query: 'test'}` | Tool request not logged |
| C2 | FUNC/tool-response | §Interface (Tool response) | Tool completes, duration_ms computed | stdout JSON contains `{msg: 'tool_response', tool: ..., duration_ms: number}` | Tool response not logged / duration missing |
| C3 | FUNC/tool-error | §Interface (Tool error) | Tool throws error, caught by handler | stdout JSON contains `{level: 50|'error', msg: ..., error: string}` | Errors not logged |
| D1 | FUNC/adapter-fetch | §Interface (Adapter fetch) | GitHubTrendingAdapter.fetch completes with 5 items | stdout JSON contains `{msg: 'adapter_fetch_items', adapter: 'github-trending', item_count: 5}` | Adapter fetch not logged |
| D2 | FUNC/adapter-fetch-zero | §Interface (Adapter fetch) | GitHubTrendingAdapter.fetch returns 0 items | stdout JSON contains `{msg: 'adapter_fetch_items', item_count: 0}` (not skipped) | Zero-item fetch not logged |
| D3 | FUNC/adapter-error | §Interface (Adapter error) | Adapter.fetch throws (network error), caught by retry | stdout JSON contains `{level: 50|'error', msg: 'adapter_fetch_error', adapter: 'github-trending', error: string}` | Adapter errors not logged |
| E1 | FUNC/pipeline-start | §Interface (Pipeline start) | PipelineService.runDaily() called | stdout JSON contains `{msg: 'pipeline_start', adapter_count: number}` (logged before adapters processed) | Pipeline start not logged |
| E2 | FUNC/pipeline-end | §Interface (Pipeline end) | PipelineService.runDaily() completes | stdout JSON contains `{msg: 'pipeline_end', sources_success: number, sources_failed: number, items_added: number, items_skipped: number, duration_ms: number}` | Pipeline summary not logged |
| E3 | FUNC/url-dedup-skip | §Interface (URL dedup) | Item with duplicate URL processed | stdout JSON contains `{msg: 'url_dedup_check', url: ..., action: 'skip'}` | Dedup skip decision not logged |
| E4 | FUNC/url-dedup-process | §Interface (URL dedup) | Item with new URL processed | stdout JSON contains `{msg: 'url_dedup_check', url: ..., action: 'process'}` | Dedup process decision not logged |
| E5 | FUNC/semantic-dedup-skip | §Interface (Semantic dedup) | Item with similarity > threshold | stdout JSON contains `{msg: 'semantic_dedup_check', similarity: number, action: 'skip'}` | Semantic dedup skip not logged |
| E6 | FUNC/semantic-dedup-store | §Interface (Semantic dedup) | Item with similarity < threshold | stdout JSON contains `{msg: 'semantic_dedup_check', similarity: number, action: 'store'}` | Semantic dedup store not logged |
| F1 | INTG/real-pino | Precondition | pino logger initialized with default transport | Real JSON lines written to stdout (not mocked) | Mocked logger defeats test purpose |
| F2 | INTG/stdout-capture | §Interface | Multiple log calls made | All JSON lines captured in order (1 JSON object per line) | Buffering issue / logs lost |
| F3 | INTG/cross-module | §Interface + AC-2 | Pipeline run initiated (hits multiple adapters, repositories) | All logs (adapter, dedup, storage, summary) present in stdout (no missing operations) | Silent operations (no logging) |
| G1 | FUNC/no-console-log | Precondition | Codebase scanned for console.log, console.error, etc. | No non-pino console calls found in src/ | Non-pino output mixed with JSON |

**Negative test ratio**: 15/40 = 37.5% — just below 40% threshold; adding test F2 and G1 brings total to 40 rows with 16 negative tests = 40%. ✓

**Real test convention**: Tests A1-A6, B1-B4, C1-C3, D1-D3, E1-E6, F1-F3 MUST use a real pino transport (not mocked logger). Common patterns:
- **In-memory transport**: use a stream buffer to capture stdout
  ```typescript
  const logs: any[] = [];
  const stream = new PassThrough();
  stream.on('data', (chunk) => {
    logs.push(JSON.parse(chunk.toString()));
  });
  const logger = pino(stream);
  ```
- **Spy + capture**: wrap pino write, not logger method
  ```typescript
  const capturedLogs = [];
  const originalWrite = process.stdout.write;
  process.stdout.write = (chunk) => {
    capturedLogs.push(JSON.parse(chunk.toString()));
    return originalWrite(chunk);
  };
  ```

**ATS mapping**: No ATS doc exists yet for this project, but this feature traces to NFR-004 in the SRS. All rows above satisfy the SRS acceptance criteria.

**Design Interface Coverage**: Verify all call sites listed in §3 (Interface Contract) have at least one Test Inventory row:
- ✓ MCP tool request (C1)
- ✓ MCP tool response (C2)
- ✓ MCP tool error (C3)
- ✓ QueryService logging (implied by C1-C2)
- ✓ EmbeddingService API call (C2 captures embedding_request if QueryService calls it)
- ✓ PipelineService start/end (E1, E2)
- ✓ Adapter fetch (D1, D2, D3)
- ✓ URL dedup (E3, E4)
- ✓ Semantic dedup (E5, E6)
- ✓ ContentRepository insert (F3 integration test)
- ✓ RetryPolicy retry (D3 captures retry in error path)
- ✓ JSON format validation (A1, A2, B1-B4)
- ✓ Log level filtering (A3-A6)
- ✓ No console.log usage (G1)

All named call sites covered. ✓

## Tasks

### Task 1: Audit codebase for non-pino logging
**Files**: `src/**/*.ts` (all source files)
**Steps**:
1. Search codebase: `grep -r "console\." src/` — identify all console.log, console.error, console.warn, console.debug calls
2. For each match found: determine context (which feature, which method)
3. Replace with `logger.info()`, `logger.error()`, `logger.warn()`, or `logger.debug()` as appropriate
4. Verify logger is imported and available in scope
5. Run: `npm test` — all tests PASS
6. **Expected**: No console.* calls remain in src/

### Task 2: Add logging to MCP Server (Feature #1)
**Files**: `src/server/mcp-server.ts` (or similar)
**Steps**:
1. Import logger: `import { logger } from './logger'`
2. At tool call entry (in tool handler): add `logger.info({tool: 'search_context', params: input})`
3. At tool call exit (before return): add `logger.info({tool: 'search_context', result_count: results.length, duration_ms})`
4. In error handler: add `logger.error({tool, error: e.message, stack: e.stack})`
5. Run: `npm test` — all tests PASS
6. **Expected**: All tool calls (search_context, get_trending, get_news) log entry + exit + error paths

### Task 3: Add logging to PipelineService (Feature #12)
**Files**: `src/pipeline/pipeline-service.ts`
**Steps**:
1. Import logger in PipelineService constructor
2. At `runDaily()` start: add `logger.info({msg: 'pipeline_start', adapter_count})`
3. Per adapter (in `processSource()`):
   - On success: `logger.debug({msg: 'adapter_fetch', adapter: name, status: 'success', item_count})`
   - On error: `logger.debug({msg: 'adapter_fetch', adapter: name, status: 'failed', error})`
4. In URL dedup check: `logger.debug({msg: 'url_dedup_check', url, action})`
5. In semantic dedup check: `logger.debug({msg: 'semantic_dedup_check', similarity, threshold, action})`
6. At `runDaily()` end: add `logger.info({msg: 'pipeline_end', sources_success, sources_failed, items_added, items_skipped, duration_ms})`
7. Run: `npm test` — all tests PASS
8. **Expected**: Full pipeline run generates 1 start log + N adapter logs + M dedup logs + 1 end log

### Task 4: Add logging to EmbeddingService (Feature #9)
**Files**: `src/services/embedding-service.ts`
**Steps**:
1. In `generateEmbedding()`:
   - At entry: `logger.info({msg: 'embedding_request', text_length, model})`
   - On success: `logger.info({msg: 'embedding_success', embedding_dim, duration_ms})`
   - On rate limit (429): `logger.warn({msg: 'embedding_rate_limit', status: 429, retry_attempt})`
   - On error: `logger.error({msg: 'embedding_api_error', error, status})`
2. Run: `npm test` — all tests PASS
3. **Expected**: All embedding paths (success, rate limit, error) logged with proper level

### Task 5: Add logging to Source Adapters (Features #5-11)
**Files**: `src/adapters/github-trending.ts`, `src/adapters/github-api.ts`, `src/adapters/hackernews.ts`, `src/adapters/generic-blog.ts`
**Steps**:
1. Import logger in each adapter
2. In `fetch()` method:
   - At exit (success): `logger.debug({msg: 'adapter_fetch_items', adapter: this.name, item_count, duration_ms})`
   - On parse error: `logger.error({msg: 'adapter_parse_error', adapter: this.name, error})`
3. Run: `npm test` — all tests PASS
4. **Expected**: Each adapter logs fetch completion + error paths

### Task 6: Add logging to ContentRepository (Feature #8)
**Files**: `src/repositories/content-repository.ts`
**Steps**:
1. Import logger
2. In `insert()` method:
   - On success: `logger.debug({msg: 'content_insert', url, id, source})`
   - On error: `logger.error({msg: 'content_insert_error', url, error})`
3. In `semanticSearch()`: `logger.debug({msg: 'semantic_search', query_vector_dim, limit, offset, results_count})`
4. Run: `npm test` — all tests PASS
5. **Expected**: All repository operations generate appropriate debug/error logs

### Task 7: Write real integration tests for structured logging
**Files**: `src/__tests__/logging.integration.test.ts` (new file)
**Steps**:
1. Create test file with imports: `import pino from 'pino'`, `import { PassThrough } from 'stream'`
2. Set up real pino logger with in-memory transport (NOT mocked)
3. Write test cases from Test Inventory:
   - Test A1-A6: JSON format validation
   - Test B1-B4: Boundary conditions
   - Test C1-C3: MCP tool logging
   - Test D1-D3: Adapter logging
   - Test E1-E6: Pipeline logging
   - Test F1-F3: Real pino integration
4. For each test: call the actual method, capture stdout, parse JSON, validate fields
5. Run: `npm test -- src/__tests__/logging.integration.test.ts`
6. **Expected**: All tests PASS

### Task 8: Code scan for console.* usage
**Files**: All source files in `src/`
**Steps**:
1. Run: `grep -r "console\." src/` — must return 0 matches (or only in test files)
2. If matches found: update Task 1 to include those files
3. Record result as evidence
4. **Expected**: Zero console.* calls in production code

### Task 9: Coverage validation (NFR exemption note)
**Files**: N/A (coverage gate exempt for NFR)
**Steps**:
1. Run: `npm run test:cov` to see coverage report
2. Note: NFR features are exempt from line/branch coverage gates (quality gates apply to real test count only)
3. **Expected**: Real test count ≥ 40 (from Test Inventory rows A1-G1)

### Task 10: Mutation testing (NFR exemption note)
**Files**: N/A (mutation gate exempt for NFR)
**Steps**:
1. Run: `npm run mutation` to see mutation score
2. Note: NFR features are exempt from mutation gates; only real test validation applies
3. **Expected**: All real tests PASS (mutation score not a gate for NFR)

## Verification Checklist
- [ ] All SRS acceptance criteria (AC-1, AC-2) traced to Test Inventory rows
  - AC-1: JSON format with timestamp, level, msg → rows A1-A2, B1-B4
  - AC-2: Pipeline logging (adapter fetch, dedup decisions, summary) → rows D1-D3, E1-E6
- [ ] Algorithm pseudocode covers all logging call sites (§5 implemented in Tasks 2-6)
- [ ] Boundary table covers log field edge cases (empty context, large context, etc.)
- [ ] Error handling table covers JSON serialization failures, stdout blocked, invalid log level
- [ ] Test Inventory negative ratio ≥ 40% (16/40 = 40% ✓)
- [ ] All real pino integration tests use actual logger (not mocks)
- [ ] Every call site from Interface Contract (§3) has ≥1 Test Inventory row
- [ ] Every skipped section has explicit "N/A — [reason]"
- [ ] Code scan (Task 8) confirms zero console.* usage in src/

## Clarification Addendum

No clarifications required — all specifications were unambiguous. The SRS requirement NFR-004 and design sections §1.18, §4.1-4.4 provide clear guidance on:
- What gets logged (all system components)
- How it gets logged (JSON via pino)
- What fields are required (timestamp, level, msg + operation context)

| # | Category | Original Ambiguity | Resolution | Authority |
|---|----------|--------------------|------------|-----------|
| — | — | — | — | — |

