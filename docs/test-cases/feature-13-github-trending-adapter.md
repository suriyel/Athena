# 测试用例集: GitHubTrendingAdapter

**Feature ID**: 13
**关联需求**: FR-002（GitHub Trending Projects — data collection）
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

ST-FUNC-013-001

### 关联需求

FR-002（GitHubTrendingAdapter — parse trending HTML）

### 测试目标

验证 GitHubTrendingAdapter 能正确解析 GitHub Trending HTML 页面并返回包含 title（owner/repo 格式）、url、content（描述）和 metadata（stars）的 RawItem[]

### 前置条件

- GitHubTrendingAdapter 实例已创建
- 提供包含多个 article.Box-row 元素的有效 HTML

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造包含 3 个仓库的 GitHub Trending HTML | HTML 字符串生成成功 |
| 2 | 调用 adapter.fetch(config) | 返回 3 个 RawItem |
| 3 | 检查第一个 item 的 title | 格式为 "owner/repo" |
| 4 | 检查 url | 格式为 "https://github.com/owner/repo" |
| 5 | 检查 metadata.stars | 为正确解析的数字（逗号已去除） |

### 验证点

- items.length === 3
- title 格式正确（owner/repo）
- url 以 https://github.com/ 开头
- metadata.stars 为数字类型
- metadata.language 和 metadata.todayStars 正确提取

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/github-trending-adapter.test.ts::should parse trending HTML and return RawItem[] with correct fields
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-013-002

### 关联需求

FR-002（GitHubTrendingAdapter — network error handling）

### 测试目标

验证当 GitHub Trending 页面不可达时，adapter 抛出错误供 PipelineService 重试策略处理

### 前置条件

- GitHubTrendingAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 模拟 fetch 抛出网络错误 | mockFetch 返回 rejected Promise |
| 2 | 调用 adapter.fetch(config) | 抛出包含错误信息的 Error |
| 3 | 验证错误信息 | 包含原始网络错误描述 |

### 验证点

- fetch 抛出的错误向上传播
- 错误信息保持原样

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/github-trending-adapter.test.ts::should propagate network errors to caller
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-013-003

### 关联需求

FR-002（GitHubTrendingAdapter — HTTP error handling）

### 测试目标

验证 HTTP 非 200 响应（如 503）导致抛出包含状态码的错误

### 前置条件

- GitHubTrendingAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 模拟 HTTP 503 响应 | mockFetch 返回 ok=false, status=503 |
| 2 | 调用 adapter.fetch(config) | 抛出包含 "503" 的 Error |

### 验证点

- 错误信息包含 HTTP 状态码

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/github-trending-adapter.test.ts::should throw error for non-200 HTTP responses
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-013-001

### 关联需求

FR-002（GitHubTrendingAdapter — empty/malformed HTML boundary）

### 测试目标

验证空 HTML、无 article 元素的 HTML、以及缺失关键字段的 article 能正确处理不崩溃

### 前置条件

- GitHubTrendingAdapter 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 提供空字符串 HTML | 返回空数组 [] |
| 2 | 提供无 article 元素的 HTML | 返回空数组 [] |
| 3 | 提供含缺失 href 的 article | 跳过该 article，不崩溃 |

### 验证点

- 空 HTML → []
- 无 article → []
- 缺失字段 → 优雅跳过

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/github-trending-adapter.test.ts::should return empty array for empty HTML
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-013-002

### 关联需求

FR-002（GitHubTrendingAdapter — real GitHub integration）

### 测试目标

验证 adapter 能成功抓取真实 github.com/trending 页面并解析出有效的仓库数据

### 前置条件

- GITHUB_TOKEN 已配置
- 网络可访问 github.com

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 使用真实 undici fetch 创建 adapter | adapter 创建成功 |
| 2 | 调用 adapter.fetch(config) | 返回 RawItem[] |
| 3 | 验证返回数量 | 大于 0，小于等于 30 |
| 4 | 验证第一个 item 结构 | title 为 owner/repo 格式，url 以 https://github.com/ 开头，stars ≥ 0 |

### 验证点

- 返回非空数组
- title 格式为 owner/repo
- url 格式正确
- stars 为非负数

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/github-trending-adapter.test.ts::should fetch and parse real github.com/trending page
- **Test Type**: Real

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-013-001 | FR-002 | VS-1: Valid HTML → RawItem[] with title, url, content, metadata | should parse trending HTML and return RawItem[] with correct fields | Mock | PASS |
| ST-FUNC-013-002 | FR-002 | VS-2: Unreachable page → error for retry | should propagate network errors to caller | Mock | PASS |
| ST-FUNC-013-003 | FR-002 | VS-2: HTTP error → error with status | should throw error for non-200 HTTP responses | Mock | PASS |
| ST-BNDRY-013-001 | FR-002 | VS-1 (boundary: empty/malformed) | should return empty array for empty HTML | Mock | PASS |
| ST-BNDRY-013-002 | FR-002 | VS-1 (integration: real page) | should fetch and parse real github.com/trending page | Real | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 1 |
| Passed | 1 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
