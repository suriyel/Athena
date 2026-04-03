# 测试用例集: GoogleAIBlogAdapter

**Feature ID**: 29
**关联需求**: FR-004（Model Updates Query）, FR-005（Scheduled Data Collection）
**日期**: 2026-04-03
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

ST-FUNC-029-001

### 关联需求

FR-004（Model Updates Query）

### 测试目标

验证 GoogleAIBlogAdapter 能正确解析包含多篇文章的 Google AI Blog HTML 页面，返回 RawItem[] 且每项包含 title、url、content 和 metadata（author、date、model_name、release_type），model_name 和 release_type 从标题和内容中正确检测

### 前置条件

- GoogleAIBlogAdapter 实例已创建（使用 mock fetchFn）
- 提供包含多个 article 元素的有效 HTML，文章标题和内容中包含已知 Google AI 模型名和发布类型关键词

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造包含 3 篇文章的 HTML：(1) "Introducing Gemini 2.0"（launch）, (2) "Gemini 1.5 Pro update"（update）, (3) "PaLM 2 research paper"（research），每篇含 title、link、content、author、date | HTML 字符串生成成功 |
| 2 | 创建 config 对象，包含与 HTML 匹配的 CSS selectors（article: 'div.feed-article', title: 'h3.feed-article-title', content: '.feed-article-desc', author: '.feed-article-author', date: 'time.feed-article-date'） | SourceConfig 对象创建成功 |
| 3 | 调用 adapter.fetch(config) | 返回包含 3 个 RawItem 的数组 |
| 4 | 检查每个 item 的 title、url、content | 值与 HTML 中对应文章一致 |
| 5 | 检查 metadata.model_name | 分别为 "Gemini 2.0"、"Gemini 1.5 Pro"、"PaLM 2" |
| 6 | 检查 metadata.release_type | 分别为 "launch"、"update"、"research" |
| 7 | 检查 metadata.author 和 metadata.date | 非 null 字符串 |

### 验证点

- items.length === 3
- 每个 item 的 title 为非空字符串
- 每个 item 的 url 以 https:// 开头
- metadata.model_name 分别为 "Gemini 2.0"、"Gemini 1.5 Pro"、"PaLM 2"
- metadata.release_type 分别为 "launch"、"update"、"research"
- metadata.author 和 metadata.date 均为非 null 字符串

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/google-ai-blog-adapter.test.ts::should extract 3 articles with title, url, content, and enriched metadata
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-029-002

### 关联需求

FR-004（GoogleAIBlogAdapter — config-driven CSS selector extraction and adapter identity）

### 测试目标

验证 GoogleAIBlogAdapter 的 name 和 type 属性正确、自定义 CSS selectors 通过 config 传递、自定义 URL 和自定义 headers 正确传递到 fetchFn、默认 URL 在 config 无 url 时使用

### 前置条件

- GoogleAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 检查 adapter.name | 值为 "google-ai-blog" |
| 2 | 检查 adapter.type | 值为 "model_vendor" |
| 3 | 提供自定义 CSS selectors（article: '.blog-post', title: '.blog-title', content: '.blog-body'）和对应 HTML | 使用自定义 selectors 正确解析，返回正确 title 和 content |
| 4 | 提供 config 含自定义 header { 'X-Custom': 'test-value' } | fetchFn 被调用时 headers 包含 User-Agent 和 X-Custom |
| 5 | 提供 config 不含 url 字段 | fetchFn 被调用时 URL 为默认值 "https://blog.google/technology/ai/" |

### 验证点

- adapter.name === "google-ai-blog"
- adapter.type === "model_vendor"
- 自定义 CSS selectors 正确解析
- 自定义 headers 与默认 User-Agent 合并
- 无 url 时使用默认 URL "https://blog.google/technology/ai/"

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/google-ai-blog-adapter.test.ts::should have name "google-ai-blog" and type "model_vendor", should parse items using custom CSS selectors from config, should merge custom headers with User-Agent, should use default URL when config has no url field
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-029-003

### 关联需求

FR-004（GoogleAIBlogAdapter — error handling for HTTP failures and network errors）

### 测试目标

验证 HTTP 错误响应（503）抛出包含状态码的错误消息；验证网络错误（ECONNREFUSED）正确传播；验证 HTTP error 且 statusText 为 undefined 时不崩溃

### 前置条件

- GoogleAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 fetchFn 返回 { ok: false, status: 503, statusText: 'Service Unavailable' } | 抛出 Error("Google AI blog fetch failed: HTTP 503 Service Unavailable") |
| 2 | 提供 fetchFn 返回 { ok: false, status: 500, statusText: undefined } | 抛出 Error("Google AI blog fetch failed: HTTP 500") 且不含 undefined 字样 |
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
- **测试引用**: src/adapters/google-ai-blog-adapter.test.ts::should throw for HTTP 503 response, should handle HTTP error when statusText is undefined, should propagate network errors
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-029-001

### 关联需求

FR-004（GoogleAIBlogAdapter — empty/missing HTML elements and optional field defaults）

### 测试目标

验证空 HTML 返回空数组、空 title 的 article 被跳过、无 href 的 article 被跳过、缺失 optional field（content、author、date）时返回正确默认值、whitespace-only date 转为 null

### 前置条件

- GoogleAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供空 HTML（无 article 元素） | 返回空数组 [] |
| 2 | 提供 HTML 含一个 title 非空的 article 和一个 title 为空的 article | 仅返回 1 个 RawItem（title 为空的被跳过） |
| 3 | 提供 HTML 含一个无 `<a>` 标签的 article | 返回空数组（无 href 被跳过） |
| 4 | 提供 HTML 中 article 仅有 title 和 link，CSS selectors 中有 content/author/date 但 HTML 中无对应元素 | 返回 item.content === ""，metadata.author === null，metadata.date === null |
| 5 | 提供 HTML 中 date 元素仅含 whitespace | metadata.date === null（trim 后为空转 null） |
| 6 | 提供 config 仅有 title selector（无 content/author/date） | 返回 item.content === ""，metadata.author === null，metadata.date === null，metadata.model_name === null，metadata.release_type === null |

### 验证点

- 空 HTML 返回 []
- 空 title article 被跳过
- 无 href article 被跳过
- content 默认为空字符串
- author 和 date 默认为 null
- whitespace-only date 转为 null

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/google-ai-blog-adapter.test.ts::should return empty array for empty HTML, should skip articles with empty title, should skip articles without href, should return null for unmatched optional selectors, should return null date when date selector matches only whitespace, should return defaults for optional fields with minimal selectors
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-029-002

### 关联需求

FR-004（GoogleAIBlogAdapter — URL resolution, link selector fallback, article selector default）

### 测试目标

验证相对 URL 正确解析为绝对 URL、绝对 URL 不被修改、无效 baseUrl 时 fallback 为空 origin、无 link selector 时 fallback 到 container `<a>`、显式 link selector 优先使用、空 article selector 时使用默认 "article" 选择器、content whitespace 正确 trim

### 前置条件

- GoogleAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 href="/technology/ai/gemini-2"，baseUrl="https://blog.google/technology/ai/" | url === "https://blog.google/technology/ai/gemini-2" |
| 2 | 提供 href="https://example.com/post" | url === "https://example.com/post"（不变） |
| 3 | 提供 config url="not-a-valid-url"，href="/relative" | url === "/relative"（baseOrigin fallback 为空字符串） |
| 4 | 提供 HTML 中 title 无 `<a>`，但 container 有 `<a>`，且无 link selector | 使用 container 的 `<a>` href |
| 5 | 提供显式 link selector ".feed-link"，title 无 `<a>` | 使用 link selector 匹配的元素 href |
| 6 | 提供 selectors.article = ""（空字符串） | 使用默认 "article" HTML 元素作为容器 |
| 7 | 提供 content 含前后 whitespace | content 被 trim，无前后空格 |

### 验证点

- 相对 URL 被解析为 baseOrigin + href
- 绝对 URL 原样返回
- 无效 URL 不崩溃
- link selector fallback 链正确
- 显式 link selector 优先使用
- 空 article selector 使用默认 "article"
- content whitespace 正确 trim

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/google-ai-blog-adapter.test.ts::should resolve relative URLs to absolute, should pass through absolute URLs unchanged, should handle invalid base URL gracefully, should fallback to container a when title has no a and no link selector, should use explicit link selector when provided, should use default article selector when selectors.article is empty, should trim whitespace from content field
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-029-003

### 关联需求

FR-004（GoogleAIBlogAdapter — selector validation, model name detection patterns, release type detection priority）

### 测试目标

验证 config 中缺失 selectors 或缺失 selectors.title 时抛出明确配置错误；验证 Google AI 全系列模型名检测（Gemini 2.0 Flash, Gemini 2.0 Pro, Gemini 2.0, Gemini 1.5 Pro, Gemini 1.5 Flash, Gemini 1.5, Gemini Ultra, Gemini Nano, Gemma 3, Gemma 2, Gemma, PaLM 2, PaLM, Bard, Gemini catch-all）；验证 release_type 检测优先级（deprecation > launch > update > research）和所有类型；验证无模型/无 release 时返回 null

### 前置条件

- GoogleAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 config.config = null | 抛出 Error("Google AI blog fetch failed: no selectors configured") |
| 2 | 提供 config.config = undefined | 抛出同样错误 |
| 3 | 提供 selectors = { content: '.body' }（无 title） | 抛出同样错误 |
| 4 | 提供 title 含 "Gemini 2.0 Flash" | metadata.model_name === "Gemini 2.0 Flash" |
| 5 | 提供 title 含 "Gemini 2.0 Pro" | metadata.model_name === "Gemini 2.0 Pro" |
| 6 | 提供 title 含 "Gemini Ultra" | metadata.model_name === "Gemini Ultra" |
| 7 | 提供 title 含 "Gemini Nano" | metadata.model_name === "Gemini Nano" |
| 8 | 提供 title 含 "Gemma 3" | metadata.model_name === "Gemma 3" |
| 9 | 提供 title 含 "Gemma 2" | metadata.model_name === "Gemma 2" |
| 10 | 提供 title 含 "Gemma" | metadata.model_name === "Gemma" |
| 11 | 提供 title 含 "PaLM 2" | metadata.model_name === "PaLM 2" |
| 12 | 提供 title 含 "PaLM" | metadata.model_name === "PaLM" |
| 13 | 提供 title 含 "Bard" | metadata.model_name === "Bard" |
| 14 | 提供 title 含 "Gemini is here"（generic catch-all） | metadata.model_name === "Gemini" |
| 15 | 提供 content 含 "Gemini 2.0 Flash" 但 title 无模型名 | metadata.model_name === "Gemini 2.0 Flash"（从 content 检测） |
| 16 | 提供 title 和 content 不含任何模型名或 release 关键词 | metadata.model_name === null，metadata.release_type === null |
| 17 | 提供 title 含 "Deprecating Bard" | metadata.release_type === "deprecation" |
| 18 | 提供含 deprecation 和 launch 关键词的 title | metadata.release_type === "deprecation"（deprecation 优先） |
| 19 | 提供 content 含 "research" + "paper" | metadata.release_type === "research" |

### 验证点

- null/undefined config 和缺失 title selector 均抛出 "no selectors configured"
- 全系列 Google AI 模型名正确检测（15 个 pattern）
- content 中的模型名也能被检测
- generic "Gemini" catch-all 正确
- 无匹配时返回 null
- release type 优先级正确：deprecation > launch > update > research
- 各 release type 关键词正确匹配

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/google-ai-blog-adapter.test.ts::should throw when config.config is null, should throw when config.config is undefined, should throw when selectors has no title, should detect Gemini 2.0 Flash/2.0 Pro/Ultra/Nano/Gemma 3/Gemma 2/Gemma/PaLM 2/PaLM/Bard model_name, should match generic Gemini, should detect model name from content, should return null model_name/release_type, should detect deprecation/launch/update/research release_type, should prioritize deprecation over launch
- **Test Type**: Mock

---

### 用例编号

ST-SEC-029-001

### 关联需求

FR-004（GoogleAIBlogAdapter — external HTML data handling security）

### 测试目标

验证 adapter 处理来自外部 HTML 的数据时不会因恶意或非预期输入崩溃，且正确清理 whitespace，null/undefined config 不产生未处理的 TypeError

### 前置条件

- GoogleAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 content 前后含 whitespace 的 HTML | content 被 trim，无前后空格 |
| 2 | 提供 date 为纯空格的 HTML（selectors 匹配到只有空白的元素） | metadata.date === null（空字符串转为 null） |
| 3 | 提供 config.config = null | 抛出 "Google AI blog fetch failed: no selectors configured" 而非 TypeError |
| 4 | 提供完全空的 HTML body | 返回空数组，不崩溃 |

### 验证点

- whitespace 被正确 trim
- 空字符串在 date 字段中转换为 null
- null config 不导致未处理的 TypeError
- 空 HTML 不崩溃

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: security
- **已自动化**: Yes
- **测试引用**: src/adapters/google-ai-blog-adapter.test.ts::should trim whitespace from content field, should return null date when date selector matches only whitespace, should throw when config.config is null, should return empty array for empty HTML
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-029-001 | FR-004 | VS-1: Valid Google AI Blog HTML → RawItem[] with title, url, content, metadata including model_name and release_type | should extract 3 articles with title, url, content, and enriched metadata | Mock | PASS |
| ST-FUNC-029-002 | FR-004 | VS-1: Config CSS selectors → used to extract data; adapter identity; custom URL and headers; default URL | should have name, should parse custom selectors, should merge headers, should use default URL | Mock | PASS |
| ST-FUNC-029-003 | FR-004 | VS-1 (error: HTTP error + network error) | should throw for HTTP 503, should handle HTTP 500 undefined statusText, should propagate network errors | Mock | PASS |
| ST-BNDRY-029-001 | FR-004 | VS-1 (boundary: empty/malformed HTML, missing fields, whitespace date, minimal selectors) | should return empty for empty HTML, should skip empty title, should skip without href, should return null for unmatched selectors, should return null date for whitespace, should return defaults for minimal selectors | Mock | PASS |
| ST-BNDRY-029-002 | FR-004 | VS-1 (boundary: URL resolution, link selector fallback, article selector default, content trim) | should resolve relative URLs, should pass through absolute URLs, should handle invalid base URL, should fallback to container a, should use link selector, should use default article selector, should trim content | Mock | PASS |
| ST-BNDRY-029-003 | FR-004, FR-005 | VS-1 (boundary: selector validation, all model name patterns, all release type patterns, detection priority) | should throw null/undefined/no-title, all model detection tests, all release type tests, priority tests | Mock | PASS |
| ST-SEC-029-001 | FR-004 | VS-1 (security: external data handling, whitespace, null config, empty HTML) | should trim content, should return null date for whitespace, should throw for null config, should return empty for empty HTML | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 0 |
| Passed | 0 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
