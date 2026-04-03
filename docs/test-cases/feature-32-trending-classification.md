# 测试用例集: Trending classification (FR-002b)

**Feature ID**: 32
**关联需求**: FR-002b
**日期**: 2026-04-03
**测试标准**: ISO/IEC/IEEE 29119-3
**模板版本**: 1.0

---

## 摘要

| 类别 | 用例数 |
|------|--------|
| functional | 7 |
| boundary | 3 |
| ui | 0 |
| security | 0 |
| accessibility | 0 |
| performance | 0 |
| **合计** | **10** |

---

### 用例编号

ST-FUNC-032-001

### 关联需求

FR-002b（Trending Category Classification — AC-1: repo with topics returns topics array）

### 测试目标

验证：当 GitHub 仓库拥有 topics 标签（如 ['machine-learning', 'python']）时，`get_trending` 结果中该仓库的 `topics` 字段包含完整的 topics 列表。

### 前置条件

- PostgreSQL 容器已运行，Athena 服务已启动（health endpoint 正常响应）
- 执行 `npx vitest run src/services/normalizer.test.ts` — 测试套件可用
- `DATABASE_URL` 环境变量已配置指向 athena 数据库

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 `normalizeItem(rawGitHubItem, 'github', logger)`，其中 `rawGitHubItem.metadata.topics = ['machine-learning', 'python']`，无 `metadata.tags` | 函数返回，无异常 |
| 2 | 检查返回值 `result.tags` | `result.tags` 深度等于 `['machine-learning', 'python']` |
| 3 | 检查 `mockLogger.warn` 是否被调用（field='tags' 或 field='topics'） | `warn` 未被调用 |
| 4 | 运行单元测试 `T-32-01`：`npx vitest run src/services/normalizer.test.ts --reporter=verbose` | 测试 "should map metadata.topics to tags for github source (T-32-01)" PASS |

### 验证点

- `result.tags` 严格等于 `['machine-learning', 'python']`（数组内容与顺序完全匹配）
- 未因 `metadata.tags` 缺失而触发 `warn` 警告

### 后置检查

- 测试为纯函数测试，无状态残留，无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: `src/services/normalizer.test.ts::normalizeItem — Feature #32 trending classification::should map metadata.topics to tags for github source (T-32-01)`
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-032-002

### 关联需求

FR-002b（Trending Category Classification — AC-2: repo with no topics returns empty array）

### 测试目标

验证：当 GitHub 仓库没有 GitHub topics（`metadata.topics = []`）时，`get_trending` 结果中该仓库的 `topics` 字段为空数组，且无警告日志。

### 前置条件

- `normalizeItem` 函数可用
- mock logger 已就绪

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 `normalizeItem(rawGitHubItem, 'github', logger)`，其中 `rawGitHubItem.metadata.topics = []` | 函数正常返回 |
| 2 | 检查 `result.tags` | `result.tags` 深度等于 `[]` |
| 3 | 检查 `mockLogger.warn` 未被调用（field='tags' 或 field='topics'） | 没有 warn 调用 |
| 4 | 运行测试 `T-32-02`：`npx vitest run src/services/normalizer.test.ts --reporter=verbose` | 测试 "should return empty tags and no warning when metadata.topics is empty array (T-32-02)" PASS |

### 验证点

- `result.tags` 等于 `[]`（空数组，非 null/undefined）
- `warn` 未被触发（空 topics 是合法状态）

### 后置检查

- 无状态，无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: `src/services/normalizer.test.ts::normalizeItem — Feature #32 trending classification::should return empty tags and no warning when metadata.topics is empty array (T-32-02)`
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-032-003

### 关联需求

FR-002b（Trending Category Classification — AC-1: topics consistency between tags and sourceSpecific）

### 测试目标

验证：`NormalizedItem.tags` 与 `NormalizedItem.sourceSpecific.topics` 均从 `metadata.topics` 读取，两者保持一致，不存在字段不同步的问题。

### 前置条件

- `normalizeItem` 函数可用
- mock logger 已就绪

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 `normalizeItem(rawGitHubItem, 'github', logger)`，`rawGitHubItem.metadata.topics = ['nlp']` | 函数正常返回 |
| 2 | 检查 `result.tags` | `result.tags` 等于 `['nlp']` |
| 3 | 检查 `result.sourceSpecific.topics` | `result.sourceSpecific.topics` 也等于 `['nlp']` |
| 4 | 运行测试 `T-32-03`：`npx vitest run src/services/normalizer.test.ts --reporter=verbose` | 测试 "should have consistent tags and sourceSpecific.topics from metadata.topics (T-32-03)" PASS |

### 验证点

- `result.tags` 与 `result.sourceSpecific.topics` 均等于 `['nlp']`（字段一致性）

### 后置检查

- 无状态，无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: `src/services/normalizer.test.ts::normalizeItem — Feature #32 trending classification::should have consistent tags and sourceSpecific.topics from metadata.topics (T-32-03)`
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-032-004

### 关联需求

FR-002b（Trending Category Classification — non-github source regression: news tags path unchanged）

### 测试目标

验证：feature #32 的修改不会破坏 news 数据源的 `metadata.tags` 提取路径，tags 仍从 `metadata.tags` 读取。

### 前置条件

- `normalizeItem` 函数可用（news source）
- mock logger 已就绪

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 `normalizeItem(newsRawItem, 'news', logger)`，其中 `newsRawItem.metadata.tags = ['ai', 'llm']` | 函数正常返回 |
| 2 | 检查 `result.tags` | `result.tags` 等于 `['ai', 'llm']` |
| 3 | 运行测试 `T-32-04`：`npx vitest run src/services/normalizer.test.ts --reporter=verbose` | 测试 "should still use metadata.tags for news source (T-32-04)" PASS |

### 验证点

- news source 的 `result.tags` 读取自 `metadata.tags`，值为 `['ai', 'llm']`

### 后置检查

- 无状态，无需清理

### 元数据

- **优先级**: Medium
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: `src/services/normalizer.test.ts::normalizeItem — Feature #32 trending classification::should still use metadata.tags for news source (T-32-04)`
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-032-005

### 关联需求

FR-002b（Trending Category Classification — non-github source regression: model_vendor tags path unchanged）

### 测试目标

验证：feature #32 的修改不会破坏 model_vendor 数据源的 `metadata.tags` 提取路径。

### 前置条件

- `normalizeItem` 函数可用（model_vendor source）
- mock logger 已就绪

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 `normalizeItem(modelVendorRawItem, 'model_vendor', logger)`，`metadata.tags = ['llm']` | 函数正常返回 |
| 2 | 检查 `result.tags` | `result.tags` 等于 `['llm']` |
| 3 | 运行测试 `T-32-05`：`npx vitest run src/services/normalizer.test.ts --reporter=verbose` | 测试 "should still use metadata.tags for model_vendor source (T-32-05)" PASS |

### 验证点

- model_vendor source 的 `result.tags` 读取自 `metadata.tags`，值为 `['llm']`

### 后置检查

- 无状态，无需清理

### 元数据

- **优先级**: Medium
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: `src/services/normalizer.test.ts::normalizeItem — Feature #32 trending classification::should still use metadata.tags for model_vendor source (T-32-05)`
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-032-006

### 关联需求

FR-002b（Trending Category Classification — error handling: non-array topics）

### 测试目标

验证：当 `metadata.topics` 为非数组类型（如字符串）时，`normalizeItem` 返回空数组，并记录带 `field='topics'` 的 warn 日志。

### 前置条件

- `normalizeItem` 函数可用
- mock logger 已就绪

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 `normalizeItem(rawItem, 'github', logger)`，`metadata.topics = 'not-an-array'` | 函数正常返回（不抛出） |
| 2 | 检查 `result.tags` | `result.tags` 等于 `[]` |
| 3 | 检查 `mockLogger.warn` 的调用参数 | `warn` 被调用，第一个参数包含 `{ field: 'topics', url: 'https://example.com/test', value: 'not-an-array' }`，第二个参数为 `'Invalid type for topics in raw item'` |
| 4 | 运行测试 `T-32-06`：`npx vitest run src/services/normalizer.test.ts --reporter=verbose` | 测试 "should return empty tags and warn topics field when metadata.topics is non-array (T-32-06)" PASS |

### 验证点

- `result.tags` 为 `[]`
- `warn` 被精确调用，包含 `field: 'topics'` 与 `value: 'not-an-array'`

### 后置检查

- 无状态，无需清理

### 元数据

- **优先级**: Medium
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: `src/services/normalizer.test.ts::normalizeItem — Feature #32 trending classification::should return empty tags and warn topics field when metadata.topics is non-array (T-32-06)`
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-032-007

### 关联需求

FR-002b（Trending Category Classification — error handling: unknown source type）

### 测试目标

验证：当传入未知的 `source` 类型时，`normalizeItem` 抛出 `Error('Unknown source type: unknown')`，防止静默错误。

### 前置条件

- `normalizeItem` 函数可用
- TypeScript `as any` 绕过类型系统传入无效源类型

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 `normalizeItem(rawItem, 'unknown' as any, logger)` | 抛出错误 |
| 2 | 检查抛出的错误信息 | 错误信息为 `'Unknown source type: unknown'` |
| 3 | 运行测试 `T-32-12`：`npx vitest run src/services/normalizer.test.ts --reporter=verbose` | 测试 "should throw for unknown source type (T-32-12)" PASS |

### 验证点

- 调用 `normalizeItem` 时抛出 `Error` 且消息匹配 `'Unknown source type: unknown'`

### 后置检查

- 无状态，无需清理

### 元数据

- **优先级**: Medium
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: `src/services/normalizer.test.ts::normalizeItem — Feature #32 trending classification::should throw for unknown source type (T-32-12)`
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-032-001

### 关联需求

FR-002b（Trending Category Classification — boundary: null/absent topics）

### 测试目标

验证：当 `metadata.topics` 为 `null` 或完全缺失时，`normalizeItem` 返回 `[]` 且不发出警告日志（空主题是合法状态，非错误）。

### 前置条件

- `normalizeItem` 函数可用
- mock logger 已就绪

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 `normalizeItem(rawItem, 'github', logger)`，`metadata = { topics: null, date: '2026-01-01' }` | 函数正常返回 |
| 2 | 检查 `result.tags` | `result.tags` 等于 `[]` |
| 3 | 检查 `mockLogger.warn` | 未被调用（null 不触发警告） |
| 4 | 调用 `normalizeItem(rawItem, 'github', logger)`，`metadata = { date: '2026-01-01' }` （无 topics 键） | 函数正常返回 |
| 5 | 检查 `result.tags` 与 warn 调用 | `result.tags` 等于 `[]`；`warn` 未被调用 |
| 6 | 运行测试 `T-32-07`、`T-32-08`：`npx vitest run src/services/normalizer.test.ts --reporter=verbose` | 两个测试均 PASS |

### 验证点

- `metadata.topics = null` → `result.tags = []`，无 warn
- `metadata.topics` 键缺失 → `result.tags = []`，无 warn

### 后置检查

- 无状态，无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: `src/services/normalizer.test.ts::normalizeItem — Feature #32 trending classification::should return empty tags with no warning when metadata.topics is null (T-32-08)` + `::should return empty tags with no warning when metadata.topics is absent (T-32-07)`
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-032-002

### 关联需求

FR-002b（Trending Category Classification — boundary: single topic + topics-over-tags precedence）

### 测试目标

验证：(1) 单个 topic 元素被正确返回（无截断/重复）；(2) 当 `metadata.topics` 与 `metadata.tags` 同时存在时，github source 以 `topics` 为准，`tags` 被忽略。

### 前置条件

- `normalizeItem` 函数可用
- mock logger 已就绪

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 `normalizeItem`，`metadata.topics = ['python']`，source='github' | 函数正常返回 |
| 2 | 检查 `result.tags` | `result.tags` 等于 `['python']`（单元素，无重复） |
| 3 | 调用 `normalizeItem`，`metadata = { topics: ['a'], tags: ['b'], date: '2026-01-01' }`，source='github' | 函数正常返回 |
| 4 | 检查 `result.tags` | `result.tags` 等于 `['a']`；`result.tags` 不包含 `'b'` |
| 5 | 运行测试 `T-32-10`、`T-32-11`：`npx vitest run src/services/normalizer.test.ts --reporter=verbose` | 两个测试均 PASS |

### 验证点

- 单 topic 场景：`result.tags = ['python']`
- 双字段场景：`result.tags = ['a']`（topics 优先，tags 被忽略）

### 后置检查

- 无状态，无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: `src/services/normalizer.test.ts::normalizeItem — Feature #32 trending classification::should return single-element tags array from single metadata.topics entry (T-32-10)` + `::should use metadata.topics over metadata.tags for github source when both present (T-32-11)`
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-032-003

### 关联需求

FR-002b（Trending Category Classification — integration boundary: topics persisted to DB）

### 测试目标

验证：`normalizeItem` 产出的 `tags` 字段能够通过 `ContentRepository.insert` 正确写入 PostgreSQL `contents.tags` 列，并可通过 `findByUrl` 读回（端到端存储路径验证，基于真实 DB）。

### 前置条件

- PostgreSQL 容器已运行，`DATABASE_URL` 已配置
- `ContentRepository` 可用，数据库 schema 已部署（`contents` 表存在 `tags text[]` 列）
- 测试前清理 URL `https://test.example.com/normalizer-topics-32-intg` 对应记录

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 `normalizeItem(rawItem, 'github')`，`metadata.topics = ['rl', 'reinforcement-learning']` | `normalized.tags` 等于 `['rl', 'reinforcement-learning']` |
| 2 | 调用 `contentRepo.insert(normalized)` | 返回已插入记录，`inserted.tags` 等于 `['rl', 'reinforcement-learning']` |
| 3 | 调用 `contentRepo.findByUrl(testUrl)` | 返回非 null 记录，`found.tags` 等于 `['rl', 'reinforcement-learning']` |
| 4 | 运行集成测试 `T-32-13`：`npx vitest run src/services/__tests__/normalizer-topics-integration.test.ts --reporter=verbose` | 测试 "[integration] feature#32 should persist github topics as contents.tags via ContentRepository (T-32-13)" PASS |
| 5 | 验证测试 finally 块清理了 test URL 行 | 数据库中无残留测试数据 |

### 验证点

- `normalized.tags` = `['rl', 'reinforcement-learning']`（normalizer 层）
- `inserted.tags` = `['rl', 'reinforcement-learning']`（insert 层）
- `found.tags` = `['rl', 'reinforcement-learning']`（DB 读回层）

### 后置检查

- 集成测试 finally 块自动删除测试 URL 记录
- 调用 `closeDb()` 关闭数据库连接

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: `src/services/__tests__/normalizer-topics-integration.test.ts::[integration] feature#32 should persist github topics as contents.tags via ContentRepository (T-32-13)`
- **Test Type**: Real

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|-----------|------|
| ST-FUNC-032-001 | FR-002b AC-1 | Given a repo with GitHub topics ['machine-learning', 'python'], when included in get_trending results, then its topics field contains ['machine-learning', 'python'] | T-32-01: `normalizeItem — Feature #32 trending classification::should map metadata.topics to tags for github source (T-32-01)` | Mock | PASS |
| ST-FUNC-032-002 | FR-002b AC-2 | Given a repo with no GitHub topics, when included in get_trending results, then its topics field is an empty array [] | T-32-02: `normalizeItem — Feature #32 trending classification::should return empty tags and no warning when metadata.topics is empty array (T-32-02)` | Mock | PASS |
| ST-FUNC-032-003 | FR-002b AC-1 | Tags and sourceSpecific.topics consistency for get_trending response | T-32-03: `normalizeItem — Feature #32 trending classification::should have consistent tags and sourceSpecific.topics from metadata.topics (T-32-03)` | Mock | PASS |
| ST-FUNC-032-004 | FR-002b (regression) | news source tags path not affected | T-32-04: `normalizeItem — Feature #32 trending classification::should still use metadata.tags for news source (T-32-04)` | Mock | PASS |
| ST-FUNC-032-005 | FR-002b (regression) | model_vendor source tags path not affected | T-32-05: `normalizeItem — Feature #32 trending classification::should still use metadata.tags for model_vendor source (T-32-05)` | Mock | PASS |
| ST-FUNC-032-006 | FR-002b (error handling) | non-array topics returns [] and logs warn | T-32-06: `normalizeItem — Feature #32 trending classification::should return empty tags and warn topics field when metadata.topics is non-array (T-32-06)` | Mock | PASS |
| ST-FUNC-032-007 | FR-002b (regression guard) | unknown source throws error | T-32-12: `normalizeItem — Feature #32 trending classification::should throw for unknown source type (T-32-12)` | Mock | PASS |
| ST-BNDRY-032-001 | FR-002b AC-2 | null/absent topics → empty array without warning | T-32-07 + T-32-08: `normalizeItem — Feature #32 trending classification::should return empty tags with no warning when metadata.topics is null/absent` | Mock | PASS |
| ST-BNDRY-032-002 | FR-002b AC-1 | single topic + topics-over-tags precedence | T-32-10 + T-32-11: `normalizeItem — Feature #32 trending classification::should return single-element tags / should use metadata.topics over metadata.tags` | Mock | PASS |
| ST-BNDRY-032-003 | FR-002b AC-1 + AC-2 | Full pipeline: topics persisted to DB and readable | T-32-13: `normalizer-topics-integration.test.ts::[integration] feature#32 should persist github topics as contents.tags via ContentRepository` | Real | PASS |

---

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 1 |
| Passed | 1 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
