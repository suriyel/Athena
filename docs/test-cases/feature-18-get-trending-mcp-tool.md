# 测试用例集: get_trending MCP tool (FR-002)

**Feature ID**: 18
**关联需求**: FR-002
**日期**: 2026-03-22
**测试标准**: ISO/IEC/IEEE 29119-3
**模板版本**: 1.0

## 摘要

| 类别 | 用例数 |
|------|--------|
| functional | 3 |
| boundary | 3 |
| security | 1 |
| **合计** | **7** |

---

### 用例编号

ST-FUNC-018-001

### 关联需求

FR-002（GitHub Trending Projects Query）

### 测试目标

验证 get_trending() 默认返回带有全部必需字段（name, description, url, stars, weeklyGrowth, topics）的 trending 仓库列表。

### 前置条件

- QueryService 已实例化，注入 TrendingRepository 和 ContentRepository
- TrendingRepository 中存在 trending 数据
- ContentRepository 中存在匹配的内容记录

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 get_trending()（无参数） | 方法使用默认参数 limit=10, offset=0 调用 QueryService.getTrending |
| 2 | 检查返回结果的 results 数组 | results 为非空数组，长度不超过 10 |
| 3 | 检查每个 result 的字段 | 每个结果包含 name (string), description (string\|null), url (string), stars (number), weeklyGrowth (number), topics (string[]) |
| 4 | 检查返回结果的 total 字段 | total 为大于 0 的数字 |

### 验证点

- 无参数调用时默认 limit=10, offset=0
- 返回的每个 TrendingResultItem 包含 6 个字段：name, description, url, stars, weeklyGrowth, topics
- 结果以 MCP content 格式返回：`{content: [{type: "text", text: JSON.stringify(result)}]}`

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/mcp-tools.test.ts::should apply default limit=10 and offset=0 when no params provided, src/services/query-service-get-trending.test.ts::should return trending items enriched with content details
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-018-002

### 关联需求

FR-002（GitHub Trending Projects Query）

### 测试目标

验证 get_trending(limit=-1) 返回 MCP 错误 "invalid parameter: limit must be a positive integer"。

### 前置条件

- MCP tool handler 已注册
- ParameterValidator 可用

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 get_trending({limit: -1}) | ParameterValidator.validatePagination 抛出错误 |
| 2 | 检查错误消息 | 错误消息为 "invalid parameter: limit must be a positive integer" |
| 3 | 检查 QueryService.getTrending 是否被调用 | getTrending 未被调用（验证在委托前已拦截） |

### 验证点

- 错误消息完全匹配 "invalid parameter: limit must be a positive integer"
- QueryService.getTrending 不被调用
- 错误类型为 Error（MCP 框架转换为 MCP error response）

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/mcp-tools.test.ts::should throw validation error when limit is -1
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-018-003

### 关联需求

FR-002（GitHub Trending Projects Query）

### 测试目标

验证 get_trending({offset: -5}) 返回 MCP 错误 "invalid parameter: offset must be a non-negative integer"。

### 前置条件

- MCP tool handler 已注册
- ParameterValidator 可用

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 get_trending({offset: -5}) | ParameterValidator.validatePagination 抛出错误 |
| 2 | 检查错误消息 | 错误消息为 "invalid parameter: offset must be a non-negative integer" |
| 3 | 检查 QueryService.getTrending 是否被调用 | getTrending 未被调用 |

### 验证点

- 错误消息完全匹配 "invalid parameter: offset must be a non-negative integer"
- QueryService.getTrending 不被调用

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/mcp-tools.test.ts::should throw validation error when offset is -5
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-018-001

### 关联需求

FR-002（GitHub Trending Projects Query）

### 测试目标

验证当数据库中无 trending 数据时，get_trending() 返回 {results: [], total: 0}。

### 前置条件

- QueryService 已实例化
- TrendingRepository.findTrending 返回空数组（模拟空数据库）

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 getTrending(10, 0)，TrendingRepository 返回 [] | 方法返回 TrendingResult 对象 |
| 2 | 检查 results 字段 | results 为空数组 [] |
| 3 | 检查 total 字段 | total === 0 |

### 验证点

- results 严格等于空数组 []
- total 严格等于 0
- ContentRepository.findByUrl 未被调用（因为无 trending item 需要enrichment）

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/services/query-service-get-trending.test.ts::should return empty results when no trending data exists
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-018-002

### 关联需求

FR-002（GitHub Trending Projects Query）

### 测试目标

验证当 ContentRepository 未找到 trending URL 对应的内容记录时，系统使用 fallback 值（从 URL 提取名称、null description、空 topics）。

### 前置条件

- TrendingRepository 返回 1 个 trending item
- ContentRepository.findByUrl 对该 URL 返回 null

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 getTrending(10, 0)，ContentRepository.findByUrl 返回 null | 方法返回包含 1 个结果的 TrendingResult |
| 2 | 检查 result.name | name 为 "owner/repo" 格式（从 URL 提取） |
| 3 | 检查 result.description | description 为 null |
| 4 | 检查 result.topics | topics 为空数组 [] |

### 验证点

- name 通过 extractNameFromUrl 从 repoUrl 提取，格式为 "owner/repo"
- description 为 null（而非 undefined 或空字符串）
- topics 为空数组 []（而非 null 或 undefined）
- 结果未被丢弃 — trending item 仍然包含在返回结果中

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/services/query-service-get-trending.test.ts::should use fallback values when content not found for trending URL
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-018-003

### 关联需求

FR-002（GitHub Trending Projects Query）

### 测试目标

验证 limit=0 和 limit=1.5（非正整数）均被 ParameterValidator 拒绝，返回正确的错误消息。

### 前置条件

- MCP tool handler 已注册
- ParameterValidator 可用

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 get_trending({limit: 0}) | 抛出 "invalid parameter: limit must be a positive integer" |
| 2 | 调用 get_trending({limit: 1.5}) | 抛出 "invalid parameter: limit must be a positive integer" |
| 3 | 检查两次调用中 QueryService.getTrending | 均未被调用 |

### 验证点

- limit=0 触发与 limit=-1 相同的错误消息
- limit=1.5（浮点数）触发与 limit=-1 相同的错误消息
- 边界值 limit=1 为最小有效值（不触发错误）

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/server/mcp-tools.test.ts::should throw validation error when limit is 0, src/server/mcp-tools.test.ts::should throw validation error when limit is a float
- **Test Type**: Mock

---

### 用例编号

ST-SEC-018-001

### 关联需求

FR-002（GitHub Trending Projects Query）

### 测试目标

验证所有用户输入参数（limit, offset）经过严格的类型和范围验证，防止非法值穿透到数据层。

### 前置条件

- MCP tool handler 已注册
- ParameterValidator 可用

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 get_trending({limit: -1}) | 错误: "invalid parameter: limit must be a positive integer" |
| 2 | 调用 get_trending({offset: -5}) | 错误: "invalid parameter: offset must be a non-negative integer" |
| 3 | 调用 get_trending({limit: 0}) | 错误: "invalid parameter: limit must be a positive integer" |
| 4 | 调用 get_trending({limit: 1.5}) | 错误: "invalid parameter: limit must be a positive integer" |
| 5 | 确认上述所有情况 QueryService.getTrending 均未被调用 | getTrending 调用次数为 0 |

### 验证点

- 负数 limit 被拒绝
- 负数 offset 被拒绝
- 零 limit 被拒绝
- 浮点数 limit 被拒绝
- 所有非法输入在到达 QueryService 之前被拦截

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: security
- **已自动化**: Yes
- **测试引用**: src/server/mcp-tools.test.ts::should throw validation error when limit is -1, src/server/mcp-tools.test.ts::should throw validation error when offset is -5, src/server/mcp-tools.test.ts::should throw validation error when limit is 0, src/server/mcp-tools.test.ts::should throw validation error when limit is a float
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-018-001 | FR-002 | Given trending data exists, when Agent calls get_trending(), then it returns top 10 repos each with name, description, url, stars, weeklyGrowth, and topics | src/server/mcp-tools.test.ts::default params, src/services/query-service-get-trending.test.ts::enriched content details | Mock | PASS |
| ST-FUNC-018-002 | FR-002 | Given get_trending(limit=-1) is called, then MCP error 'invalid parameter: limit must be a positive integer' is returned | src/server/mcp-tools.test.ts::limit is -1 | Mock | PASS |
| ST-FUNC-018-003 | FR-002 | Given get_trending(limit=-1) is called, then MCP error 'invalid parameter: limit must be a positive integer' is returned | src/server/mcp-tools.test.ts::offset is -5 | Mock | PASS |
| ST-BNDRY-018-001 | FR-002 | Given no trending data, when get_trending() is called, then it returns {results: [], total: 0} | src/services/query-service-get-trending.test.ts::empty results | Mock | PASS |
| ST-BNDRY-018-002 | FR-002 | Given trending data exists, when Agent calls get_trending(), then it returns top 10 repos each with name, description, url, stars, weeklyGrowth, and topics | src/services/query-service-get-trending.test.ts::fallback values | Mock | PASS |
| ST-BNDRY-018-003 | FR-002 | Given get_trending(limit=-1) is called, then MCP error 'invalid parameter: limit must be a positive integer' is returned | src/server/mcp-tools.test.ts::limit is 0, limit is float | Mock | PASS |
| ST-SEC-018-001 | FR-002 | Given get_trending(limit=-1) is called, then MCP error 'invalid parameter: limit must be a positive integer' is returned | src/server/mcp-tools.test.ts::all validation tests | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 0 |
| Passed | 0 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
