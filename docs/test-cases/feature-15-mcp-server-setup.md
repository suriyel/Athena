# 测试用例集: MCP Server setup (Express + SDK)

**Feature ID**: 15
**关联需求**: FR-001, FR-002, FR-003, FR-004 (MCP transport layer)
**日期**: 2026-03-22
**测试标准**: ISO/IEC/IEEE 29119-3
**模板版本**: 1.0

## 摘要

| 类别 | 用例数 |
|------|--------|
| functional | 3 |
| boundary | 2 |
| **合计** | **5** |

---

### 用例编号

ST-FUNC-015-001

### 关联需求

FR-001（Unified Semantic Search — MCP transport layer）

### 测试目标

验证 POST /mcp 发送 MCP initialize 消息后，服务器返回有效的 MCP 初始化响应和会话 ID

### 前置条件

- MCP 服务器已启动，监听端口
- 无活跃 MCP 会话

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 发送 POST /mcp 请求，body 为 `{jsonrpc:"2.0",id:1,method:"initialize",params:{protocolVersion:"2025-03-26",capabilities:{},clientInfo:{name:"test",version:"1.0"}}}` | 返回 HTTP 200 |
| 2 | 检查响应头 `mcp-session-id` | 存在且为非空 UUID 字符串 |
| 3 | 检查响应体 | 包含 `serverInfo`（name="athena", version="1.0.0"）和 `protocolVersion` 字段 |

### 验证点

- HTTP 状态码为 200
- `mcp-session-id` 响应头存在且格式为 UUID
- 响应体包含 `serverInfo.name = "athena"`
- 响应体包含 `protocolVersion`

### 后置检查

- 会话已创建并可用于后续请求

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/mcp-server-setup.test.ts::should handle MCP initialize and return session ID
- **Test Type**: Real

---

### 用例编号

ST-FUNC-015-002

### 关联需求

FR-001（Unified Semantic Search — MCP SSE transport）

### 测试目标

验证已初始化会话后，GET /mcp 请求能建立 SSE 流

### 前置条件

- MCP 服务器已启动
- 已通过 POST /mcp initialize 创建有效会话，获得 session ID

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 发送 POST /mcp initialize 请求 | 返回 200 和 mcp-session-id |
| 2 | 使用获得的 session ID 发送 GET /mcp，Accept: text/event-stream | 返回 HTTP 200 |
| 3 | 检查响应 Content-Type | 包含 `text/event-stream` |

### 验证点

- GET /mcp 返回 HTTP 200
- Content-Type 头包含 `text/event-stream`
- SSE 连接已建立

### 后置检查

- 关闭 SSE 连接

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/mcp-server-setup.test.ts::should establish SSE stream for GET with valid session
- **Test Type**: Real

---

### 用例编号

ST-FUNC-015-003

### 关联需求

FR-001（MCP session management — invalid session）

### 测试目标

验证使用无效会话 ID 发送 POST /mcp 请求时返回 HTTP 400 和 JSON-RPC 错误

### 前置条件

- MCP 服务器已启动
- 不存在 ID 为 "nonexistent-uuid" 的会话

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 发送 POST /mcp，body 为 `{jsonrpc:"2.0",id:2,method:"tools/list"}`，header `mcp-session-id: nonexistent-uuid` | 返回 HTTP 400 |
| 2 | 检查响应体 | JSON-RPC 错误，code=-32600，message="Invalid or missing session ID" |

### 验证点

- HTTP 状态码为 400
- 响应体 `jsonrpc` 为 "2.0"
- 响应体 `error.code` 为 -32600
- 响应体 `error.message` 为 "Invalid or missing session ID"

### 后置检查

- 无

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/mcp-server-setup.test.ts::should return 400 for POST with invalid session ID
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-015-001

### 关联需求

FR-001（MCP transport — empty body boundary）

### 测试目标

验证 POST /mcp 发送空 body 时返回 400 Parse error

### 前置条件

- MCP 服务器已启动

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 发送 POST /mcp，body 为空对象 `{}`，Content-Type: application/json | 返回 HTTP 400 |
| 2 | 检查响应体 | JSON-RPC 错误，code=-32700，message="Parse error" |

### 验证点

- HTTP 状态码为 400
- 响应体 `error.code` 为 -32700
- 响应体 `error.message` 为 "Parse error"

### 后置检查

- 无

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/server/mcp-server-setup.test.ts::should return 400 for POST with empty body
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-015-002

### 关联需求

FR-001（MCP session lifecycle — delete and reuse）

### 测试目标

验证删除会话后使用旧会话 ID 的请求被拒绝

### 前置条件

- MCP 服务器已启动

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 发送 POST /mcp initialize 请求 | 返回 200 和 session ID |
| 2 | 发送 DELETE /mcp，header `mcp-session-id` 为步骤 1 的 session ID | 返回 HTTP 200 |
| 3 | 使用步骤 1 的 session ID 发送 POST /mcp `{jsonrpc:"2.0",id:2,method:"tools/list"}` | 返回 HTTP 400 |
| 4 | 检查步骤 3 响应体 | JSON-RPC 错误，message="Invalid or missing session ID" |

### 验证点

- DELETE 返回 200
- 后续使用已删除 session ID 的请求返回 400
- 错误消息为 "Invalid or missing session ID"

### 后置检查

- 会话已从服务器移除

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/server/mcp-server-setup.test.ts::should reject requests after session is deleted
- **Test Type**: Real

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-015-001 | FR-001 | VS-1: POST /mcp initialize → valid response + session ID | should handle MCP initialize and return session ID | Real | PASS |
| ST-FUNC-015-002 | FR-001 | VS-2: GET /mcp with session → SSE stream | should establish SSE stream for GET with valid session | Real | PASS |
| ST-FUNC-015-003 | FR-001 | VS-3: Invalid session ID → HTTP 400 error | should return 400 for POST with invalid session ID | Real | PASS |
| ST-BNDRY-015-001 | FR-001 | VS-3 (boundary: empty body) | should return 400 for POST with empty body | Real | PASS |
| ST-BNDRY-015-002 | FR-001 | VS-3 (boundary: deleted session reuse) | should reject requests after session is deleted | Real | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 5 |
| Passed | 5 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
