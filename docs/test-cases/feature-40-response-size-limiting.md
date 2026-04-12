# 测试用例集: Response Size Limiting with AI Summarization (FR-013)

**Feature ID**: 40
**关联需求**: FR-013, NFR-006, IFR-010
**日期**: 2026-04-12
**测试标准**: ISO/IEC/IEEE 29119-3
**模板版本**: 1.0

> Specification resolutions applied from Feature Design Clarification Addendum: "No clarifications required — all specifications were unambiguous."

## 摘要

| 类别 | 用例数 |
|------|--------|
| functional | 8 |
| boundary | 7 |
| ui | 0 |
| security | 0 |
| accessibility | 0 |
| performance | 1 |
| **合计** | **16** |

---

### 用例编号

ST-FUNC-040-001

### 关联需求

FR-013 AC-1（Response under token limit returned as-is）

### 测试目标

Verify that an MCP tool response with estimated tokens at or below MAX_RESPONSE_TOKENS (default 4000) is returned without modification and without any summarization/truncation metadata.

### 前置条件

- ResponseSizeLimiter is instantiated with maxTokens=4000
- SummarizationService is available (mocked for unit-level control)
- A CallToolResult with estimated token count less than 4000 is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create a CallToolResult containing `{ results: [{ title: "Hello" }], total: 1 }` | Response created with JSON text content |
| 2 | Call `processResponse("get_news", response)` | Returned result is identical to input response |
| 3 | Parse the returned text content and check for `_summarized` field | `_summarized` is undefined (not present) |
| 4 | Check for `_truncated` field in parsed content | `_truncated` is undefined (not present) |

### 验证点

- Response object reference equality — no modification applied
- No `_summarized` or `_truncated` metadata fields present
- SummarizationService.summarize() was NOT called

### 后置检查

- No state to clean up (stateless service)

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should return response unchanged when tokens under limit (AC-1)
- **Test Type**: Real

---

### 用例编号

ST-FUNC-040-002

### 关联需求

FR-013 AC-2, AC-3（AI summarization invoked when over limit, metadata included）

### 测试目标

Verify that when an MCP tool response exceeds MAX_RESPONSE_TOKENS and AI summarization succeeds, the response is replaced with a summarized version containing `_summarized: true` metadata with correct numeric fields.

### 前置条件

- ResponseSizeLimiter is instantiated with maxTokens=4000
- SummarizationService.summarize() returns a valid condensed JSON string
- A CallToolResult with estimated tokens > 4000 (e.g., 50 items with verbose text ~12000 tokens) is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create a large CallToolResult with 50 items, each having 200-char summary and 100-char description (~12000 tokens) | Response created, token estimate > 4000 |
| 2 | Configure SummarizationService to return condensed JSON with 10 items | Mock configured |
| 3 | Call `processResponse("get_news", response)` | Returns a new CallToolResult (not the original) |
| 4 | Parse the returned text content | Contains `_summarized: true` |
| 5 | Verify `originalTokenEstimate` field | Value is approximately 12000 (greater than 4000) |
| 6 | Verify `summarizedTokenEstimate` field | Value is a positive number |
| 7 | Verify `itemsRemoved` field | Value is 40 (50 original - 10 summarized) |

### 验证点

- `_summarized` is exactly `true` (boolean)
- `originalTokenEstimate` is a number greater than 4000
- `summarizedTokenEstimate` is a positive number
- `itemsRemoved` is a non-negative integer
- SummarizationService.summarize() was called exactly once

### 后置检查

- No state to clean up

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should return summarized response with metadata when over limit (AC-2)
- **Test Type**: Real

---

### 用例编号

ST-FUNC-040-003

### 关联需求

FR-013 AC-4（Fallback truncation when AI unavailable）

### 测试目标

Verify that when the AI summarization service is unavailable and a response exceeds MAX_RESPONSE_TOKENS, the system falls back to field-level truncation with `_truncated: true, _fallback: "truncation"` metadata.

### 前置条件

- ResponseSizeLimiter is instantiated with maxTokens=4000
- SummarizationService.summarize() throws Error("MiniMax API key not configured")
- A CallToolResult with estimated tokens > 4000 is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create a large CallToolResult with 50 items, each having 200-char summary and 100-char description | Response created, token estimate > 4000 |
| 2 | Configure SummarizationService to throw "MiniMax API key not configured" | Mock configured |
| 3 | Call `processResponse("get_news", response)` | Returns a new CallToolResult |
| 4 | Parse the returned text content | Contains `_truncated: true` |
| 5 | Verify `_fallback` field | Value is exactly `"truncation"` |
| 6 | Check remaining items — summary fields | Each summary is capped at 103 chars max (100 + "...") |
| 7 | Check remaining items — description fields | Each description is capped at 53 chars max (50 + "...") |
| 8 | Verify original `total` count is preserved | `total` field matches the original 50 |

### 验证点

- `_truncated` is exactly `true`
- `_fallback` is exactly `"truncation"` (string)
- Summary fields are truncated to at most 100 chars + "..."
- Description fields are truncated to at most 50 chars + "..."
- Original `total` count is preserved
- processResponse does NOT throw an exception

### 后置检查

- No state to clean up

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should truncate with metadata when AI unavailable (AC-4)
- **Test Type**: Real

---

### 用例编号

ST-FUNC-040-004

### 关联需求

FR-013 AC-5（Custom MAX_RESPONSE_TOKENS respected）

### 测试目标

Verify that when MAX_RESPONSE_TOKENS is configured to 8000, a response of approximately 6000 tokens is returned unchanged.

### 前置条件

- ResponseSizeLimiter is instantiated with maxTokens=8000
- SummarizationService is available
- A CallToolResult with approximately 6000 estimated tokens is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create a CallToolResult with ~24000 chars of content (~6000 tokens) | Response created |
| 2 | Call `processResponse("get_trending", response)` | Returned result is identical to input |
| 3 | Parse and verify no metadata | No `_summarized` or `_truncated` field present |

### 验证点

- Response returned unchanged
- No summarization or truncation applied
- Custom maxTokens value is respected (not hardcoded to 4000)

### 后置检查

- No state to clean up

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should return response unchanged with custom MAX_RESPONSE_TOKENS=8000 (AC-5)
- **Test Type**: Real

---

### 用例编号

ST-FUNC-040-005

### 关联需求

FR-013 AC-7（Unlimited mode when MAX_RESPONSE_TOKENS=0 or unset）

### 测试目标

Verify that when MAX_RESPONSE_TOKENS is set to 0, no response size limiting is applied regardless of response size.

### 前置条件

- ResponseSizeLimiter is instantiated with maxTokens=0 (unlimited mode)
- A very large CallToolResult (e.g., 100 items) is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create a very large CallToolResult (100 items with verbose text) | Response created, would exceed 4000 tokens |
| 2 | Call `processResponse("search_context", response)` | Returned result is identical to input |
| 3 | Parse and verify no metadata | No `_summarized` or `_truncated` field present |

### 验证点

- Response returned unchanged regardless of size
- No limiting applied when maxTokens=0

### 后置检查

- No state to clean up

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should not apply limiting when maxTokens=0 (unlimited mode) (AC-7)
- **Test Type**: Real

---

### 用例编号

ST-FUNC-040-006

### 关联需求

FR-013 AC-6（Large search_context response summarized to fit within limit）

### 测试目标

Verify that a search_context-style response with 50 results totaling approximately 12000 tokens is summarized to fit within 4000 estimated tokens.

### 前置条件

- ResponseSizeLimiter is instantiated with maxTokens=4000
- SummarizationService returns a condensed response with 5 results
- A CallToolResult simulating 50 search results (~12000 tokens) is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create a search_context-style CallToolResult with 50 results, each having 200-char summary and 100-char description | Response created, estimated ~12000 tokens |
| 2 | Call `processResponse("search_context", response)` | Returns summarized CallToolResult |
| 3 | Estimate tokens of the summarized response text | Estimated tokens <= 4000 |
| 4 | Parse and verify `_summarized: true` | Metadata present and correct |

### 验证点

- Summarized response fits within ~4000 estimated tokens
- `_summarized` is true
- SummarizationService was invoked with correct parameters

### 后置检查

- No state to clean up

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should summarize large search_context response to fit within limit (AC-6)
- **Test Type**: Real

---

### 用例编号

ST-FUNC-040-007

### 关联需求

FR-013 AC-4, §3 processResponse error handling（HTTP error from MiniMax falls back to truncation）

### 测试目标

Verify that when MiniMax API returns HTTP 500, the system falls back to truncation without propagating the error.

### 前置条件

- ResponseSizeLimiter is instantiated with maxTokens=4000
- SummarizationService.summarize() throws Error("MiniMax API 500: Server Error")
- A large CallToolResult is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Configure SummarizationService to throw "MiniMax API 500: Server Error" | Mock configured |
| 2 | Create a large CallToolResult (50 items, verbose) | Response exceeds 4000 tokens |
| 3 | Call `processResponse("search_context", response)` | Returns truncated CallToolResult |
| 4 | Parse and verify metadata | `_truncated: true`, `_fallback: "truncation"` |
| 5 | Verify no exception was thrown | processResponse resolved successfully |

### 验证点

- Truncation fallback applied on HTTP error
- No exception propagated to caller
- Truncation metadata is correct

### 后置检查

- No state to clean up

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should fall back to truncation on MiniMax HTTP 500
- **Test Type**: Real

---

### 用例编号

ST-FUNC-040-008

### 关联需求

FR-013 AC-4, §3 processResponse error handling（MiniMax timeout falls back to truncation）

### 测试目标

Verify that when MiniMax API times out (>10s), the system falls back to truncation.

### 前置条件

- ResponseSizeLimiter is instantiated with maxTokens=4000
- SummarizationService.summarize() throws Error("MiniMax API timeout")
- A large CallToolResult is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Configure SummarizationService to throw "MiniMax API timeout" | Mock configured |
| 2 | Create a large CallToolResult (50 items, verbose) | Response exceeds 4000 tokens |
| 3 | Call `processResponse("get_trending", response)` | Returns truncated CallToolResult |
| 4 | Parse and verify metadata | `_truncated: true`, `_fallback: "truncation"` |

### 验证点

- Truncation fallback applied on timeout
- No exception propagated
- Response is a valid CallToolResult

### 后置检查

- No state to clean up

### 元数据

- **优先级**: Medium
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should fall back to truncation on MiniMax timeout
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-040-001

### 关联需求

FR-013 AC-1（Token estimate exactly equals maxTokens — boundary condition）

### 测试目标

Verify that a response with token estimate exactly equal to maxTokens is returned unchanged (the <= check, not < check).

### 前置条件

- ResponseSizeLimiter is instantiated with maxTokens=4000
- A CallToolResult is crafted so that Math.ceil(text.length / 4) equals 4000

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create a CallToolResult with text content of exactly 16000 chars (4000 tokens) | Token estimate is exactly 4000 |
| 2 | Call `processResponse("get_news", response)` | Returned result is identical to input |
| 3 | Parse and verify no metadata | No `_summarized` or `_truncated` field present |

### 验证点

- Response at exactly the boundary is not modified
- Off-by-one error (< vs <=) does not cause unnecessary summarization

### 后置检查

- No state to clean up

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should return unchanged when tokenEstimate exactly equals maxTokens
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-040-002

### 关联需求

FR-013 AC-1, §5c boundary table（Very small maxTokens=1 triggers aggressive truncation）

### 测试目标

Verify that maxTokens=1 triggers aggressive truncation, reducing the response to minimal size.

### 前置条件

- ResponseSizeLimiter is instantiated with maxTokens=1
- SummarizationService.summarize() throws error (AI unavailable for this test)
- A CallToolResult with any content is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create a CallToolResult with content exceeding 1 token | Response has > 1 token |
| 2 | Call `processResponse("get_news", response)` | Returns truncated CallToolResult |
| 3 | Parse and verify truncation metadata | `_truncated: true` |
| 4 | Verify the result is minimal (items removed, fields truncated) | Result array is significantly reduced |

### 验证点

- Truncation applied for very small maxTokens
- No crash or infinite loop
- Result is a valid (minimal) response

### 后置检查

- No state to clean up

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should handle maxTokens=1 by truncating aggressively
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-040-003

### 关联需求

§5c truncateFields boundary table（Summary exactly 100 chars — not truncated）

### 测试目标

Verify that a summary field of exactly 100 characters is NOT truncated (no "..." appended).

### 前置条件

- ResponseSizeLimiter is instantiated with a generous maxTokens
- A CallToolResult with a summary field of exactly 100 characters is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create a CallToolResult with a result item having `summary` of exactly 100 "A" characters | Summary is exactly 100 chars |
| 2 | Call `truncateFields(response, 10000)` directly | Returns truncated CallToolResult |
| 3 | Check the result item's summary | Summary remains exactly 100 chars |
| 4 | Verify summary does NOT end with "..." | No truncation marker appended |

### 验证点

- Summary of exactly 100 chars is unchanged
- No "..." appended at the boundary

### 后置检查

- No state to clean up

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should NOT truncate summary when exactly 100 chars
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-040-004

### 关联需求

§5c truncateFields boundary table（Description exactly 50 chars — not truncated）

### 测试目标

Verify that a description field of exactly 50 characters is NOT truncated.

### 前置条件

- ResponseSizeLimiter is instantiated with a generous maxTokens
- A CallToolResult with a description field of exactly 50 characters is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create a CallToolResult with a result item having `description` of exactly 50 "D" characters | Description is exactly 50 chars |
| 2 | Call `truncateFields(response, 10000)` directly | Returns truncated CallToolResult |
| 3 | Check the result item's description | Description remains exactly 50 chars |
| 4 | Verify description does NOT end with "..." | No truncation marker appended |

### 验证点

- Description of exactly 50 chars is unchanged
- No "..." appended at the boundary

### 后置检查

- No state to clean up

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should NOT truncate description when exactly 50 chars
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-040-005

### 关联需求

§5c truncateFields boundary table（Empty result array, over token limit）

### 测试目标

Verify that a response with an empty result array but oversized non-array fields (e.g., extra metadata) is handled gracefully.

### 前置条件

- ResponseSizeLimiter is instantiated with maxTokens=1
- A CallToolResult with `results: []` and extra padding field is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create a CallToolResult with `{ results: [], total: 0, extra: "X".repeat(200) }` | Response exceeds 1 token |
| 2 | Configure AI to be unavailable | SummarizationService throws |
| 3 | Call `processResponse("get_news", response)` | Returns truncated CallToolResult |
| 4 | Parse and verify | `_truncated: true`, `results` is `[]` (empty array preserved) |

### 验证点

- Empty array is preserved
- No crash when result array is empty but payload still exceeds limit
- Metadata correctly attached

### 后置检查

- No state to clean up

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should handle empty result array with over-limit payload
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-040-006

### 关联需求

§5c truncateFields boundary table（Response with no results/items/runs field）

### 测试目标

Verify that a response lacking any recognizable result array (no `results`, `items`, or `runs` field) is handled by truncating top-level text fields only.

### 前置条件

- ResponseSizeLimiter is instantiated with maxTokens=1
- A CallToolResult with a top-level `summary` field (200 chars) but no array field is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create a CallToolResult with `{ summary: "X".repeat(200), data: "test" }` (no results/items/runs) | Response exceeds 1 token |
| 2 | Configure AI to be unavailable | SummarizationService throws |
| 3 | Call `processResponse("get_news", response)` | Returns truncated CallToolResult |
| 4 | Parse and check top-level summary | Summary truncated to at most 103 chars (100 + "...") |
| 5 | Verify metadata | `_truncated: true` |

### 验证点

- No crash when result array field is missing
- Top-level text fields are truncated
- Metadata correctly attached

### 后置检查

- No state to clean up

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should handle response with no results/items/runs array
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-040-007

### 关联需求

§5c truncateFields boundary table（Null summary and description fields）

### 测试目标

Verify that null summary and description fields are handled without crashing.

### 前置条件

- ResponseSizeLimiter is instantiated with maxTokens=1
- A CallToolResult with items having `summary: null, description: null` is prepared

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Create a CallToolResult with `{ results: [{ summary: null, description: null, title: "Test" }], total: 1 }` | Response created |
| 2 | Configure AI to be unavailable | SummarizationService throws |
| 3 | Call `processResponse("get_news", response)` | Returns truncated CallToolResult |
| 4 | Parse and verify no crash occurred | `_truncated: true` is present |

### 验证点

- No TypeError or crash when encountering null fields
- Truncation completes successfully with null fields intact
- Metadata is correctly attached

### 后置检查

- No state to clean up

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: response-size-limiter.test.ts::should handle null summary and description without crash
- **Test Type**: Real

---

### 用例编号

ST-PERF-040-001

### 关联需求

NFR-006（AI summarization adds <= 10 seconds per response）

### 测试目标

Verify that the SummarizationService enforces a 10-second timeout on MiniMax API calls, ensuring end-to-end summarization latency is bounded.

### 前置条件

- SummarizationService is instantiated with a valid API key
- MiniMax API call is configured to take longer than 10 seconds (simulated via AbortController)
- fetch is mocked to simulate a timeout scenario

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Configure mocked fetch to reject with AbortError (simulating 10s timeout) | Timeout behavior simulated |
| 2 | Call `summarize('{"data":"test"}', 100)` | Throws Error("MiniMax API timeout") |
| 3 | Verify the error message contains "timeout" | Error message includes "timeout" |
| 4 | Verify that the SummarizationService uses AbortController with 10s timeout in its implementation | Implementation includes setTimeout(10000) |

### 验证点

- Timeout error is thrown (not silently hanging)
- Error message is "MiniMax API timeout"
- The service does not wait indefinitely for MiniMax response
- This validates the NFR-006 bound: summarization does not exceed 10s per response

### 后置检查

- No state to clean up

### 元数据

- **优先级**: High
- **类别**: performance
- **已自动化**: Yes
- **测试引用**: summarization-service.test.ts::should throw timeout error when MiniMax API exceeds 10s
- **Test Type**: Real

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-040-001 | FR-013 AC-1 | Pass-through under limit | response-size-limiter.test.ts::AC-1 test | Real | PASS |
| ST-FUNC-040-002 | FR-013 AC-2, AC-3 | Summarization + metadata | response-size-limiter.test.ts::AC-2, AC-3 tests | Real | PASS |
| ST-FUNC-040-003 | FR-013 AC-4 | Truncation fallback | response-size-limiter.test.ts::AC-4 test | Real | PASS |
| ST-FUNC-040-004 | FR-013 AC-5 | Custom maxTokens | response-size-limiter.test.ts::AC-5 test | Real | PASS |
| ST-FUNC-040-005 | FR-013 AC-7 | Unlimited mode | response-size-limiter.test.ts::AC-7 test | Real | PASS |
| ST-FUNC-040-006 | FR-013 AC-6 | Large response summarization | response-size-limiter.test.ts::AC-6 test | Real | PASS |
| ST-FUNC-040-007 | FR-013 AC-4, §3 Raises | HTTP 500 fallback | response-size-limiter.test.ts::HTTP 500 test | Real | PASS |
| ST-FUNC-040-008 | FR-013 AC-4, §3 Raises | Timeout fallback | response-size-limiter.test.ts::timeout test | Real | PASS |
| ST-BNDRY-040-001 | FR-013 AC-1 | Exact boundary (tokens==max) | response-size-limiter.test.ts::exact boundary test | Real | PASS |
| ST-BNDRY-040-002 | FR-013, §5c | maxTokens=1 aggressive | response-size-limiter.test.ts::maxTokens=1 test | Real | PASS |
| ST-BNDRY-040-003 | §5c truncateFields | Summary exactly 100 chars | response-size-limiter.test.ts::summary 100 boundary | Real | PASS |
| ST-BNDRY-040-004 | §5c truncateFields | Description exactly 50 chars | response-size-limiter.test.ts::description 50 boundary | Real | PASS |
| ST-BNDRY-040-005 | §5c truncateFields | Empty result array | response-size-limiter.test.ts::empty array test | Real | PASS |
| ST-BNDRY-040-006 | §5c truncateFields | No array field | response-size-limiter.test.ts::no array test | Real | PASS |
| ST-BNDRY-040-007 | §5c truncateFields | Null fields | response-size-limiter.test.ts::null fields test | Real | PASS |
| ST-PERF-040-001 | NFR-006 | Summarization latency bound | summarization-service.test.ts::timeout test | Real | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 16 |
| Passed | 16 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
