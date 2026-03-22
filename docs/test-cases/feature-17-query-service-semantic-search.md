# 测试用例集: QueryService + semantic search (FR-001, FR-010)

**Feature ID**: 17
**关联需求**: FR-001, FR-010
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

ST-FUNC-017-001

### 关联需求

FR-001（Unified Semantic Search）, FR-010（Semantic Search Engine）

### 测试目标

验证 searchContext 返回按余弦相似度降序排列的语义搜索结果，包含所有必需字段。

### 前置条件

- QueryService 已实例化，注入 ContentRepository 和 EmbeddingService
- 数据库中存储了 10 条带有 embedding 的内容记录
- EmbeddingService 可用并能生成查询 embedding

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 searchContext("AI tools", 5, 0) | 方法返回 SearchResult 对象 |
| 2 | 检查 results 数组长度 | results.length === 5 |
| 3 | 检查 total 字段 | total === 10（所有含 embedding 的记录总数） |
| 4 | 检查结果排序：对比 results[i-1].similarity >= results[i].similarity | 所有相邻元素满足降序排列 |
| 5 | 检查每个 result 的字段 | 每个结果包含 title, url, source, summary, date, category, tags, similarity |

### 验证点

- results 数量不超过 limit 参数值
- results 按 similarity 降序排列
- 每个 result 包含全部 8 个字段：title, url, source, summary, date, category, tags, similarity
- results 不包含内部字段：id, content, embedding, embeddingStatus, createdAt, updatedAt

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/query-service.test.ts::should return results sorted by cosine similarity with correct fields
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-017-002

### 关联需求

FR-001（Unified Semantic Search）

### 测试目标

验证当没有匹配内容时，searchContext 返回空结果集。

### 前置条件

- QueryService 已实例化
- EmbeddingService 可用
- 数据库中无匹配内容（或查询不匹配任何内容）

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 searchContext("xyznonexistent12345", 10, 0) | 方法返回 SearchResult 对象 |
| 2 | 检查 results 数组 | results 为空数组 [] |
| 3 | 检查 total 字段 | total === 0 |

### 验证点

- results 是空数组（length === 0）
- total 为 0
- 不抛出异常

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/query-service.test.ts::should return empty results when no content matches
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-017-003

### 关联需求

FR-010（Semantic Search Engine）

### 测试目标

验证当 EmbeddingService 不可用时，searchContext 抛出 EmbeddingUnavailableError。

### 前置条件

- QueryService 已实例化
- EmbeddingService 不可用（generateEmbedding 抛出 EmbeddingUnavailableError）

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 配置 EmbeddingService.generateEmbedding 抛出 EmbeddingUnavailableError("embedding service unavailable") | Mock 配置成功 |
| 2 | 调用 searchContext("AI tools", 10, 0) | 方法抛出异常 |
| 3 | 检查异常类型 | 异常为 EmbeddingUnavailableError |
| 4 | 检查异常消息 | 消息包含 "embedding service unavailable" |
| 5 | 检查 ContentRepository 调用情况 | semanticSearch 和 countByQuery 均未被调用 |

### 验证点

- 抛出 EmbeddingUnavailableError（非通用 Error）
- 错误消息包含 "embedding service unavailable"
- ContentRepository 的方法不被调用（embedding 失败后不继续查询）

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/query-service.test.ts::should throw EmbeddingUnavailableError when embedding service fails
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-017-001

### 关联需求

FR-001（Unified Semantic Search）

### 测试目标

验证 offset 超出总记录数时返回空结果但正确的 total。

### 前置条件

- QueryService 已实例化
- 数据库中有 5 条带 embedding 的记录

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 searchContext("AI", 10, 100)，其中 offset=100 远超总记录数 5 | 方法返回 SearchResult 对象 |
| 2 | 检查 results 数组 | results 为空数组 [] |
| 3 | 检查 total 字段 | total === 5（反映实际记录总数） |

### 验证点

- offset 超出范围不抛异常
- results 为空数组
- total 仍返回正确的记录总数

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/services/query-service.test.ts::should return empty results when offset exceeds total
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-017-002

### 关联需求

FR-001（Unified Semantic Search）

### 测试目标

验证 limit=1 时正确返回单条结果。

### 前置条件

- QueryService 已实例化
- 数据库中有多条带 embedding 的记录

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 searchContext("x", 1, 0) | 方法返回 SearchResult 对象 |
| 2 | 检查 results 数组长度 | results.length === 1 |
| 3 | 检查返回的单条结果包含所有必需字段 | result 包含 title, url, source, summary, date, category, tags, similarity |

### 验证点

- results 精确包含 1 条记录
- 返回的记录包含全部 8 个必需字段
- total 反映实际记录总数（不受 limit 影响）

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/services/query-service.test.ts::should return exactly 1 result when limit is 1
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-017-001 | FR-001, FR-010 | Given 10 stored contents with embeddings, when searchContext('AI tools', 5, 0) is called, then it returns exactly 5 results sorted by cosine similarity descending | query-service.test.ts::should return results sorted by cosine similarity with correct fields | Mock | PASS |
| ST-FUNC-017-002 | FR-001 | Given no matching content, when searchContext('xyznonexistent12345', 10, 0) is called, then it returns {results: [], total: 0} | query-service.test.ts::should return empty results when no content matches | Mock | PASS |
| ST-FUNC-017-003 | FR-010 | Given the embedding service is unavailable, when searchContext is called, then it throws with message 'embedding service unavailable' | query-service.test.ts::should throw EmbeddingUnavailableError when embedding service fails | Mock | PASS |
| ST-BNDRY-017-001 | FR-001 | Given 10 stored contents, searchContext with offset beyond total | query-service.test.ts::should return empty results when offset exceeds total | Mock | PASS |
| ST-BNDRY-017-002 | FR-001 | Given stored contents, searchContext with limit=1 | query-service.test.ts::should return exactly 1 result when limit is 1 | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 0 |
| Passed | 0 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> This feature is a pure business logic service with no direct external I/O — all test cases execute via unit test mocks of system boundary dependencies (EmbeddingService HTTP API, ContentRepository DB layer). The integration test in the test suite verifies wiring correctness.
