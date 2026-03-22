# 测试用例集: get_news MCP tool (FR-003, FR-004)

**Feature ID**: 19
**关联需求**: FR-003, FR-004
**日期**: 2026-03-22
**测试标准**: ISO/IEC/IEEE 29119-3
**模板版本**: 1.0

## 摘要

| 类别 | 用例数 |
|------|--------|
| functional | 4 |
| boundary | 3 |
| security | 1 |
| **合计** | **8** |

---

### 用例编号

ST-FUNC-019-001

### 关联需求

FR-003（News Query）

### 测试目标

验证 get_news() 默认返回带有全部必需字段（title, url, source, summary, date, tags）的新闻条目列表，按日期降序排列。

### 前置条件

- QueryService 已实例化，注入 ContentRepository
- 数据库中存在多条新闻记录，日期不同

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 get_news()（无参数） | handler 使用默认参数 limit=10, offset=0 调用 QueryService.getNews(undefined, undefined, 10, 0) |
| 2 | 检查返回结果的 content 格式 | 返回 `{content: [{type: "text", text: JSON.stringify(result)}]}` 格式 |
| 3 | 解析 JSON，检查 items 数组 | items 为非空数组，每个元素包含 title (string), url (string), source (string), summary (string\|null), date (string), tags (string[]) |
| 4 | 检查 total 字段 | total 为大于 0 的整数，反映匹配条目的总计数 |

### 验证点

- 无参数调用时默认 limit=10, offset=0
- 每个 NewsItem 包含 6 个字段：title, url, source, summary, date, tags
- 结果以 MCP content 格式返回

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/mcp-tools-get-news.test.ts::should return news items sorted by date desc with all required fields, src/services/query-service-get-news.test.ts::should map ContentItem fields to NewsItem fields
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-019-002

### 关联需求

FR-004（Model Updates Query）

### 测试目标

验证 get_news(type='model_updates', source='openai') 仅返回 OpenAI 来源的 model vendor 条目。

### 前置条件

- 数据库中存在多条来自不同来源（openai, anthropic, hackernews）的新闻记录
- QueryService 已注入 ContentRepository

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 get_news({type: 'model_updates', source: 'openai'}) | handler 调用 QueryService.getNews('model_updates', 'openai', 10, 0) |
| 2 | 解析返回 JSON，检查 items | 每个 item 的 source 均为 'openai' |
| 3 | 检查 total | total 仅反映匹配 model_updates + openai 的条目数 |

### 验证点

- type 和 source 参数均传递到 QueryService
- 返回结果仅包含 openai 来源条目
- hackernews 和 anthropic 条目不会出现在结果中

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/mcp-tools-get-news.test.ts::should pass type and source to QueryService when both provided, src/services/query-service-get-news.test.ts::[integration] should getNews against real PostgreSQL with source and type filters
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-019-003

### 关联需求

FR-003（News Query）

### 测试目标

验证 get_news(source='nonexistent_source') 返回 MCP 错误 "invalid parameter: unknown source 'nonexistent_source'"。

### 前置条件

- MCP tool handler 已注册
- ParameterValidator 可用
- validSources 中不包含 'nonexistent_source'

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 get_news({source: 'nonexistent_source'}) | ParameterValidator.validateSource 抛出错误 |
| 2 | 检查错误消息 | 错误消息为 "invalid parameter: unknown source 'nonexistent_source'" |
| 3 | 检查 QueryService.getNews 是否被调用 | getNews 未被调用（验证在委托前已拦截） |

### 验证点

- 错误消息完全匹配 "invalid parameter: unknown source 'nonexistent_source'"
- QueryService.getNews 不被调用
- 错误类型为 Error（MCP 框架转换为 MCP error response）

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/mcp-tools-get-news.test.ts::should throw error for unknown source
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-019-004

### 关联需求

FR-004（Model Updates Query）

### 测试目标

验证 get_news(type='invalid_type') 返回 MCP 错误 "invalid parameter: unknown type 'invalid_type'"。

### 前置条件

- MCP tool handler 已注册
- ParameterValidator 可用
- validTypes 中不包含 'invalid_type'

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 get_news({type: 'invalid_type'}) | ParameterValidator.validateType 抛出错误 |
| 2 | 检查错误消息 | 错误消息为 "invalid parameter: unknown type 'invalid_type'" |
| 3 | 检查 QueryService.getNews 是否被调用 | getNews 未被调用 |

### 验证点

- 错误消息完全匹配 "invalid parameter: unknown type 'invalid_type'"
- QueryService.getNews 不被调用

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/mcp-tools-get-news.test.ts::should throw error for unknown type
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-019-001

### 关联需求

FR-003（News Query）

### 测试目标

验证当数据库中无新闻数据时，get_news() 返回 {items: [], total: 0}。

### 前置条件

- QueryService 已实例化
- ContentRepository.findNews 返回空数组
- ContentRepository.countNews 返回 0

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 get_news()，ContentRepository 返回 [] 和 count=0 | handler 返回 MCP 响应 |
| 2 | 解析返回 JSON，检查 items | items 为空数组 [] |
| 3 | 检查 total 字段 | total === 0 |

### 验证点

- items 严格等于空数组 []
- total 严格等于 0
- 不触发异常

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/server/mcp-tools-get-news.test.ts::should return empty items and total 0 when no news exists, src/services/query-service-get-news.test.ts::should return empty items and total 0 when no content found
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-019-002

### 关联需求

FR-003（News Query）

### 测试目标

验证 limit=1 返回恰好 1 条记录，offset 超出总量返回空数组且 total 反映实际总数。

### 前置条件

- 数据库中存在多条新闻记录
- QueryService 已实例化

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 get_news({limit: 1}) | getNews 被调用，参数 limit=1, offset=0 |
| 2 | 解析返回 JSON，检查 items 长度 | items 长度为 1 |
| 3 | 检查 total | total 反映全部匹配条目数（可能 > 1） |
| 4 | 调用 get_news({offset: 9999}) | getNews 被调用，参数 offset=9999 |
| 5 | 解析返回 JSON，检查 items | items 为空数组 [] |
| 6 | 检查 total | total 仍反映全部匹配条目数（> 0） |

### 验证点

- limit=1 为最小有效值，返回恰好 1 条
- offset 超出总量时 items 为空，但 total 不受影响
- 无 off-by-one 错误

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/server/mcp-tools-get-news.test.ts::should return exactly 1 item when limit is 1, src/server/mcp-tools-get-news.test.ts::should return empty items when offset exceeds total
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-019-003

### 关联需求

FR-003（News Query）

### 测试目标

验证 limit=0、limit=1.5（非正整数）和 limit=-1 均被 ParameterValidator 拒绝。

### 前置条件

- MCP tool handler 已注册
- ParameterValidator 可用

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 get_news({limit: 0}) | 抛出 "invalid parameter: limit must be a positive integer" |
| 2 | 调用 get_news({limit: 1.5}) | 抛出 "invalid parameter: limit must be a positive integer" |
| 3 | 调用 get_news({limit: -1}) | 抛出 "invalid parameter: limit must be a positive integer" |
| 4 | 调用 get_news({offset: -5}) | 抛出 "invalid parameter: offset must be a non-negative integer" |
| 5 | 确认上述所有情况 QueryService.getNews 均未被调用 | getNews 调用次数为 0 |

### 验证点

- limit=0 触发与 limit=-1 相同的错误消息
- limit=1.5（浮点数）触发与 limit=-1 相同的错误消息
- offset=-5 触发 offset 错误消息
- 所有非法值在到达 QueryService 之前被拦截

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/server/mcp-tools-get-news.test.ts::should throw error when limit is 0, src/server/mcp-tools-get-news.test.ts::should throw error when limit is a float, src/server/mcp-tools-get-news.test.ts::should throw error for negative limit, src/server/mcp-tools-get-news.test.ts::should throw error for negative offset
- **Test Type**: Mock

---

### 用例编号

ST-SEC-019-001

### 关联需求

FR-003, FR-004（News Query, Model Updates Query）

### 测试目标

验证所有用户输入参数（type, source, limit, offset）经过严格验证，防止非法值穿透到数据层。

### 前置条件

- MCP tool handler 已注册
- ParameterValidator 可用
- validSources 和 validTypes 已配置

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 get_news({limit: -1}) | 错误: "invalid parameter: limit must be a positive integer" |
| 2 | 调用 get_news({offset: -5}) | 错误: "invalid parameter: offset must be a non-negative integer" |
| 3 | 调用 get_news({source: 'nonexistent_source'}) | 错误: "invalid parameter: unknown source 'nonexistent_source'" |
| 4 | 调用 get_news({type: 'invalid_type'}) | 错误: "invalid parameter: unknown type 'invalid_type'" |
| 5 | 调用 get_news({type: 'model_updates', source: 'unknown_vendor'}) | 错误: "invalid parameter: unknown source 'unknown_vendor'" |
| 6 | 确认上述所有情况 QueryService.getNews 均未被调用 | getNews 调用次数为 0 |

### 验证点

- 负数 limit 被拒绝
- 负数 offset 被拒绝
- 未知 source 被拒绝
- 未知 type 被拒绝
- type + 未知 source 组合被拒绝
- 所有非法输入在到达 QueryService 之前被拦截

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: security
- **已自动化**: Yes
- **测试引用**: src/server/mcp-tools-get-news.test.ts::should throw error for negative limit, src/server/mcp-tools-get-news.test.ts::should throw error for negative offset, src/server/mcp-tools-get-news.test.ts::should throw error for unknown source, src/server/mcp-tools-get-news.test.ts::should throw error for unknown type, src/server/mcp-tools-get-news.test.ts::should throw error for unknown source with model_updates type
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-019-001 | FR-003 | Given news entries exist, when Agent calls get_news(), then it returns top 10 entries sorted by date descending, each with title, url, source, summary, date, tags | src/server/mcp-tools-get-news.test.ts::all required fields, src/services/query-service-get-news.test.ts::map ContentItem fields | Mock | PASS |
| ST-FUNC-019-002 | FR-004 | Given get_news(type='model_updates', source='openai') is called, then only OpenAI model vendor entries are returned | src/server/mcp-tools-get-news.test.ts::type and source, src/services/query-service-get-news.test.ts::[integration] real PostgreSQL | Mock | PASS |
| ST-FUNC-019-003 | FR-003 | Given get_news(source='nonexistent_source') is called, then MCP error 'invalid parameter: unknown source' is returned | src/server/mcp-tools-get-news.test.ts::unknown source | Mock | PASS |
| ST-FUNC-019-004 | FR-004 | Given get_news(type='invalid_type') is called, then MCP error 'invalid parameter: unknown type' is returned | src/server/mcp-tools-get-news.test.ts::unknown type | Mock | PASS |
| ST-BNDRY-019-001 | FR-003 | Given news entries exist, when Agent calls get_news(), then it returns top 10 entries sorted by date descending, each with title, url, source, summary, date, tags | src/server/mcp-tools-get-news.test.ts::empty items, src/services/query-service-get-news.test.ts::empty items | Mock | PASS |
| ST-BNDRY-019-002 | FR-003 | Given news entries exist, when Agent calls get_news(), then it returns top 10 entries sorted by date descending, each with title, url, source, summary, date, tags | src/server/mcp-tools-get-news.test.ts::limit 1, offset exceeds | Mock | PASS |
| ST-BNDRY-019-003 | FR-003 | Given get_news(source='nonexistent_source') is called, then MCP error 'invalid parameter: unknown source' is returned | src/server/mcp-tools-get-news.test.ts::limit 0, float, negative | Mock | PASS |
| ST-SEC-019-001 | FR-003, FR-004 | Given get_news(type='invalid_type') is called, then MCP error 'invalid parameter: unknown type' is returned | src/server/mcp-tools-get-news.test.ts::all validation tests | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 0 |
| Passed | 0 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
