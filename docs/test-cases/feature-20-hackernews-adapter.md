# 测试用例集: HackerNewsAdapter

**Feature ID**: 20
**关联需求**: FR-003（News Query）, IFR-004（Tech News Sites — HackerNews）, NFR-002（Data source extensibility）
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

ST-FUNC-020-001

### 关联需求

FR-003（HackerNewsAdapter — parse HN front page stories）

### 测试目标

验证 HackerNewsAdapter 能正确解析包含多个故事的 Hacker News HTML 页面，返回 RawItem[] 且每项包含 title、url、content 和 metadata（score、commentCount）

### 前置条件

- HackerNewsAdapter 实例已创建（使用 mock fetchFn）
- 提供包含多个 tr.athing 元素的有效 HN HTML

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造包含 3 个故事的 HN HTML（含 .athing 行和 subtext 行） | HTML 字符串生成成功 |
| 2 | 调用 adapter.fetch(config) | 返回 3 个 RawItem |
| 3 | 检查第一个 item 的 title | 非空字符串，与 HTML 中标题一致 |
| 4 | 检查 url | 以 https:// 开头的有效 URL |
| 5 | 检查 content | 为站点域名字符串（sitestr） |
| 6 | 检查 metadata.score 和 metadata.commentCount | 为正确解析的数字 |

### 验证点

- items.length === 3
- 每个 item 的 title 为非空字符串
- 每个 item 的 url 以 https:// 开头
- 每个 item 的 content 为字符串类型
- metadata.score 和 metadata.commentCount 为数字类型且值正确

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/hackernews-adapter.test.ts::should parse 3 stories from valid HN HTML
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-020-002

### 关联需求

FR-003（HackerNewsAdapter — network error propagation）

### 测试目标

验证当 HN 页面不可达时（网络错误），adapter 将错误向上传播供 PipelineService 重试策略处理

### 前置条件

- HackerNewsAdapter 实例已创建
- fetchFn 模拟抛出网络错误

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 模拟 fetchFn 抛出 Error("getaddrinfo ENOTFOUND") | mockFetch 返回 rejected Promise |
| 2 | 调用 adapter.fetch(config) | 抛出包含 "getaddrinfo ENOTFOUND" 的 Error |
| 3 | 验证错误未被吞掉 | 错误信息与原始网络错误一致 |

### 验证点

- fetch 抛出的网络错误向上传播到调用者
- 错误信息保持原始内容

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/hackernews-adapter.test.ts::should propagate network errors
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-020-003

### 关联需求

FR-003（HackerNewsAdapter — HTTP error handling）

### 测试目标

验证 HTTP 非 2xx 响应（如 503、429）导致抛出包含状态码和状态文本的错误

### 前置条件

- HackerNewsAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 模拟 HTTP 503 响应（ok=false, status=503, statusText="Service Unavailable"） | mockFetch 返回该响应 |
| 2 | 调用 adapter.fetch(config) | 抛出包含 "503" 的 Error |
| 3 | 模拟 HTTP 429 响应（ok=false, status=429, statusText="Too Many Requests"） | mockFetch 返回该响应 |
| 4 | 调用 adapter.fetch(config) | 抛出包含 "429" 和 "Too Many Requests" 的 Error |

### 验证点

- 503 响应触发包含状态码的错误
- 429 响应触发包含状态码和 statusText 的错误
- 错误消息格式为 "HackerNews fetch failed: HTTP {status} {statusText}"

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/hackernews-adapter.test.ts::should throw error for HTTP 503 response, should throw error for HTTP 429 with status text
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-020-001

### 关联需求

FR-003（HackerNewsAdapter — empty/malformed HTML boundary）

### 测试目标

验证空 HTML、无 .athing 元素的 HTML、以及缺失关键字段（title、href）的行能正确处理不崩溃

### 前置条件

- HackerNewsAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供空字符串 HTML（ok=true） | 返回空数组 [] |
| 2 | 提供无 .athing 行的 HTML | 返回空数组 [] |
| 3 | 提供含缺失 title link 的 .athing 行 | 跳过该行，返回 [] |
| 4 | 提供含空 title 文本的 .athing 行 | 跳过该行，返回 [] |
| 5 | 提供含无 href 的 title link | 跳过该行，返回 [] |

### 验证点

- 空 HTML 返回 []
- 无 .athing 行返回 []
- 缺失 title/href 的行被优雅跳过
- 不抛出异常

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/hackernews-adapter.test.ts::should return empty array for empty HTML, should return empty array for HTML without .athing rows, should skip rows with missing title link, should skip rows where title link text is empty, should skip rows where title link has no href
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-020-002

### 关联需求

FR-003（HackerNewsAdapter — metadata defaults at boundary）

### 测试目标

验证缺失 score 和 comment count 时的默认值行为，以及 "discuss" 文本（0 评论）的正确解析

### 前置条件

- HackerNewsAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供故事行但无 .score span | metadata.score === 0 |
| 2 | 提供故事行且最后链接文本为 "discuss" | metadata.commentCount === 0 |
| 3 | 提供故事行但无 .sitestr | content === "" |
| 4 | 提供 item?id= 形式的 href | url 前缀为 "https://news.ycombinator.com/" |
| 5 | 提供非 http 且非 item?id= 的 href（如 ftp://） | 该行被跳过 |

### 验证点

- 缺失 score 默认为 0
- "discuss" 文本解析 commentCount 为 0
- 缺失 sitestr 时 content 为空字符串
- item?id= 链接正确拼接 HN base URL
- 非 http/item 链接被跳过

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/hackernews-adapter.test.ts::should default score to 0 when .score span is missing, should return commentCount 0 for "discuss" text, should set content to empty string when .sitestr is missing, should prepend HN base URL for item?id= links, should skip rows with malformed non-http non-item URLs
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-020-003

### 关联需求

FR-003（HackerNewsAdapter — config URL override and default）

### 测试目标

验证 config.url 覆盖和默认 URL 行为：自定义 URL 时使用该 URL，无 URL 时使用默认 HN 首页地址

### 前置条件

- HackerNewsAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 config.config.url = "https://news.ycombinator.com/news?p=2" | fetchFn 使用自定义 URL 调用 |
| 2 | 提供 config.config = {}（无 url 字段） | fetchFn 使用默认 URL "https://news.ycombinator.com/" 调用 |
| 3 | 验证 User-Agent header | 请求包含 "Mozilla/5.0 (compatible; Athena/1.0)" |

### 验证点

- 自定义 URL 传递给 fetchFn
- 缺失 URL 时使用默认地址
- User-Agent header 正确设置

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/hackernews-adapter.test.ts::should use custom URL from config, should use default URL when config has no url field, should send User-Agent header in fetch request
- **Test Type**: Mock

---

### 用例编号

ST-SEC-020-001

### 关联需求

IFR-004（HackerNewsAdapter — external data handling security）

### 测试目标

验证 adapter 处理来自外部 HTML 的数据时不会因恶意或非预期输入崩溃，且正确提取数据不含注入风险

### 前置条件

- HackerNewsAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供包含 whitespace 注入的 title（前后空格） | title 被 trim，无前后空格 |
| 2 | 提供包含 score 文本中有额外空格的行 | score 正确解析为数字 |
| 3 | 提供 config = null（无 config 对象） | 使用默认 URL，不崩溃 |

### 验证点

- whitespace 被正确 trim
- 非数字字符在 score/commentCount 解析中不导致 NaN（回退为 0）
- null/undefined config 字段不导致崩溃

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: security
- **已自动化**: Yes
- **测试引用**: src/adapters/hackernews-adapter.test.ts::should trim whitespace from title, should handle whitespace in score text, should use default URL when config has no url field
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-020-001 | FR-003 | VS-1: Valid HTML → RawItem[] with title, url, content | should parse 3 stories from valid HN HTML | Mock | PASS |
| ST-FUNC-020-002 | FR-003 | VS-2: Unreachable page → error for retry | should propagate network errors | Mock | PASS |
| ST-FUNC-020-003 | FR-003 | VS-2: HTTP error → error with status code | should throw error for HTTP 503/429 | Mock | PASS |
| ST-BNDRY-020-001 | FR-003 | VS-1 (boundary: empty/malformed HTML) | should return empty array for empty HTML + others | Mock | PASS |
| ST-BNDRY-020-002 | FR-003 | VS-1 (boundary: metadata defaults) | should default score to 0 + others | Mock | PASS |
| ST-BNDRY-020-003 | FR-003 | VS-1 (boundary: config URL) | should use custom URL from config + others | Mock | PASS |
| ST-SEC-020-001 | IFR-004 | VS-1 (security: external data handling) | should trim whitespace from title + others | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 0 |
| Passed | 0 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
