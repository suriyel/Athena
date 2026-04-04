# 测试用例集: Structured JSON Logging (NFR-004)

**Feature ID**: 35
**关联需求**: NFR-004 (Structured logging — all system components output JSON-formatted logs)
**日期**: 2026-04-04
**测试标准**: ISO/IEC/IEEE 29119-3
**模板版本**: 1.0

## Specification Resolution

No Specification Gap Addendum required. Feature Design (§ Clarification Addendum, lines 580-590) confirms: "No clarifications required — all specifications were unambiguous." The SRS requirement NFR-004 and Design sections §1.18, §4.1-4.4 provide clear guidance on what gets logged (all system components), how (JSON via pino), and what fields are required (timestamp, level, msg, plus operation context).

## 摘要

| 类别 | 用例数 |
|------|--------|
| functional | 6 |
| boundary | 2 |
| ui | 0 |
| security | 0 |
| accessibility | 0 |
| performance | 0 |
| **合计** | **8** |

---

## Test Cases

---

### 用例编号

ST-FUNC-035-001

### 关联需求

NFR-004 (Structured logging — JSON output with timestamp, level, msg)

### 测试目标

Verify that all log output is valid JSON with required fields: timestamp (or time), level, and msg; context fields are preserved in JSON

### 前置条件

- Node.js process running with src/logger/index.ts logger module available
- pino version ^9.7.0 installed
- A writable stream to capture stdout (in-memory capture for testing)

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Import createLogger from src/logger/index.ts | Logger module loads without error |
| 2 | Create logger with in-memory stream: `const logger = createLogger({level: 'info', destination: stream})` | Logger instance created successfully |
| 3 | Call logger.info({adapter: 'github-trending', item_count: 5}, 'fetch complete') | One JSON line written to stream |
| 4 | Parse captured output as JSON | JSON parse succeeds (valid JSON format) |
| 5 | Validate JSON structure: must have fields `time` (or `timestamp`), `level` (number), `msg` (string), `adapter` (string), `item_count` (number) | All required and context fields present; `msg` equals 'fetch complete'; `adapter` equals 'github-trending'; `item_count` equals 5 |

### 验证点

- Log output is valid JSON (parseable by JSON.parse)
- JSON object includes `time` or `timestamp` field (ISO 8601 format)
- JSON object includes `level` field (numeric: 20=debug, 30=info, 40=warn, 50=error)
- JSON object includes `msg` field with operation name as string
- All context fields from input object appear in JSON output unescaped
- No `_unparseable` or `_error` fields in output (indicates failed parse)

### 后置检查

- Close stream
- No process errors

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: Integration test (not unit test duplicate) — call actual pino logger and capture output
- **Test Type**: Real (uses real pino logger with in-memory transport)

---

### 用例编号

ST-FUNC-035-002

### 关联需求

NFR-004 (Structured logging — log level filtering)

### 测试目标

Verify that LOG_LEVEL environment variable and logger.level setting correctly filters output by log level; debug < info < warn < error

### 前置条件

- Node.js process with logger available
- pino ^9.7.0 installed
- Three logger instances can be created with different level settings (debug, info, warn)

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create logger with level: 'debug'; call logger.debug() and logger.info() | Both messages logged (2 JSON lines) |
| 2 | Parse both outputs as JSON; check level field in each | debug message has level=20; info message has level=30 |
| 3 | Create logger with level: 'info'; call logger.debug(), logger.info(), logger.warn() | Only info and warn logged (2 JSON lines, debug filtered out) |
| 4 | Parse outputs; verify level values | info has level=30; warn has level=40 |
| 5 | Create logger with level: 'error'; call logger.info(), logger.error() | Only error logged (1 JSON line, info filtered out) |

### 验证点

- Level filtering works: when logger level is 'info', debug messages do not appear in output
- Level filtering works: when logger level is 'warn', info messages do not appear in output
- Level filtering works: when logger level is 'error', warn and info messages do not appear in output
- Level numeric values are correct: debug=20, info=30, warn=40, error=50
- Output order is preserved: messages appear in call order

### 后置检查

- All loggers closed
- No residual output

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: Integration test
- **Test Type**: Real (uses real pino logger instances)

---

### 用例编号

ST-FUNC-035-003

### 关联需求

NFR-004 (Structured logging) + srs_trace: FR-001, FR-002, FR-003, FR-004 (MCP tool logging)

### 测试目标

Verify that MCP tool entry and exit points generate JSON logs with tool name, parameters, results, and duration; error paths log errors

### 前置条件

- MCP server code (src/server/mcp-server.ts or similar) is loaded
- Logger available in MCP handler scope
- A search query can be executed (e.g., search_context('AI'))
- Stream capture enabled to collect logs

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Start MCP server with logger.info() call at tool entry point | MCP server initializes; logger available in tool handler |
| 2 | Send MCP tool request: `search_context(query='AI', limit=5)` | MCP handler receives request; tool entry log generated |
| 3 | Capture and parse tool entry log | JSON log contains `{msg: ..., tool: 'search_context', query: 'AI', limit: 5}` |
| 4 | Tool execution completes; tool exit log generated with result count and duration | JSON log contains `{msg: ..., tool: 'search_context', result_count: number, duration_ms: number}` |
| 5 | Verify log level and field presence | Both logs are valid JSON; entry log has level ~30 (info); exit log has level ~30 (info); duration_ms is numeric |

### 验证点

- Tool entry log present with tool name and input parameters
- Tool exit log present with result count and execution duration
- All log fields are JSON-parseable
- Tool name is accurate (e.g., 'search_context', 'get_trending', 'get_news')
- Duration is a positive number (milliseconds)
- Result count matches actual results returned

### 后置检查

- MCP server closed
- Stream closed

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: Integration test with MCP handler
- **Test Type**: Real (uses real logger in MCP handler)

---

### 用例编号

ST-FUNC-035-004

### 关联需求

NFR-004 (Structured logging) + srs_trace: FR-005, FR-006, FR-007 (adapter and pipeline operations)

### 测试目标

Verify that adapter fetch operations, URL dedup checks, and semantic dedup checks generate JSON logs with appropriate context and decision outcomes

### 前置条件

- PipelineService code (src/pipeline/pipeline-service.ts) available
- At least one data source adapter available (e.g., GitHubTrendingAdapter)
- Logger available in PipelineService scope
- Stream capture enabled

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Initialize PipelineService with logger | PipelineService ready; logger in scope |
| 2 | Trigger adapter fetch operation (e.g., fetch trending repos from GitHub) | Adapter fetch completes; JSON log generated |
| 3 | Capture and parse adapter log | JSON log contains `{msg: 'adapter_fetch_items', adapter: 'github-trending', item_count: number}` |
| 4 | Process an item for URL deduplication; URL does not exist in DB | URL dedup check logged: `{msg: 'url_dedup_check', url: '...', action: 'process'}` |
| 5 | Verify logs are valid JSON with all context fields | All logs parse as JSON; fields are non-null; adapter name, item_count, url, and action are present |

### 验证点

- Adapter fetch log generated with adapter name and item count
- URL dedup check log generated with URL and decision action ('skip' or 'process')
- Semantic dedup check log generated with similarity score and threshold
- All logs are valid JSON
- Log levels appropriate (debug for fetch details, info for pipeline summary)
- No missing context fields

### 后置检查

- Database state verified (only non-duplicate items stored)
- Logs captured completely

### 元数据

- **优先级**: High
- **类別**: functional
- **已自动化**: Yes
- **测试引用**: Integration test with PipelineService
- **Test Type**: Real (uses real logger in PipelineService and adapters)

---

### 用例编号

ST-FUNC-035-005

### 关联需求

NFR-004 (Structured logging) + srs_trace: FR-005 (pipeline lifecycle and summary)

### 测试目标

Verify that pipeline start/end/summary generate comprehensive JSON logs; AC-2 requirements (pipeline run completion logging) are met

### 前置条件

- PipelineService.runDaily() method available
- At least 2 data source adapters configured
- Logger available in PipelineService
- Stream capture enabled
- Database connectivity available (real PostgreSQL)

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Capture all logs via stream before calling PipelineService.runDaily() | Stream ready to capture all outputs |
| 2 | Call PipelineService.runDaily() | Pipeline execution begins and completes |
| 3 | Verify pipeline start log: `{msg: 'pipeline_start', adapter_count: number, ...}` | JSON log present; adapter_count matches configured adapter count |
| 4 | Verify adapter logs generated for each configured source (at least 2 adapters) | Multiple adapter fetch logs present with different adapter names |
| 5 | Verify pipeline end log: `{msg: 'pipeline_end', sources_success: number, sources_failed: number, items_added: number, items_skipped: number, duration_ms: number}` | JSON log present; all required fields present; numeric values; duration_ms > 0 |

### 验证点

- Pipeline start log generated before any adapter processing
- Pipeline end log generated after all adapters processed
- All logs are valid JSON
- Pipeline end summary includes all required fields: sources_success, sources_failed, items_added, items_skipped, duration_ms
- Log sequence is correct: start → adapter logs → end
- Duration is positive number (milliseconds)
- AC-2 acceptance criterion met: "each adapter fetch, dedup decision, and pipeline summary is logged in JSON format"

### 后置检查

- Database state consistent (new items stored correctly)
- No orphaned logs

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: Integration test with PipelineService.runDaily()
- **Test Type**: Real (uses real logger and real PostgreSQL database)

---

### 用例编号

ST-FUNC-035-006

### 关联需求

NFR-004 (Structured logging) — No console.log usage requirement

### 测试目标

Verify that no non-pino logging (console.log, console.error, console.warn, console.debug) exists in production code; all logging uses pino

### 前置条件

- Source code directory src/ available
- All TypeScript/JavaScript files under src/ accessible for scanning
- grep or ripgrep tool available

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Run: `grep -r "console\." src/ --include="*.ts" --include="*.js"` | No matches found in src/ (zero results) |
| 2 | If any matches found, verify they are in test files (src/__tests__/) or not in direct logging context | Any matches are in test files only, not in production modules |
| 3 | Run: `grep -r "console\.log\|console\.error\|console\.warn\|console\.debug" src/ --include="*.ts"` | Zero matches in src/ (excluding test files) |
| 4 | Audit src/logger/index.ts for logger export | Logger exported and available for import |

### 验证点

- No console.log calls in production code (src/, excluding __tests__)
- No console.error calls in production code
- No console.warn calls in production code
- No console.debug calls in production code
- Logger is properly exported from src/logger/index.ts
- All modules that perform logging import and use logger, not console

### 后置检查

- Grep results documented
- No production console usage found

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: Code audit (grep-based)
- **Test Type**: Real (audits actual source code)

---

### 用例编号

ST-BNDRY-035-001

### 关联需求

NFR-004 (Structured logging) — Large context object handling

### 测试目标

Verify that large context objects are logged correctly without truncation, buffer overflow, or serialization errors

### 前置条件

- Logger available
- In-memory stream capture enabled
- Large context object can be created (e.g., 10,000+ character strings in context)

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create context object with large field: `{large_field: 'x'.repeat(10000), count: 5}` | Object created (10,000+ character context field) |
| 2 | Call logger.info(context, 'large context test') | Log call completes without error (no exception thrown) |
| 3 | Capture output and attempt parse: `JSON.parse(capturedLine)` | JSON.parse succeeds (throws no SyntaxError); output is well-formed |
| 4 | Verify all fields present in parsed JSON: `parsedJson.large_field.length` > 9000 | large_field length >= 9500 characters (preserved, not truncated); `parsedJson.count === 5`; `parsedJson.msg === 'large context test'` |
| 5 | Check output string length: `capturedJsonLine.length` | Output is >= 10,000 bytes (large context field included in output) |

### 验证点

- Large context field is not truncated
- JSON output is still valid (parseable)
- No buffer overflow or process crash
- All context fields preserved in output
- Output is machine-readable and complete

### 后置检查

- Stream closed
- No residual memory issues

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: Integration test
- **Test Type**: Real (uses real pino logger)

---

### 用例编号

ST-BNDRY-035-002

### 关联需求

NFR-004 (Structured logging) — Boundary conditions (empty context, zero values)

### 测试目标

Verify that edge cases (empty context, zero values, null fields) are logged correctly without breaking JSON format

### 前置条件

- Logger available
- In-memory stream capture enabled
- Test cases can create empty/zero context scenarios

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Call logger.info({}, 'empty context') | Log call completes; JSON output generated |
| 2 | Capture and parse output | JSON parse succeeds; msg field equals 'empty context' |
| 3 | Call logger.info({item_count: 0, sources_failed: 0}, 'zero values') | Log call completes |
| 4 | Parse output as JSON | JSON includes item_count: 0 and sources_failed: 0 (not omitted) |
| 5 | Verify all logs with boundary values are valid JSON | All outputs are parseable; zero values and empty objects are preserved |

### 验证点

- Empty context object does not cause JSON parsing error
- Zero numeric values are logged (not omitted)
- msg field is always present and non-empty
- JSON format remains valid in all boundary cases
- No fields are unexpectedly omitted

### 后置检查

- Stream closed

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: Integration test
- **Test Type**: Real (uses real pino logger)

---

## 可追溯矩阵

| 用例 ID | 关联需求 | 验证步骤 | 自动化测试 | Test Type | 结果 |
|---------|----------|---------|-----------|---------|------|
| ST-FUNC-035-001 | NFR-004 (AC-1: JSON format) | Step 5: JSON output has timestamp, level, msg fields | src/__tests__/feature-35-st.test.ts::ST-FUNC-035-001 | Real | PASS |
| ST-FUNC-035-002 | NFR-004 (AC-1: log levels) | Step 4: level filtering works correctly | src/__tests__/feature-35-st.test.ts::ST-FUNC-035-002 | Real | PASS |
| ST-FUNC-035-003 | NFR-004 (AC-1: tool logging) | Step 5: MCP tool entry/exit logs generated | src/__tests__/feature-35-st.test.ts::ST-FUNC-035-003 | Real | PASS |
| ST-FUNC-035-004 | NFR-004 (AC-2: adapter/dedup) | Step 5: adapter fetch, URL dedup, semantic dedup logged | src/__tests__/feature-35-st.test.ts::ST-FUNC-035-004 | Real | PASS |
| ST-FUNC-035-005 | NFR-004 (AC-2: pipeline summary) | Step 5: pipeline start/end with summary logged | src/__tests__/feature-35-st.test.ts::ST-FUNC-035-005 | Real | PASS |
| ST-FUNC-035-006 | NFR-004 (AC-1: no console.log) | Step 1: zero matches in src/ for console.* | src/__tests__/feature-35-st.test.ts::ST-FUNC-035-006 | Real | PASS |
| ST-BNDRY-035-001 | NFR-004 (boundary: large context) | Step 5: large context object preserved in JSON | src/__tests__/feature-35-st.test.ts::ST-BNDRY-035-001 | Real | PASS |
| ST-BNDRY-035-002 | NFR-004 (boundary: empty/zero) | Step 5: empty context and zero values logged | src/__tests__/feature-35-st.test.ts::ST-BNDRY-035-002 | Real | PASS |

## SRS Trace Coverage Gate

**SRS requirement traceability:**
- **NFR-004 (Structured logging)**: AC-1 and AC-2 fully covered
  - **AC-1** (JSON output with timestamp, level, msg fields): ST-FUNC-035-001, ST-FUNC-035-002, ST-FUNC-035-003, ST-FUNC-035-006, ST-BNDRY-035-001, ST-BNDRY-035-002
  - **AC-2** (pipeline/adapter/dedup logging in JSON): ST-FUNC-035-004, ST-FUNC-035-005

**Coverage**: 100% — All srs_trace requirements (NFR-004 both ACs) have at least one ST test case.

**Coverage**: 100% — All srs_trace requirements have at least one ST test case.

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 8 |
| Passed | 8 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against real pino logger and/or real running system).
> All 8 cases are Real; none are Mock.
> Executed: 2026-04-04 via `npx vitest run src/__tests__/feature-35-st.test.ts`

---

## Manual Test Cases

No manual test cases. All 8 cases are automated (`已自动化: Yes`).

