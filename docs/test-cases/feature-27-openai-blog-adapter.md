# 测试用例集: OpenAIBlogAdapter

**Feature ID**: 27
**关联需求**: FR-004（Model Updates Query）, FR-005（Scheduled Data Collection）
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

ST-FUNC-027-001

### 关联需求

FR-004（Model Updates Query）, FR-005（Scheduled Data Collection）

### 测试目标

验证 OpenAIBlogAdapter 能正确解析包含多篇文章的 OpenAI blog HTML 页面，返回 RawItem[] 且每项包含 title、url、content 和 metadata（author、date、model_name、release_type），model_name 和 release_type 从标题和内容中正确检测

### 前置条件

- OpenAIBlogAdapter 实例已创建（使用 mock fetchFn）
- 提供包含多个 article 元素的有效 HTML，文章标题和内容中包含已知模型名和发布类型关键词

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造包含 3 篇文章的 HTML：(1) "Introducing GPT-5"（launch）, (2) "GPT-4o update"（update）, (3) "Sora research paper"（research），每篇含 title、link、content、author、date | HTML 字符串生成成功 |
| 2 | 创建 config 对象，包含与 HTML 匹配的 CSS selectors（article: 'div.post-card', title: 'h3.post-title', content: '.post-summary', author: '.post-author', date: 'time.post-date'） | SourceConfig 对象创建成功 |
| 3 | 调用 adapter.fetch(config) | 返回包含 3 个 RawItem 的数组 |
| 4 | 检查每个 item 的 title、url、content | 值与 HTML 中对应文章一致 |
| 5 | 检查 metadata.model_name | 分别为 "GPT-5"、"GPT-4o"、"Sora" |
| 6 | 检查 metadata.release_type | 分别为 "launch"、"update"、"research" |
| 7 | 检查 metadata.author 和 metadata.date | 非 null 字符串 |

### 验证点

- items.length === 3
- 每个 item 的 title 为非空字符串
- 每个 item 的 url 以 https:// 开头
- metadata.model_name 分别为 "GPT-5"、"GPT-4o"、"Sora"
- metadata.release_type 分别为 "launch"、"update"、"research"
- metadata.author 和 metadata.date 均为非 null 字符串

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/openai-blog-adapter.test.ts::T01 happy-path 3 articles with model names and release types
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-027-002

### 关联需求

FR-004（OpenAIBlogAdapter — config-driven CSS selector extraction and adapter identity）

### 测试目标

验证 OpenAIBlogAdapter 使用 config 中提供的自定义 CSS 选择器来提取数据，且 adapter.name === "openai-blog"、adapter.type === "model_vendor"

### 前置条件

- OpenAIBlogAdapter 实例已创建
- 提供使用自定义 CSS 类名的 HTML

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 检查 adapter.name | 值为 "openai-blog" |
| 2 | 检查 adapter.type | 值为 "model_vendor" |
| 3 | 构造使用 .custom-card、.custom-title、.custom-body、.custom-author、.custom-date 类名的 HTML | HTML 字符串生成成功 |
| 4 | 创建 config，selectors 设为 {article: '.custom-card', title: '.custom-title', content: '.custom-body', author: '.custom-author', date: '.custom-date'} | SourceConfig 对象创建成功 |
| 5 | 调用 adapter.fetch(config) | 返回正确解析的 RawItem |
| 6 | 检查 item.title、content、metadata.author | 与 HTML 中自定义选择器元素一致 |

### 验证点

- adapter.name === "openai-blog"
- adapter.type === "model_vendor"
- 自定义选择器正确提取数据

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/openai-blog-adapter.test.ts::T02 custom selectors, T04 adapter identity
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-027-003

### 关联需求

FR-004（OpenAIBlogAdapter — error handling for HTTP failures and network errors）

### 测试目标

验证 HTTP 非 2xx 响应和网络错误被正确报告，错误信息包含状态码和状态文本，网络错误向上传播

### 前置条件

- OpenAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 模拟 HTTP 503 响应（ok=false, status=503, statusText="Service Unavailable"） | mockFetch 返回该响应 |
| 2 | 调用 adapter.fetch(config) | 抛出包含 "503" 的 Error |
| 3 | 模拟 fetchFn 抛出网络错误 Error("ECONNREFUSED") | mockFetch 返回 rejected Promise |
| 4 | 调用 adapter.fetch(config) | 抛出包含 "ECONNREFUSED" 的 Error，原始错误未被修改 |

### 验证点

- HTTP 503 触发错误消息格式为 "OpenAI blog fetch failed: HTTP 503 Service Unavailable"
- 网络错误原样传播到调用者

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/openai-blog-adapter.test.ts::T07 HTTP 503, T08 network error
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-027-001

### 关联需求

FR-004（OpenAIBlogAdapter — empty/malformed HTML, missing title/href, minimal selectors）

### 测试目标

验证空 HTML、缺失 title 的文章、缺失 href 的文章能正确处理不崩溃，以及仅提供 title 选择器时可选字段的默认值行为，model_name 和 release_type 在无匹配时返回 null

### 前置条件

- OpenAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供空字符串 HTML，有效 selectors | 返回空数组 [] |
| 2 | 提供 2 篇文章，第二篇 title 为空 | 返回 1 个 RawItem（第二篇被跳过） |
| 3 | 提供 1 篇文章，title 存在但无 `<a href>` | 返回空数组 []（被跳过） |
| 4 | 提供仅含 title 选择器的 config（无 content/author/date 选择器），标题为 "General company news" | 返回 RawItem，content=""，metadata.author=null，metadata.date=null，model_name=null，release_type=null |
| 5 | 提供 author/date selectors 但 HTML 中无匹配元素 | metadata.author=null, metadata.date=null |

### 验证点

- 空 HTML 返回 []，不抛出异常
- 空 title 的文章被优雅跳过
- 无 href 的文章被优雅跳过
- 可选字段在无选择器时使用默认值（content=""，author=null，date=null）
- 无关键词匹配时 model_name=null, release_type=null

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/openai-blog-adapter.test.ts::T09 empty HTML, T10 empty title, T11 missing href, T03 minimal selectors, T18 unmatched selectors, T21 no model name, T23 no release type
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-027-002

### 关联需求

FR-004（OpenAIBlogAdapter — URL resolution, default URL, headers merge, link selector）

### 测试目标

验证 config 中无 url 字段时使用默认 URL（https://openai.com/blog），相对 URL 被正确解析为绝对 URL，自定义 headers 与默认 User-Agent 合并，explicit link selector 正确使用

### 前置条件

- OpenAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 config.config.url = undefined | fetchFn 使用默认 URL "https://openai.com/blog" 调用 |
| 2 | 提供文章 href="/blog/gpt-5"（相对路径），baseUrl = "https://openai.com/blog" | 返回的 item.url 为 "https://openai.com/blog/gpt-5" |
| 3 | 提供自定义 headers: { "X-Custom": "test-value" } | fetchFn 调用时 headers 同时包含 User-Agent 和 X-Custom |
| 4 | 提供 explicit link selector ".post-link"，HTML 中 title 和 link 分离 | 使用 link selector 提取 URL |
| 5 | 提供 config.config.url = "not-a-valid-url"（无效 URL），HTML 含相对 href | baseOrigin 回退为空字符串，item.url 为相对路径 |

### 验证点

- 无 url 配置时使用默认 URL "https://openai.com/blog"
- 相对路径被拼接为绝对 URL（baseOrigin + relative path）
- 自定义 headers 与默认 User-Agent 合并
- explicit link selector 正确使用
- 无效 base URL 不崩溃，baseOrigin 降级为空字符串

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/openai-blog-adapter.test.ts::T12 relative URL, T13 default URL, T14 custom headers, T16 link selector, T17 invalid base URL
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-027-003

### 关联需求

FR-004（OpenAIBlogAdapter — selector validation, model name detection, release type priority）

### 测试目标

验证 config 中缺失 selectors 或缺失 selectors.title 时抛出明确配置错误；验证 model_name 在 content 中检测（不仅在 title 中）；验证 release_type 的优先级顺序（deprecation > launch > update > research）

### 前置条件

- OpenAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 config.config = null | 抛出 Error("OpenAI blog fetch failed: no selectors configured") |
| 2 | 提供 config.config = undefined | 抛出 Error("OpenAI blog fetch failed: no selectors configured") |
| 3 | 提供 config.config.selectors = { content: '.body' }（有 selectors 但无 title） | 抛出 Error("OpenAI blog fetch failed: no selectors configured") |
| 4 | 提供 title="Company update"，content 包含 "GPT-4o mini improvements" | metadata.model_name === "GPT-4o"（从 content 中检测） |
| 5 | 提供 title="Introducing o3 model" | metadata.model_name === "o3" |
| 6 | 提供 title="Deprecating old models and launching new ones" | metadata.release_type === "deprecation"（deprecation 优先于 launch） |
| 7 | 提供 title="Deprecating GPT-3.5 Turbo" | metadata.release_type === "deprecation" |

### 验证点

- null config 抛出 "no selectors configured"
- undefined config 抛出 "no selectors configured"
- 缺失 title selector 抛出 "no selectors configured"
- model_name 从 content 和 title 中均可检测
- o3 model 正确检测
- deprecation 优先级高于 launch
- deprecation 关键词正确匹配

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/openai-blog-adapter.test.ts::T05 null config, T15 undefined config, T06 no title selector, T20 model in content, T19 o3 detection, T24 deprecation priority, T22 deprecation detection
- **Test Type**: Mock

---

### 用例编号

ST-SEC-027-001

### 关联需求

FR-004（OpenAIBlogAdapter — external HTML data handling security）

### 测试目标

验证 adapter 处理来自外部 HTML 的数据时不会因恶意或非预期输入崩溃，且正确清理 whitespace，null/undefined config 不产生未处理的 TypeError

### 前置条件

- OpenAIBlogAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 title 前后含 whitespace 和换行的 HTML | title 被 trim，无前后空格/换行 |
| 2 | 提供 author 为纯空格的 HTML（selectors 匹配到只有空白的元素） | metadata.author = null（空字符串转为 null） |
| 3 | 提供 config.config = null | 抛出 "OpenAI blog fetch failed: no selectors configured" 而非 TypeError |
| 4 | 提供 config.config = undefined | 抛出 "OpenAI blog fetch failed: no selectors configured" 而非 TypeError |

### 验证点

- whitespace 被正确 trim
- 空字符串在 author/date 字段中转换为 null
- null/undefined config 不导致未处理的 TypeError

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: security
- **已自动化**: Yes
- **测试引用**: src/adapters/openai-blog-adapter.test.ts::T01 articles with trimming, T18 unmatched selectors, T05 null config, T15 undefined config
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-027-001 | FR-004, FR-005 | VS-1: Valid OpenAI blog HTML → RawItem[] with title, url, content, metadata including model_name and release_type | T01 happy-path 3 articles | Mock | PASS |
| ST-FUNC-027-002 | FR-004 | VS-1: Config CSS selectors → used to extract data; adapter identity | T02 custom selectors, T04 adapter identity | Mock | PASS |
| ST-FUNC-027-003 | FR-004 | VS-1 (error: HTTP error + network error) | T07 HTTP 503, T08 network error | Mock | PASS |
| ST-BNDRY-027-001 | FR-004 | VS-1 (boundary: empty/malformed HTML, missing fields, no model/release detection) | T09 empty HTML, T10 empty title, T11 missing href, T03 minimal, T18 unmatched, T21 no model, T23 no release | Mock | PASS |
| ST-BNDRY-027-002 | FR-004 | VS-1 (boundary: URL resolution, headers, link selector, invalid URL) | T12 relative URL, T13 default URL, T14 headers, T16 link selector, T17 invalid URL | Mock | PASS |
| ST-BNDRY-027-003 | FR-004 | VS-1 (boundary: selector validation, model detection in content, release type priority) | T05 null, T15 undefined, T06 no title, T20 model in content, T19 o3, T24 priority, T22 deprecation | Mock | PASS |
| ST-SEC-027-001 | FR-004 | VS-1 (security: external data handling, whitespace, null config) | T01 trimming, T18 unmatched, T05 null, T15 undefined | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 0 |
| Passed | 0 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
