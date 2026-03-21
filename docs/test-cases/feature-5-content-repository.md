# 测试用例集: ContentRepository (CRUD + vector search)

**Feature ID**: 5
**关联需求**: FR-001, FR-006, FR-003, FR-004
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

ST-FUNC-005-001

### 关联需求

FR-006（URL-Level Deduplication — insert + findByUrl 往返验证）

### 测试目标

验证 ContentRepository 能正确插入数据并通过 URL 检索，所有字段完整返回

### 前置条件

- PostgreSQL 可用且 pgvector 扩展已安装
- `contents` 表已通过 Drizzle migration 创建
- 测试数据 URL 不存在于数据库中

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 调用 `repo.insert({title:'Test', url:'https://example.com/1', source:'test', content:'hello', date:now})` | 返回 ContentItem，包含生成的 UUID id、createdAt、updatedAt |
| 2 | 调用 `repo.findByUrl('https://example.com/1')` | 返回同一记录，title='Test'、url='https://example.com/1'、source='test' |
| 3 | 调用 `repo.findByUrl('https://nonexistent.example.com')` | 返回 `null` |

### 验证点

- insert 返回值包含有效 UUID 格式的 id
- findByUrl 返回的 ContentItem 所有字段与插入数据一致
- 不存在的 URL 返回 null 而非 undefined 或抛出异常

### 后置检查

- 清理测试数据：DELETE FROM contents WHERE url = 'https://example.com/1'

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: content-repository.test.ts::should insert a record and retrieve it by URL with all fields populated, content-repository.test.ts::should return null when URL does not exist
- **Test Type**: Real

---

### 用例编号

ST-FUNC-005-002

### 关联需求

FR-001（Unified Semantic Search — semanticSearch 向量搜索）

### 测试目标

验证 semanticSearch 使用 pgvector cosine 距离返回按相似度降序排列的结果

### 前置条件

- PostgreSQL + pgvector 扩展已安装
- `contents` 表中已存入 5 条带 embedding 的记录
- 每条记录的 embedding 与查询向量有不同的余弦距离

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 插入 5 条带已知 embedding 的记录到 contents 表 | 5 条记录成功插入 |
| 2 | 调用 `repo.semanticSearch(queryVector, 3, 0)` | 返回恰好 3 条结果 |
| 3 | 检查返回结果的排序 | 按 similarity 降序排列（第一条最高） |
| 4 | 检查每条结果的 similarity 字段 | similarity 值在 0 到 1 之间 |

### 验证点

- 返回结果数量等于 limit 参数（3）
- 结果按余弦相似度降序排列
- 每条结果包含 similarity 数值字段，值在 [0, 1] 范围内
- similarity = 1 - cosine_distance（非原始距离值）

### 后置检查

- 清理测试数据

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: content-repository.test.ts::should return items sorted by cosine similarity descending with limit respected
- **Test Type**: Real

---

### 用例编号

ST-FUNC-005-003

### 关联需求

FR-003, FR-004（News Query + Model Updates — findNews 过滤查询）

### 测试目标

验证 findNews 方法支持按 type 和 source 过滤，model_updates 类型仅返回模型厂商来源

### 前置条件

- contents 表中存在来自 'hackernews'、'openai'、'anthropic' 的记录
- 每条记录有不同的 date 值

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 调用 `repo.findNews(undefined, undefined, 10, 0)` | 返回所有记录，按 date 降序排列 |
| 2 | 调用 `repo.findNews('model_updates', 'openai', 10, 0)` | 仅返回 source='openai' 的记录 |
| 3 | 调用 `repo.findNews('model_updates', undefined, 10, 0)` | 仅返回 source 为 openai/anthropic/google/meta 的记录 |
| 4 | 调用 `repo.findNews(undefined, 'hackernews', 10, 0)` | 仅返回 source='hackernews' 的记录 |

### 验证点

- 无过滤时返回所有记录
- model_updates 类型过滤限制为 ['openai', 'anthropic', 'google', 'meta']
- source 过滤独立于 type 过滤工作
- 结果按 date 降序排列

### 后置检查

- 清理测试数据

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: content-repository.test.ts::should return all items sorted by date desc when type and source are undefined, content-repository.test.ts::should return only openai items when type=model_updates and source=openai, content-repository.test.ts::should return all model vendor items when type=model_updates and no source, content-repository.test.ts::should filter by source only when type is undefined but source is provided
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-005-001

### 关联需求

FR-001（Semantic Search — 边界条件）

### 测试目标

验证 semanticSearch 在边界条件下的行为：offset 超出范围、limit=1

### 前置条件

- contents 表中存在若干带 embedding 的记录

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 调用 `repo.semanticSearch(queryVector, 10, 99999)` | 返回空数组 `[]`（offset 超出范围） |
| 2 | 调用 `repo.semanticSearch(queryVector, 1, 0)` | 返回恰好 1 条结果（最佳匹配） |

### 验证点

- offset 超出总记录数时返回空数组而非抛出异常
- limit=1 精确返回 1 条最高相似度结果

### 后置检查

- 无

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: content-repository.test.ts::should return empty array when offset exceeds total items, content-repository.test.ts::should return exactly 1 item when limit is 1
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-005-002

### 关联需求

FR-006（URL Deduplication — 重复 URL 插入边界）

### 测试目标

验证插入重复 URL 时抛出唯一约束违反错误，以及 null 可选字段的处理

### 前置条件

- contents 表中已存在 url='https://example.com/dup-test' 的记录

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 调用 `repo.insert({...url:'https://example.com/dup-test'})` 插入第二条同 URL 记录 | 抛出 unique constraint violation 错误 |
| 2 | 调用 `repo.insert({...author: null, category: null, summary: null})` 插入可选字段为 null 的记录 | 成功插入，返回 ContentItem 中 author/category/summary 为 null |
| 3 | 调用 `repo.countByQuery(embedding)` 当无 embedding 记录时 | 返回 0（数字类型，非 null） |

### 验证点

- 重复 URL 触发 PostgreSQL 唯一约束错误
- null 可选字段不导致插入失败
- countByQuery 空结果返回数字 0 而非 null/undefined

### 后置检查

- 清理测试数据

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: content-repository.test.ts::should propagate error when inserting duplicate URL, content-repository.test.ts::should insert item with null author category and summary, content-repository.test.ts::should return 0 when no items have embeddings
- **Test Type**: Real

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-005-001 | FR-006 | VS-1: insert + findByUrl roundtrip | content-repository.test.ts::T1, T6 | Real | PASS |
| ST-FUNC-005-002 | FR-001 | VS-2: semanticSearch sorted by cosine similarity | content-repository.test.ts::T2, T16 | Real | PASS |
| ST-FUNC-005-003 | FR-003, FR-004 | VS-3: findNews filtering by type and source | content-repository.test.ts::T3, T4, T5, T15 | Real | PASS |
| ST-BNDRY-005-001 | FR-001 | VS-2: semanticSearch boundary conditions | content-repository.test.ts::T9, T10 | Real | PASS |
| ST-BNDRY-005-002 | FR-006 | VS-1: duplicate URL + null fields | content-repository.test.ts::T13, T14, T12 | Real | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 5 |
| Passed | 5 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
