# 测试用例集: Health Check Endpoint (NFR-005)

**Feature ID**: 33
**关联需求**: NFR-005
**日期**: 2026-04-03
**测试标准**: ISO/IEC/IEEE 29119-3
**模板版本**: 1.0

---

## 摘要

| 类别 | 用例数 |
|------|--------|
| functional | 5 |
| boundary | 2 |
| **合计** | **7** |

---

### 用例编号

ST-FUNC-033-001

### 关联需求

NFR-005（Health check endpoint — AC-1: both components healthy）

### 测试目标

验证当 DB 已连接且 embedding 服务可用时，GET /health 返回 HTTP 200 并包含 `{status: 'ok', components: {db: 'ok', embedding: 'ok'}, uptime: <number>}` 的 JSON 响应体。

### 前置条件

- Athena MCP Server 已启动，监听 port 3000
- PostgreSQL 容器已启动且可连接（DATABASE_URL 环境变量已设置且有效）
- DASHSCOPE_API_KEY 环境变量已设置为非空字符串

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | `curl -s -i http://localhost:3000/health` | 连接成功，开始接收响应 |
| 2 | 检查 HTTP 响应状态码 | 状态码为 200 |
| 3 | 检查响应 Content-Type 头 | Content-Type 包含 `application/json` |
| 4 | 解析响应 JSON，检查 `status` 字段 | `status` 等于 `"ok"` |
| 5 | 检查 `components.db` 字段 | 值为 `"ok"` |
| 6 | 检查 `components.embedding` 字段 | 值为 `"ok"` |
| 7 | 检查 `uptime` 字段 | 字段存在且为 number 类型，值 >= 0 |

### 验证点

- HTTP 状态码 = 200
- Content-Type = application/json
- `status` = `"ok"`
- `components.db` = `"ok"`
- `components.embedding` = `"ok"`
- `uptime` 为 number 且 >= 0

### 后置检查

- 无需清理；服务继续运行供后续用例使用

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/health-checker.test.ts::T01, src/server/mcp-server-setup.test.ts::T07
- **Test Type**: Real

---

### 用例编号

ST-FUNC-033-002

### 关联需求

NFR-005（Health check endpoint — AC-2: DB disconnected returns degraded）

### 测试目标

验证当 DB 连接失败时，GET /health 仍返回 HTTP 200，且响应体中 `status` 为 `'degraded'`，`components.db` 为 `'error'`。

### 前置条件

- Athena MCP Server 已启动，监听 port 3000
- DB 连接不可用的场景通过单元测试模拟（vitest + vi.mock）验证（AC-2 的黑盒验证见 ST-FUNC-033-004 通过停止 PostgreSQL 容器实现）
- DASHSCOPE_API_KEY 已设置

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 运行单元测试：`npx vitest run src/server/health-checker.test.ts --reporter=verbose` | 测试套件开始执行 |
| 2 | 验证 "DB disconnected → degraded" 测试用例通过 | 测试描述含 "degraded" 且 DB error 场景通过 |
| 3 | 验证测试用例中 `status` 为 `'degraded'` | 断言通过，`components.db` = `'error'`, `components.embedding` = `'ok'` |
| 4 | 验证 HTTP 状态码不会是 500 或 503 | 整个测试套件（包含 HTTP 路由测试）100% 通过 |

### 验证点

- 所有 health-checker 测试用例通过
- DB 失败场景下 `status` = `"degraded"`
- `components.db` = `"error"` 而非 `"ok"`
- 响应体中 `uptime` 字段仍然存在

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/health-checker.test.ts::T02, src/server/mcp-server-setup.test.ts::T08
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-033-003

### 关联需求

NFR-005（Health check endpoint — always returns HTTP 200 regardless of component status）

### 测试目标

验证 /health 端点无论组件状态如何，始终返回 HTTP 200（不返回 5xx），包括 degraded 状态和 check() 方法抛出异常的防御性场景。

### 前置条件

- Athena MCP Server 已启动，监听 port 3000
- 实时 GET /health 调用（Real HTTP）

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/health` | 输出 "200" |
| 2 | 重复调用 3 次，检查每次返回码 | 每次均为 200 |
| 3 | 运行 mcp-server-setup 测试验证 degraded 路径：`npx vitest run src/server/mcp-server-setup.test.ts --reporter=verbose` | 包含 "degraded" 的 HTTP 测试用例通过 |
| 4 | 验证 check() 抛出异常时（T09）路由仍返回 200 | 对应测试用例通过 |

### 验证点

- 实时 /health 端点每次调用均返回 HTTP 200
- Degraded 状态下仍为 200（非 503/500）
- 防御性 catch 路径产生 HTTP 200 with `status: 'degraded'`

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/mcp-server-setup.test.ts::T08, T09
- **Test Type**: Real

---

### 用例编号

ST-FUNC-033-004

### 关联需求

NFR-005（Health check endpoint — AC-2: real DB disconnection scenario）

### 测试目标

通过实时 HTTP 调用验证：当 PostgreSQL 停止时，GET /health 返回 HTTP 200 且 `{status: 'degraded', components: {db: 'error', ...}}`。

### 前置条件

- Athena MCP Server 已启动，监听 port 3000，使用真实 DATABASE_URL
- DASHSCOPE_API_KEY 已设置

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | `docker stop postgres` | PostgreSQL 容器已停止 |
| 2 | `curl -s http://localhost:3000/health` | 返回 JSON 响应 |
| 3 | 检查 HTTP 状态码 | 状态码为 200 |
| 4 | 检查响应 JSON 的 `status` 字段 | `status` = `"degraded"` |
| 5 | 检查 `components.db` 字段 | `"error"` |
| 6 | 检查 `components.embedding` 字段 | `"ok"`（DASHSCOPE_API_KEY 仍然存在） |
| 7 | 检查 `uptime` 字段 | 字段存在且为 number >= 0 |
| 8 | `docker start postgres && sleep 3` | PostgreSQL 恢复正常 |
| 9 | `curl -s http://localhost:3000/health` | `status` 恢复为 `"ok"` |

### 验证点

- DB 停止时 HTTP 状态码仍为 200（非 5xx）
- `status` = `"degraded"` 当 DB 不可达
- `components.db` = `"error"`
- `components.embedding` = `"ok"` （key 存在）
- `uptime` 字段始终存在
- DB 恢复后 status 重新变为 `"ok"`

### 后置检查

- 确认 PostgreSQL 已通过 `docker start postgres` 重新启动
- 验证：`PGPASSWORD=athena psql -U athena -h localhost -d athena -c 'SELECT 1'` 连接成功

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: N/A (real-environment HTTP test)
- **Test Type**: Real

---

### 用例编号

ST-FUNC-033-005

### 关联需求

NFR-005（Health check endpoint — uptime field and Content-Type）

### 测试目标

验证 /health 响应始终包含 `uptime` 数字字段，且 Content-Type 头为 `application/json`。

### 前置条件

- Athena MCP Server 已启动，监听 port 3000
- PostgreSQL 已连接，DASHSCOPE_API_KEY 已设置

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | `curl -s -D - http://localhost:3000/health` | 显示响应头和响应体 |
| 2 | 在响应头中查找 Content-Type | Content-Type 头包含 `application/json` |
| 3 | 解析响应 JSON，获取 `uptime` 字段 | 字段存在 |
| 4 | 验证 `uptime` 类型为 number | `typeof uptime === 'number'` 且值 >= 0 |
| 5 | 等待 1 秒后再次调用 GET /health | 第二次响应的 `uptime` 值 >= 第一次（进程时间递增） |

### 验证点

- Content-Type = `application/json` (or `application/json; charset=utf-8`)
- `uptime` 字段存在于响应 JSON
- `uptime` 为 number 类型，>= 0
- `uptime` 随时间单调递增

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/mcp-server-setup.test.ts::T10, T11
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-033-001

### 关联需求

NFR-005（Health check endpoint — boundary: DASHSCOPE_API_KEY empty string）

### 测试目标

验证 embedding 检查的边界条件：当 DASHSCOPE_API_KEY 为空字符串时，`checkEmbedding()` 返回 `'error'`（空字符串不应被视为有效 key）。

### 前置条件

- vitest 测试环境可运行
- 测试用例 T05 已存在于 health-checker.test.ts

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | `npx vitest run src/server/health-checker.test.ts --reporter=verbose` | 测试套件开始执行 |
| 2 | 找到描述包含 "empty string" 或 DASHSCOPE_API_KEY='' 的测试用例 | 测试用例存在 |
| 3 | 验证测试用例通过 | 断言 embedding 为 `'error'`，整体 status 为 `'degraded'` |

### 验证点

- DASHSCOPE_API_KEY='' 时 embedding 状态 = `"error"`
- 该场景下整体 status = `"degraded"`
- 空字符串边界被正确处理（falsy check 有效）

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/server/health-checker.test.ts::T05
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-033-002

### 关联需求

NFR-005（Health check endpoint — boundary: DASHSCOPE_API_KEY single character）

### 测试目标

验证单字符 API key（`'x'`）被视为有效（`'ok'`），确认实现使用 truthy 检查而非 length > 1 检查。

### 前置条件

- vitest 测试环境可运行
- 测试用例 T06 已存在于 health-checker.test.ts

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | `npx vitest run src/server/health-checker.test.ts --reporter=verbose` | 测试套件开始执行 |
| 2 | 找到描述包含单字符 key 场景的测试用例 | 测试用例存在 |
| 3 | 验证 DASHSCOPE_API_KEY='x' 时 embedding = `'ok'` | 断言通过 |

### 验证点

- DASHSCOPE_API_KEY='x' 时 embedding 状态 = `"ok"`
- 不存在 off-by-one 错误（length >= 1 被视为有效）

### 后置检查

- 无需清理

### 元数据

- **优先级**: Low
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/server/health-checker.test.ts::T06
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|-----------|------|
| ST-FUNC-033-001 | NFR-005 | verification_step[0]: Given DB is connected and embedding service is reachable, when GET /health is called, then response is 200 with {status: 'ok', components: {db: 'ok', embedding: 'ok'}, uptime: <number>} | health-checker.test.ts::T01, mcp-server-setup.test.ts::T07 | Real | PASS |
| ST-FUNC-033-002 | NFR-005 | verification_step[1]: Given DB is disconnected, when GET /health is called, then response is 200 with {status: 'degraded', components: {db: 'error', embedding: 'ok'}} | health-checker.test.ts::T02, mcp-server-setup.test.ts::T08 | Mock | PASS |
| ST-FUNC-033-003 | NFR-005 | AC-1+AC-2: always HTTP 200 regardless of component status | mcp-server-setup.test.ts::T08, T09 | Real | PASS |
| ST-FUNC-033-004 | NFR-005 | AC-2: real DB disconnection — GET /health returns degraded | N/A (real HTTP test) | Real | PASS |
| ST-FUNC-033-005 | NFR-005 | uptime field present; Content-Type application/json | mcp-server-setup.test.ts::T10, T11 | Real | PASS |
| ST-BNDRY-033-001 | NFR-005 | DASHSCOPE_API_KEY='' → embedding='error' (boundary) | health-checker.test.ts::T05 | Mock | PASS |
| ST-BNDRY-033-002 | NFR-005 | DASHSCOPE_API_KEY='x' → embedding='ok' (boundary) | health-checker.test.ts::T06 | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 4 |
| Passed | 4 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
