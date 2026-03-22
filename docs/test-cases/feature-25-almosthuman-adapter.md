# 测试用例集: AlmostHumanAdapter

**Feature ID**: 25
**关联需求**: NFR-002（Data source extensibility via configuration）, IFR-005（Chinese AI News Sites — almosthuman.cn）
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

ST-FUNC-025-001

### 关联需求

NFR-002（AlmostHumanAdapter — config-driven CSS selector extraction）, IFR-005（almosthuman.cn HTML scraping）

### 测试目标

验证 AlmostHumanAdapter 能正确解析包含多篇中文文章的 almosthuman.cn HTML 页面，返回 RawItem[] 且每项包含中文 title、url、content 和 metadata（author、date）

### 前置条件

- AlmostHumanAdapter 实例已创建（使用 mock fetchFn）
- 提供包含多个 article 元素的有效中文 HTML，带有匹配的 CSS 选择器

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造包含 3 篇中文文章的 HTML，每篇含 title（中文）、link、content（中文）、author（中文）、date | HTML 字符串生成成功 |
| 2 | 创建 config 对象，包含与 HTML 匹配的 CSS selectors（article: 'div.news-item', title: 'h3.news-title', content: '.news-summary', author: '.news-author', date: 'time.news-date'） | SourceConfig 对象创建成功 |
| 3 | 调用 adapter.fetch(config) | 返回包含 3 个 RawItem 的数组 |
| 4 | 检查第一个 item 的 title | 值为 "机器之心专访"（中文字符） |
| 5 | 检查第一个 item 的 url | 值为 https://almosthuman.cn/ai-interview |
| 6 | 检查第一个 item 的 content | 值为 "AI领域最新动态报道..."（中文内容） |
| 7 | 检查 metadata.author 和 metadata.date | author 为 "张伟"，date 为 "2026-03-22" |

### 验证点

- items.length === 3
- 每个 item 的 title 为非空中文字符串
- 每个 item 的 url 以 https:// 开头
- 每个 item 的 content 为字符串类型
- metadata.author 和 metadata.date 均为非 null 字符串

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/almosthuman-adapter.test.ts::should extract 3 articles with Chinese-language fields
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-025-002

### 关联需求

NFR-002（AlmostHumanAdapter — custom CSS selectors from config）

### 测试目标

验证 AlmostHumanAdapter 使用 config 中提供的自定义 CSS 选择器（而非硬编码选择器）来提取数据，确保满足 NFR-002 配置驱动的可扩展性

### 前置条件

- AlmostHumanAdapter 实例已创建
- 提供使用自定义 CSS 类名的 HTML，只有匹配自定义选择器才能正确提取

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造使用 .custom-card、.custom-title、.custom-body、.custom-author、.custom-date 类名的 HTML | HTML 字符串生成成功 |
| 2 | 创建 config，selectors 设为 {article: '.custom-card', title: '.custom-title', content: '.custom-body', author: '.custom-author', date: '.custom-date'} | SourceConfig 对象创建成功 |
| 3 | 调用 adapter.fetch(config) | 返回 1 个 RawItem |
| 4 | 检查 item.title | 与 HTML 中自定义标题一致（"自定义文章"） |
| 5 | 检查 item.content | 与 HTML 中自定义内容一致（"自定义内容"） |
| 6 | 检查 metadata.author 和 metadata.date | 与 HTML 中自定义作者（"自定义作者"）和日期（"2026-03-22"）一致 |

### 验证点

- items.length === 1
- item.title、content、metadata.author 均来自自定义选择器匹配的 HTML 元素
- 标准选择器不会被使用

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/almosthuman-adapter.test.ts::should use custom CSS selectors from config
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-025-003

### 关联需求

IFR-005（AlmostHumanAdapter — error handling for HTTP failures and network errors）

### 测试目标

验证 HTTP 非 2xx 响应和网络错误被正确报告，错误信息包含状态码和状态文本，网络错误向上传播

### 前置条件

- AlmostHumanAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 模拟 HTTP 503 响应（ok=false, status=503, statusText="Service Unavailable"） | mockFetch 返回该响应 |
| 2 | 调用 adapter.fetch(config) | 抛出包含 "503" 的 Error |
| 3 | 模拟 fetchFn 抛出网络错误 Error("ECONNREFUSED") | mockFetch 返回 rejected Promise |
| 4 | 调用 adapter.fetch(config) | 抛出包含 "ECONNREFUSED" 的 Error，原始错误未被修改 |

### 验证点

- HTTP 503 触发错误消息格式为 "AlmostHuman fetch failed: HTTP 503 Service Unavailable"
- 网络错误原样传播到调用者
- 错误信息保持原始内容

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/almosthuman-adapter.test.ts::should throw for HTTP 503 response, should propagate network errors
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-025-001

### 关联需求

NFR-002（AlmostHumanAdapter — empty/malformed HTML and missing fields boundary handling）

### 测试目标

验证空 HTML、缺失 title 的文章、缺失 href 的文章能正确处理不崩溃，以及仅提供 title 选择器时可选字段的默认值行为

### 前置条件

- AlmostHumanAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供空字符串 HTML，有效 selectors | 返回空数组 [] |
| 2 | 提供 2 篇文章，第二篇 title 为空 | 返回 1 个 RawItem（第二篇被跳过） |
| 3 | 提供 1 篇文章，title 存在但无 `<a href>` | 返回空数组 []（被跳过） |
| 4 | 提供仅含 title 选择器的 config（无 content/author/date 选择器） | 返回 RawItem，content=""，metadata.author=null，metadata.date=null |

### 验证点

- 空 HTML 返回 []，不抛出异常
- 空 title 的文章被优雅跳过
- 无 href 的文章被优雅跳过
- 可选字段在无选择器时使用默认值（content=""，author=null，date=null）

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/almosthuman-adapter.test.ts::should return empty array for empty HTML, should skip articles with empty title, should skip articles without href, should return defaults for optional fields when selectors are minimal
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-025-002

### 关联需求

NFR-002（AlmostHumanAdapter — config URL override, default URL, and relative URL resolution）

### 测试目标

验证 config 中无 url 字段时使用默认 URL（https://almosthuman.cn/），以及 HTML 中相对 URL 被正确解析为绝对 URL，自定义 headers 与默认 User-Agent 合并

### 前置条件

- AlmostHumanAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 config.config.url = undefined | fetchFn 使用默认 URL "https://almosthuman.cn/" 调用 |
| 2 | 提供文章 href="/2026/ai-post"（相对路径） | 返回的 item.url 为 "https://almosthuman.cn/2026/ai-post" |
| 3 | 提供自定义 headers: { "X-Custom": "test-value" } | fetchFn 调用时 headers 同时包含 User-Agent 和 X-Custom |

### 验证点

- 无 url 配置时使用默认 almosthuman.cn URL "https://almosthuman.cn/"
- 相对路径被拼接为绝对 URL（baseOrigin + relative path）
- 自定义 headers 与默认 User-Agent 合并

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/almosthuman-adapter.test.ts::should use default URL when config has no url field, should resolve relative URLs to absolute, should merge custom headers from config
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-025-003

### 关联需求

NFR-002（AlmostHumanAdapter — selector validation and config edge cases）

### 测试目标

验证 config 中缺失 selectors 或缺失 selectors.title 时，adapter 抛出明确的配置错误；以及 invalid base URL 和 explicit link selector 的正确处理

### 前置条件

- AlmostHumanAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 config.config = null | 抛出 Error("AlmostHuman fetch failed: no selectors configured") |
| 2 | 提供 config.config = undefined | 抛出 Error("AlmostHuman fetch failed: no selectors configured") |
| 3 | 提供 config.config.selectors = { content: '.body' }（有 selectors 但无 title） | 抛出 Error("AlmostHuman fetch failed: no selectors configured") |
| 4 | 提供 selectors.author 指向 HTML 中不存在的 CSS 选择器 | 不抛出异常，metadata.author = null |
| 5 | 提供 explicit link selector ".news-link"，HTML 中 title 和 link 分离 | 使用 link selector 提取 URL，而非 title 中的 a 标签 |
| 6 | 提供 config.config.url = "not-a-valid-url"（无效 URL），HTML 含相对 href | baseOrigin 回退为空字符串，item.url 为相对路径 |

### 验证点

- null config 抛出 "no selectors configured" 而非 TypeError
- undefined config 同样抛出 "no selectors configured"
- 有 selectors 但缺失 title 同样抛出 "no selectors configured"
- 可选选择器匹配不到元素时返回 null 而非崩溃
- explicit link selector 正确使用
- 无效 base URL 不崩溃，baseOrigin 降级为空字符串

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/almosthuman-adapter.test.ts::should throw when config.config is null, should throw when config.config is undefined, should throw when selectors has no title, should return null for author/date when selectors match nothing, should use explicit link selector when provided, should handle invalid base URL gracefully
- **Test Type**: Mock

---

### 用例编号

ST-SEC-025-001

### 关联需求

IFR-005（AlmostHumanAdapter — external HTML data handling security）

### 测试目标

验证 adapter 处理来自外部 HTML 的数据时不会因恶意或非预期输入崩溃，且正确清理 whitespace，null/undefined config 不产生未处理的 TypeError

### 前置条件

- AlmostHumanAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供 title 前后含 whitespace 和换行的 HTML | title 被 trim，无前后空格/换行 |
| 2 | 提供 author 为纯空格的 HTML（selectors 匹配到只有空白的元素） | metadata.author = null（空字符串转为 null） |
| 3 | 提供 config.config = null | 抛出 "no selectors configured" 而非 TypeError |
| 4 | 提供 config.config = undefined | 抛出 "no selectors configured" 而非 TypeError |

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
- **测试引用**: src/adapters/almosthuman-adapter.test.ts::should extract 3 articles with Chinese-language fields, should return null for author/date when selectors match nothing, should throw when config.config is null, should throw when config.config is undefined
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-025-001 | NFR-002, IFR-005 | VS-1: Valid almosthuman.cn HTML → RawItem[] with Chinese-language title, url, content, metadata | should extract 3 articles with Chinese-language fields | Mock | PASS |
| ST-FUNC-025-002 | NFR-002 | VS-1: Config CSS selectors → used to extract data | should use custom CSS selectors from config | Mock | PASS |
| ST-FUNC-025-003 | IFR-005 | VS-1 (error: HTTP error + network error) | should throw for HTTP 503, should propagate network errors | Mock | PASS |
| ST-BNDRY-025-001 | NFR-002 | VS-1 (boundary: empty/malformed HTML, missing fields) | should return empty array for empty HTML + others | Mock | PASS |
| ST-BNDRY-025-002 | NFR-002 | VS-1 (boundary: URL resolution, headers merge) | should use default URL, should resolve relative URLs, should merge custom headers | Mock | PASS |
| ST-BNDRY-025-003 | NFR-002 | VS-1 (boundary: selector validation, link selector, invalid URL) | should throw when config null/undefined + others | Mock | PASS |
| ST-SEC-025-001 | IFR-005 | VS-1 (security: external data handling) | should extract 3 articles + others | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 0 |
| Passed | 0 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
