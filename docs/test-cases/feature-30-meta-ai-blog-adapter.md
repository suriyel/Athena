# 测试用例集: MetaAIBlogAdapter

**Feature ID**: 30
**关联需求**: FR-004（Model Updates Query）, NFR-002（Data Source Extensibility）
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

ST-FUNC-030-001

### 关联需求

FR-004（Model Updates Query）

### 测试目标

验证 MetaAIBlogAdapter 能正确解析包含多篇文章的 Meta AI Blog HTML 页面，返回 RawItem[] 且每项包含 title、url、content 和 metadata（author、date、model_name、release_type），Meta 特有模型名（Llama 4、Llama 3.1）和发布类型（launch、update）从标题内容正确检测

### 前置条件

- MetaAIBlogAdapter 实例已创建（使用 mock fetchFn）
- 提供包含多个 article 元素的有效 HTML，文章标题和内容中包含已知 Meta AI 模型名和发布类型关键词

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造包含 2 篇文章的 HTML：(1) "Introducing Llama 4"（launch）, (2) "Llama 3.1 update improvements"（update），每篇含 title、link、content、author、date | HTML 字符串生成成功 |
| 2 | 创建 config 对象，包含与 HTML 匹配的 CSS selectors（article: 'article', title: 'h2', content: 'p.content', author: '.author', date: 'time'） | SourceConfig 对象创建成功 |
| 3 | 调用 adapter.fetch(config) | 返回包含 2 个 RawItem 的数组 |
| 4 | 检查每个 item 的 title、url、content | 值与 HTML 中对应文章一致 |
| 5 | 检查 metadata.model_name | 分别为 "Llama 4" 和 "Llama 3.1" |
| 6 | 检查 metadata.release_type | 分别为 "launch" 和 "update" |
| 7 | 检查 metadata.author 和 metadata.date | 非 null 字符串 |

### 验证点

- items.length === 2
- 每个 item 的 title 为非空字符串
- 每个 item 的 url 以 https:// 开头（绝对 URL）
- metadata.model_name 分别为 "Llama 4" 和 "Llama 3.1"
- metadata.release_type 分别为 "launch" 和 "update"
- metadata.author 和 metadata.date 均为非 null 字符串

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/meta-ai-blog-adapter.test.ts::should extract 2 articles with title, url, content, and enriched metadata
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-030-002

### 关联需求

FR-004（MetaAIBlogAdapter — config-driven CSS selector extraction and adapter identity）

### 测试目标

验证 MetaAIBlogAdapter 的 name 和 type 属性正确；自定义 CSS selectors、自定义 URL 和自定义 headers 正确传递到 fetchFn；默认 URL 在 config 无 url 时使用；Llama 4 Scout 具体型号检测优先于通用 Llama 4

### 前置条件

- MetaAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 检查 adapter.name | 值为 "meta-ai-blog" |
| 2 | 检查 adapter.type | 值为 "model_vendor" |
| 3 | 提供 config 含自定义 URL "https://ai.meta.com/research/" 和 header { 'X-Custom': 'test' } | fetchFn 被调用时 URL 为自定义 URL，headers 包含 User-Agent 和 X-Custom |
| 4 | 提供 config 不含 url 字段 | fetchFn 被调用时 URL 为默认值 "https://ai.meta.com/blog/" |
| 5 | 提供 title 含 "Announcing Llama 4 Scout" 和 content 含 "now available" | metadata.model_name === "Llama 4 Scout"，metadata.release_type === "launch" |

### 验证点

- adapter.name === "meta-ai-blog"
- adapter.type === "model_vendor"
- 自定义 URL 正确传递给 fetchFn
- 自定义 headers 与默认 User-Agent 合并传递
- 无 url 时使用默认 URL "https://ai.meta.com/blog/"
- Llama 4 Scout 优先于通用 Llama 4 匹配（metadata.model_name === "Llama 4 Scout"）

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/meta-ai-blog-adapter.test.ts::should have name "meta-ai-blog" and type "model_vendor", should use custom URL and merge custom headers with User-Agent, should use default URL when config has no url field, should detect Llama 4 Scout model_name when specific variant present
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-030-003

### 关联需求

FR-004（MetaAIBlogAdapter — error handling for HTTP failures and network errors）

### 测试目标

验证 HTTP 错误响应（503）抛出包含状态码和 statusText 的错误消息；验证 HTTP 500 且 statusText 为 undefined 时不崩溃；验证网络错误（ECONNREFUSED）正确传播

### 前置条件

- MetaAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 fetchFn 返回 { ok: false, status: 503, statusText: 'Service Unavailable' } | 抛出 Error("Meta AI blog fetch failed: HTTP 503 Service Unavailable") |
| 2 | 提供 fetchFn 返回 { ok: false, status: 500, statusText: undefined } | 抛出 Error 且消息包含 "Meta AI blog fetch failed: HTTP 500"，不含 "undefined" 字样 |
| 3 | 提供 fetchFn 抛出 Error("ECONNREFUSED") | 错误正确传播，message 包含 "ECONNREFUSED" |

### 验证点

- HTTP 503 错误消息前缀为 "Meta AI blog fetch failed: HTTP 503 Service Unavailable"
- HTTP 500 且无 statusText 时不崩溃，错误消息前缀为 "Meta AI blog fetch failed: HTTP 500"
- 网络错误正确传播

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/meta-ai-blog-adapter.test.ts::should throw for HTTP 503 response, should handle HTTP error when statusText is undefined, should propagate network errors
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-030-001

### 关联需求

FR-004（MetaAIBlogAdapter — empty/missing HTML elements and optional field defaults）

### 测试目标

验证空 HTML 返回空数组、空 title 的 article 被跳过、无 href 的 article 被跳过、缺失 optional field（content、author、date）时返回正确默认值（空字符串/null）、whitespace-only date 转为 null

### 前置条件

- MetaAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供空 HTML（无 article 元素） | 返回空数组 [] |
| 2 | 提供 HTML 含一个 title 非空的 article 和一个 title 为空的 article | 仅返回 1 个 RawItem（title 为空的被跳过） |
| 3 | 提供 HTML 含一个无 `<a>` 标签的 article | 返回空数组（无 href 被跳过） |
| 4 | 提供 HTML 中 article 仅有 title 和 link，CSS selectors 中有 content/author/date 但 HTML 中无对应元素 | 返回 item.content === ""，metadata.author === null，metadata.date === null |
| 5 | 提供 HTML 中 date 元素仅含 whitespace（"  "） | metadata.date === null（trim 后为空转 null） |
| 6 | 提供 config 仅有 title selector（无 content/author/date） | 返回 item.content === ""，metadata.author === null，metadata.date === null，metadata.model_name === null，metadata.release_type === null |

### 验证点

- 空 HTML 返回 []
- 空 title article 被跳过，不包含在结果中
- 无 href article 被跳过，不包含在结果中
- content 默认为空字符串 ""
- author 和 date 默认为 null
- whitespace-only date trim 后转为 null

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/meta-ai-blog-adapter.test.ts::should return empty array for empty HTML, should skip articles with empty title, should skip articles without href, should return defaults for optional fields with minimal selectors, should trim whitespace from content field
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-030-002

### 关联需求

FR-004（MetaAIBlogAdapter — URL resolution, link selector fallback, article selector default）

### 测试目标

验证相对 URL 正确解析为绝对 URL、绝对 URL 不被修改、无效 baseUrl 时 fallback 为空 origin、无 link selector 时 fallback 到 container `<a>`、显式 link selector 优先使用、空 article selector 时使用默认 "article" 选择器

### 前置条件

- MetaAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 href="/blog/llama-4"，baseUrl="https://ai.meta.com/blog/" | url === "https://ai.meta.com/blog/llama-4" |
| 2 | 提供 href="https://example.com/post" | url === "https://example.com/post"（不变） |
| 3 | 提供 config url="not-a-valid-url"，href="/relative" | url === "/relative"（baseOrigin fallback 为空字符串，不崩溃） |
| 4 | 提供 HTML 中 title 无 `<a>`，但 container 有 `<a>`，且无 link selector | 使用 container 的 `<a>` href |
| 5 | 提供显式 link selector ".read-more"，title 元素无 `<a>` | 使用 ".read-more" 匹配的元素 href |
| 6 | 提供 selectors.article = ""（空字符串） | 使用默认 "article" HTML 元素作为容器，返回 articles |

### 验证点

- 相对 URL 被解析为 baseOrigin + href
- 绝对 URL 原样返回，不被修改
- 无效 URL 不崩溃，baseOrigin 为空字符串
- link selector 不存在时 fallback 到 container `<a>`
- 显式 link selector 优先于 title 内的 `<a>`
- 空 article selector 使用默认 "article"

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/meta-ai-blog-adapter.test.ts::should resolve relative URLs to absolute using base origin, should pass through absolute URLs unchanged, should handle invalid base URL gracefully, should fallback to container <a> when title has no <a> and no link selector, should use explicit link selector when provided
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-030-003

### 关联需求

FR-004（MetaAIBlogAdapter — selector validation, Meta model name detection patterns, release type detection priority）

### 测试目标

验证 config 中缺失 selectors 或缺失 selectors.title 时抛出明确配置错误；验证 Meta AI 全系列模型名检测（Llama 4 Scout/Maverick、Llama 4、Llama 3.x 系列、Llama 2、Code Llama、SAM 2、SAM、Imagine 及 generic Llama catch-all）；验证 release_type 检测优先级（deprecation > launch > update > research）和模型名内容检测

### 前置条件

- MetaAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 config.config = null | 抛出 Error("Meta AI blog fetch failed: no selectors configured") |
| 2 | 提供 config.config = undefined | 抛出同样错误 |
| 3 | 提供 selectors = { content: '.body' }（无 title） | 抛出同样错误 |
| 4 | 提供 title 含 "Llama 4 Maverick" | metadata.model_name === "Llama 4 Maverick"（不误匹配为 "Llama 4"） |
| 5 | 提供 titles 分别含 "Llama 3.3"、"Llama 3.2"、"Llama 3.1"、"Llama 3" | metadata.model_name 分别为 "Llama 3.3"、"Llama 3.2"、"Llama 3.1"、"Llama 3" |
| 6 | 提供 title 含 "SAM 2 video segmentation" | metadata.model_name === "SAM 2" |
| 7 | 提供 title 含 "Imagine text to image" | metadata.model_name === "Imagine" |
| 8 | 提供 title 含 "Code Llama programming assistant" | metadata.model_name === "Code Llama" |
| 9 | 提供 title 含 "Llama makes AI open"（无版本号） | metadata.model_name === "Llama"（catch-all 返回匹配文本） |
| 10 | 提供 title "AI progress update"，content 含 "Llama 4 Scout capabilities" | metadata.model_name === "Llama 4 Scout"（从 content 检测） |
| 11 | 提供 title 含 "Deprecating Llama 2 and launching Llama 3" | metadata.release_type === "deprecation"（deprecation 优先 launch） |
| 12 | 提供 title 和 content 不含任何 Meta 模型名或 release 关键词 | metadata.model_name === null，metadata.release_type === null |

### 验证点

- null/undefined config 和缺失 title selector 均抛出 "Meta AI blog fetch failed: no selectors configured"
- Llama 4 Maverick 在 Llama 4 之前匹配（模式顺序正确）
- Llama 3.x 各版本正确区分（3.3/3.2/3.1/3）
- SAM 2、Imagine、Code Llama 模型名正确检测
- generic Llama catch-all 返回匹配的文本（"Llama"）
- content 中的模型名也能被检测（不仅限于 title）
- deprecation 优先于 launch（第一个匹配的 pattern 类型获胜）
- 无匹配时返回 null

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/meta-ai-blog-adapter.test.ts::should throw when config.config is null, should throw when config.config is undefined, should throw when selectors has no title, should detect Llama 4 Scout model_name when specific variant present, should detect SAM 2 and Imagine model names, should detect Code Llama model_name, should detect model name from content when not in title, should detect Llama 4 model_name, should detect Llama 2 model_name, should detect SAM model_name when no version specified
- **Test Type**: Mock

---

### 用例编号

ST-SEC-030-001

### 关联需求

FR-004（MetaAIBlogAdapter — external HTML data handling security）

### 测试目标

验证 adapter 处理来自外部 Meta AI Blog HTML 的数据时不会因恶意或非预期输入崩溃，且正确清理 whitespace，null/undefined config 不产生未处理的 TypeError，空 HTML body 安全返回空数组

### 前置条件

- MetaAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 content 前后含 whitespace 的 HTML | content 被 trim，无前后空格 |
| 2 | 提供 date 为纯空格的 HTML（selectors 匹配到只有空白的元素） | metadata.date === null（空字符串转为 null，不暴露 whitespace） |
| 3 | 提供 config.config = null | 抛出 "Meta AI blog fetch failed: no selectors configured" 而非 TypeError |
| 4 | 提供完全空的 HTML body | 返回空数组，不崩溃 |

### 验证点

- whitespace 被正确 trim，不返回带前后空格的字符串
- 空字符串在 date 字段中安全转换为 null
- null config 不导致未处理的 TypeError（明确的错误消息）
- 空 HTML 不崩溃，返回 []

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: security
- **已自动化**: Yes
- **测试引用**: src/adapters/meta-ai-blog-adapter.test.ts::should trim whitespace from content field, should return empty array for empty HTML, should throw when config.config is null
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-030-001 | FR-004 | VS-1: Given a valid Meta AI Blog HTML page, when MetaAIBlogAdapter.fetch(config) is called, then it returns RawItem[] with title, url, content, and metadata | should extract 2 articles with title, url, content, and enriched metadata | Mock | PASS |
| ST-FUNC-030-002 | FR-004 | VS-1: Config CSS selectors → used to extract data; adapter identity; custom URL and headers; default URL; Llama 4 Scout priority | should have name "meta-ai-blog" and type "model_vendor", should use custom URL and merge custom headers, should use default URL, should detect Llama 4 Scout | Mock | PASS |
| ST-FUNC-030-003 | FR-004 | VS-1 (error paths: HTTP error + network error) | should throw for HTTP 503, should handle HTTP 500 undefined statusText, should propagate network errors | Mock | PASS |
| ST-BNDRY-030-001 | FR-004 | VS-1 (boundary: empty/malformed HTML, missing fields, whitespace date, minimal selectors) | should return empty for empty HTML, should skip empty title, should skip without href, should return defaults for minimal selectors | Mock | PASS |
| ST-BNDRY-030-002 | FR-004 | VS-1 (boundary: URL resolution, link selector fallback, article selector default) | should resolve relative URLs, should pass through absolute URLs, should handle invalid base URL, should fallback to container a, should use link selector | Mock | PASS |
| ST-BNDRY-030-003 | FR-004, NFR-002 | VS-1 (boundary: selector validation, all Meta model name patterns, release type detection priority, content detection) | should throw null/undefined/no-title, Llama pattern tests, SAM/Imagine/Code Llama tests, content detection test | Mock | PASS |
| ST-SEC-030-001 | FR-004 | VS-1 (security: external data handling, whitespace, null config, empty HTML) | should trim content, should return null date for whitespace, should throw for null config, should return empty for empty HTML | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 0 |
| Passed | 0 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
