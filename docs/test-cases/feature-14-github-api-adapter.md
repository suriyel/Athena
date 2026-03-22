# 测试用例集: GitHubApiAdapter

**Feature ID**: 14
**关联需求**: FR-002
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

ST-FUNC-014-001

### 关联需求

FR-002（GitHub Trending Projects Query — detailed repo metadata）

### 测试目标

验证 GitHubApiAdapter 使用有效 GITHUB_TOKEN 获取仓库详情并返回包含 stars、forks、open_issues、topics 的 RawItem[]

### 前置条件

- GITHUB_TOKEN 配置在 .env 或 config 中
- 网络可达 api.github.com

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 配置 adapter，repos 包含 'octocat/Hello-World' | 适配器创建成功 |
| 2 | 调用 fetch(config) | 返回 RawItem[] |
| 3 | 检查返回的 RawItem | title='octocat/Hello-World', url='https://github.com/octocat/Hello-World' |
| 4 | 检查 metadata | stars, forks, open_issues 为 number 类型，topics 为 string[] |

### 验证点

- RawItem 包含正确的 title 和 url
- metadata 包含 stars, forks, open_issues, topics 字段
- Authorization header 包含 Bearer token

### 后置检查

- 无

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/github-api-adapter.test.ts::should return RawItem with correct metadata for a valid repo
- **Test Type**: Real

---

### 用例编号

ST-FUNC-014-002

### 关联需求

FR-002（Unauthenticated API fallback）

### 测试目标

验证无 GITHUB_TOKEN 时，adapter 仍能工作但输出警告日志

### 前置条件

- 无 GITHUB_TOKEN

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 移除 GITHUB_TOKEN 环境变量 | Token 不可用 |
| 2 | 调用 fetch(config) | 仍返回结果 |
| 3 | 检查日志 | 包含 'unauthenticated' 警告 |
| 4 | 检查 HTTP 请求 | 无 Authorization header |

### 验证点

- 无 token 不会导致崩溃
- 日志中包含关于未认证 API 的警告
- 请求不含 Authorization header

### 后置检查

- 恢复 GITHUB_TOKEN

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/github-api-adapter.test.ts::should warn when no token is available and still make requests
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-014-003

### 关联需求

FR-002（Error handling — 404 skip）

### 测试目标

验证当某个仓库返回 404 时，adapter 跳过该仓库并继续处理其他仓库

### 前置条件

- 至少 2 个仓库在 repos 列表中
- 其中一个不存在（返回 404）

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 配置 repos=['missing/repo', 'good/repo'] | 配置成功 |
| 2 | mock 第一个返回 404，第二个返回 200 | API 模拟配置成功 |
| 3 | 调用 fetch(config) | 返回 1 个 RawItem（仅 good/repo） |
| 4 | 检查日志 | 包含 missing/repo 跳过的警告 |

### 验证点

- 404 的仓库被跳过而非抛出异常
- 其余仓库正常处理
- 跳过的仓库被记录在日志中

### 后置检查

- 无

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/github-api-adapter.test.ts::should skip repos that return 404 and process remaining
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-014-001

### 关联需求

FR-002（Empty repos list）

### 测试目标

验证当 repos 列表为空时，adapter 返回空数组且不发出任何 HTTP 请求

### 前置条件

- 无

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 配置 repos=[] | 配置成功 |
| 2 | 调用 fetch(config) | 返回 [] |
| 3 | 检查 fetch 函数 | 未被调用 |

### 验证点

- 空 repos 返回空数组
- 不发出 HTTP 请求

### 后置检查

- 无

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/github-api-adapter.test.ts::should return empty array when repos list is empty
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-014-002

### 关联需求

FR-002（Invalid repo format）

### 测试目标

验证无效的仓库格式（缺少 '/'）被跳过并记录警告

### 前置条件

- repos 列表包含无效格式和有效格式的混合

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 配置 repos=['invalidformat', 'a/b'] | 配置成功 |
| 2 | 调用 fetch(config) | 返回 1 个 RawItem（仅 a/b） |
| 3 | 检查日志 | 包含 'Invalid repo format' 警告 |

### 验证点

- 无效格式的仓库被跳过
- 有效仓库正常处理
- 日志记录了跳过原因

### 后置检查

- 无

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/github-api-adapter.test.ts::should skip repos with invalid format and warn
- **Test Type**: Mock

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-014-001 | FR-002 | verification_steps[0]: valid token → RawItem[] with metadata | github-api-adapter.test.ts::should return RawItem with correct metadata | Real | PASS |
| ST-FUNC-014-002 | FR-002 | verification_steps[1]: no token → unauthenticated with warning | github-api-adapter.test.ts::should warn when no token | Mock | PASS |
| ST-FUNC-014-003 | FR-002 | verification_steps[0]: error handling | github-api-adapter.test.ts::should skip 404 repos | Mock | PASS |
| ST-BNDRY-014-001 | FR-002 | verification_steps[0]: boundary | github-api-adapter.test.ts::should return empty array | Mock | PASS |
| ST-BNDRY-014-002 | FR-002 | verification_steps[0]: boundary | github-api-adapter.test.ts::should skip invalid format | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 1 |
| Passed | 1 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
