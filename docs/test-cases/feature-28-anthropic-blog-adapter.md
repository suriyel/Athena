# 测试用例集: AnthropicBlogAdapter

**Feature ID**: 28
**关联需求**: FR-008（Data Normalization）, NFR-002（Portability）
**日期**: 2026-03-23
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

ST-FUNC-028-001

### 关联需求

FR-008（Data Normalization）, NFR-002（Portability）

### 测试目标

验证 AnthropicBlogAdapter 能正确解析包含多篇文章的 Anthropic blog HTML 页面，返回 RawItem[] 且每项包含 title、url、content 和 metadata（author、date、model_name、release_type），model_name 和 release_type 从标题和内容中正确检测

### 前置条件

- AnthropicBlogAdapter 实例已创建（使用 mock fetchFn）
- 提供包含多个 article 元素的有效 HTML，文章标题和内容中包含已知 Anthropic 模型名和发布类型关键词

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造包含 2 篇文章的 HTML：(1) "Introducing Claude 3.5 Sonnet"（launch）, (2) "Claude 3 Opus deprecation notice"（deprecation），每篇含 title、link、content、author、date | HTML 字符串生成成功 |
| 2 | 创建 config 对象，包含与 HTML 匹配的 CSS selectors（article: 'div.post-card', title: 'h3.post-title', content: '.post-summary', author: '.post-author', date: 'time.post-date'） | SourceConfig 对象创建成功 |
| 3 | 调用 adapter.fetch(config) | 返回包含 2 个 RawItem 的数组 |
| 4 | 检查每个 item 的 title、url、content | 值与 HTML 中对应文章一致 |
| 5 | 检查 metadata.model_name | 分别为 "Claude 3.5 Sonnet"、"Claude 3 Opus" |
| 6 | 检查 metadata.release_type | 分别为 "launch"、"deprecation" |
| 7 | 检查 metadata.author 和 metadata.date | 非 null 字符串 |

### 验证点

- items.length === 2
- 每个 item 的 title 为非空字符串
- 每个 item 的 url 以 https:// 开头
- metadata.model_name 分别为 "Claude 3.5 Sonnet"、"Claude 3 Opus"
- metadata.release_type 分别为 "launch"、"deprecation"
- metadata.author 和 metadata.date 均为非 null 字符串

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/anthropic-blog-adapter.test.ts::should extract 2 articles with title, url, content, and metadata
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-028-002

### 关联需求

FR-008（AnthropicBlogAdapter — config-driven CSS selector extraction and adapter identity）

### 测试目标

验证 AnthropicBlogAdapter 的 name 和 type 属性正确、自定义 URL 和自定义 headers 通过 config 传递到 fetchFn、默认 URL 在 config 无 url 时使用

### 前置条件

- AnthropicBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 检查 adapter.name | 值为 "anthropic-blog" |
| 2 | 检查 adapter.type | 值为 "model_vendor" |
| 3 | 提供 config 含自定义 URL "https://custom.anthropic.com/blog" 和自定义 header { 'X-Custom': 'test-value' } | fetchFn 被调用时 URL 为自定义值，headers 包含 User-Agent 和 X-Custom |
| 4 | 提供 config 不含 url 字段 | fetchFn 被调用时 URL 为默认值 "https://www.anthropic.com/blog" |

### 验证点

- adapter.name === "anthropic-blog"
- adapter.type === "model_vendor"
- 自定义 URL 正确传递给 fetchFn
- 自定义 headers 与默认 User-Agent 合并
- 无 url 时使用默认 URL

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/anthropic-blog-adapter.test.ts::should have name "anthropic-blog" and type "model_vendor", should use custom URL and merge custom headers, should use default URL when config has no url field
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-028-003

### 关联需求

FR-008（AnthropicBlogAdapter — error handling for HTTP failures and network errors）

### 测试目标

验证 HTTP 错误响应（503）抛出包含状态码的错误消息；验证网络错误（ECONNREFUSED）正确传播；验证 HTTP error 且 statusText 为 undefined 时不崩溃

### 前置条件

- AnthropicBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 fetchFn 返回 { ok: false, status: 503, statusText: 'Service Unavailable' } | 抛出 Error("Anthropic blog fetch failed: HTTP 503 Service Unavailable") |
| 2 | 提供 fetchFn 返回 { ok: false, status: 500, statusText: undefined } | 抛出 Error("Anthropic blog fetch failed: HTTP 500") 且不含 undefined 字样 |
| 3 | 提供 fetchFn 抛出 Error("ECONNREFUSED") | 错误正确传播，message 包含 "ECONNREFUSED" |

### 验证点

- HTTP 503 错误消息包含状态码和 statusText
- HTTP 500 且无 statusText 时不崩溃
- 网络错误正确传播

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/anthropic-blog-adapter.test.ts::should throw for HTTP 503 response, should handle HTTP error when statusText is undefined, should propagate network errors
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-028-001

### 关联需求

FR-008（AnthropicBlogAdapter — empty/missing HTML elements and optional field defaults）

### 测试目标

验证空 title 的 article 被跳过、无 href 的 article 被跳过、无匹配 article 的 HTML 返回空数组、缺失 optional field（content、author、date）时返回正确默认值

### 前置条件

- AnthropicBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 HTML 含一个 title 非空的 article 和一个 title 为空的 article | 仅返回 1 个 RawItem（title 为空的被跳过） |
| 2 | 提供 HTML 含一个无 `<a>` 标签的 article | 返回空数组（无 href 被跳过） |
| 3 | 提供 HTML 不含任何匹配 selector 的 article 元素 | 返回空数组 |
| 4 | 提供 HTML 中 article 仅有 title 和 link，无 content/author/date 元素 | 返回 item.content === ""，metadata.author === null，metadata.date === null |

### 验证点

- 空 title article 被跳过
- 无 href article 被跳过
- 无匹配 article 返回 []
- content 默认为空字符串
- author 和 date 默认为 null

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/anthropic-blog-adapter.test.ts::should skip articles with empty title, should skip articles without href, should return empty array when no articles match selector, should return defaults for optional fields when selectors match nothing
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-028-002

### 关联需求

FR-008（AnthropicBlogAdapter — URL resolution, link selector fallback, article selector default）

### 测试目标

验证相对 URL 正确解析为绝对 URL、绝对 URL 不被修改、无效 baseUrl 时 fallback 为空 origin、无 link selector 时 fallback 到 container `<a>`、空 article selector 时使用默认 "article" 选择器

### 前置条件

- AnthropicBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 href="/blog/claude-4"，baseUrl="https://www.anthropic.com/blog" | url === "https://www.anthropic.com/blog/claude-4" |
| 2 | 提供 href="https://example.com/post" | url === "https://example.com/post"（不变） |
| 3 | 提供 config url="not-a-valid-url"，href="/relative" | url === "/relative"（baseOrigin fallback 为空字符串） |
| 4 | 提供 HTML 中 title 无 `<a>`，但 container 有 `<a>`，且无 link selector | 使用 container 的 `<a>` href |
| 5 | 提供显式 link selector ".post-link"，title 无 `<a>` | 使用 link selector 匹配的元素 href |
| 6 | 提供 selectors.article = ""（空字符串） | 使用默认 "article" HTML 元素作为容器 |

### 验证点

- 相对 URL 被解析为 baseOrigin + href
- 绝对 URL 原样返回
- 无效 URL 不崩溃
- link selector fallback 链正确
- 显式 link selector 优先使用
- 空 article selector 使用默认 "article"

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/anthropic-blog-adapter.test.ts::should resolve relative URLs to absolute, should pass through absolute URLs unchanged, should handle invalid base URL gracefully, should fallback to container a, should use explicit link selector when provided, should use default article selector when selectors.article is empty
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-028-003

### 关联需求

FR-008（AnthropicBlogAdapter — selector validation, model name detection patterns, release type detection）

### 测试目标

验证 config 中缺失 selectors 或缺失 selectors.title 时抛出明确配置错误；验证 Anthropic 全系列模型名检测（Claude 4, 3.5 Sonnet/Haiku/Opus, 3 Opus/Sonnet/Haiku, 2.1, 2, generic Claude）；验证 release_type 检测优先级和所有类型（deprecation, launch, update, research）；验证无模型/无 release 时返回 null

### 前置条件

- AnthropicBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 config.config = null | 抛出 Error("Anthropic blog fetch failed: no selectors configured") |
| 2 | 提供 config.config = undefined | 抛出同样错误 |
| 3 | 提供 selectors = { content: '.body' }（无 title） | 抛出同样错误 |
| 4 | 提供 title 含 "Claude 4" | metadata.model_name === "Claude 4" |
| 5 | 提供 title 含 "Claude 3.5 Haiku" | metadata.model_name === "Claude 3.5 Haiku" |
| 6 | 提供 title 含 "Claude 3.5 Opus" | metadata.model_name === "Claude 3.5 Opus" |
| 7 | 提供 title 含 "Claude 3 Sonnet" | metadata.model_name === "Claude 3 Sonnet" |
| 8 | 提供 title 含 "Claude 3 Haiku" | metadata.model_name === "Claude 3 Haiku" |
| 9 | 提供 title 含 "Claude 2.1" | metadata.model_name === "Claude 2.1" |
| 10 | 提供 title 含 "Claude 2" | metadata.model_name === "Claude 2" |
| 11 | 提供 title 含 "Claude" 但无版本号 | metadata.model_name === "Claude"（generic fallback） |
| 12 | 提供 title 含 "Claude-3 Sonnet"（连字符分隔） | metadata.model_name === "Claude 3 Sonnet" |
| 13 | 提供 title 含 "Claude-3-Haiku"（双连字符） | metadata.model_name === "Claude 3 Haiku" |
| 14 | 提供 title 含 "Claude2.1"（无空格） | metadata.model_name === "Claude 2.1" |
| 15 | 提供 title 和 content 不含任何模型名或 release 关键词 | metadata.model_name === null，metadata.release_type === null |
| 16 | 提供含 "research" 和 "paper" 的 content | metadata.release_type === "research" |
| 17 | 提供含 "update" 和 "improved" 的 content | metadata.release_type === "update" |

### 验证点

- null/undefined config 和缺失 title selector 均抛出 "no selectors configured"
- 全系列 Anthropic 模型名正确检测
- 连字符和无空格变体正确检测
- generic "Claude" fallback 正确
- 无匹配时返回 null
- 各 release type 关键词正确匹配

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/anthropic-blog-adapter.test.ts::should throw when config.config is null, should throw when config.config is undefined, should throw when selectors has no title, should detect Claude 4/3.5 Sonnet/3.5 Haiku/3.5 Opus/3 Sonnet/3 Haiku/2.1/2 model_name, should match generic Claude, should detect Claude-3 Sonnet/Claude-3-Haiku/Claude2.1 variants, should return null model_name and release_type
- **Test Type**: Mock

---

### 用例编号

ST-SEC-028-001

### 关联需求

FR-008（AnthropicBlogAdapter — external HTML data handling security）

### 测试目标

验证 adapter 处理来自外部 HTML 的数据时不会因恶意或非预期输入崩溃，且正确清理 whitespace，null/undefined config 不产生未处理的 TypeError

### 前置条件

- AnthropicBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 content 前后含 whitespace 的 HTML | content 被 trim，无前后空格 |
| 2 | 提供 author 前后含 whitespace 的 HTML | metadata.author 被 trim |
| 3 | 提供 date 为纯空格的 HTML（selectors 匹配到只有空白的元素） | metadata.date === null（空字符串转为 null） |
| 4 | 提供 config.config = null | 抛出 "Anthropic blog fetch failed: no selectors configured" 而非 TypeError |

### 验证点

- whitespace 被正确 trim
- 空字符串在 author/date 字段中转换为 null
- null config 不导致未处理的 TypeError

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: security
- **已自动化**: Yes
- **测试引用**: src/adapters/anthropic-blog-adapter.test.ts::should trim whitespace from content field, should trim whitespace from author field, should return null date when date selector matches empty text, should throw when config.config is null
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-028-001 | FR-008, NFR-002 | VS-1: Valid Anthropic blog HTML → RawItem[] with title, url, content, metadata including model_name and release_type | should extract 2 articles with title, url, content, and metadata | Mock | PASS |
| ST-FUNC-028-002 | FR-008 | VS-1: Config CSS selectors → used to extract data; adapter identity; custom URL and headers | should have name, should use custom URL, should use default URL | Mock | PASS |
| ST-FUNC-028-003 | FR-008 | VS-1 (error: HTTP error + network error) | should throw for HTTP 503, should handle HTTP error when statusText is undefined, should propagate network errors | Mock | PASS |
| ST-BNDRY-028-001 | FR-008 | VS-1 (boundary: empty/malformed HTML, missing fields, no model/release detection) | should skip empty title, should skip without href, should return empty array, should return defaults | Mock | PASS |
| ST-BNDRY-028-002 | FR-008 | VS-1 (boundary: URL resolution, link selector, article selector default) | should resolve relative URLs, should pass through absolute URLs, should handle invalid base URL, should fallback to container a, should use explicit link selector, should use default article selector | Mock | PASS |
| ST-BNDRY-028-003 | FR-008 | VS-1 (boundary: selector validation, model detection patterns, release type detection) | should throw null/undefined/no-title, all model detection tests, release type tests | Mock | PASS |
| ST-SEC-028-001 | FR-008 | VS-1 (security: external data handling, whitespace, null config) | should trim content/author, should return null date for empty, should throw for null config | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 0 |
| Passed | 0 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
