# 测试用例集: Semantic deduplication (FR-007)

**Feature ID**: 11
**关联需求**: FR-007（Content-Level Semantic Deduplication）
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

ST-FUNC-011-001

### 关联需求

FR-007（Semantic Deduplication — above threshold, discard）

### 测试目标

验证当新内容与现有内容的余弦相似度超过阈值（0.85）时，系统检测为语义重复并记录日志

### 前置条件

- SemanticDeduplicationService 实例已创建，阈值设为 0.85
- ContentRepository 中存在含有 embedding 的内容记录

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 准备已存储内容 A 的 embedding | 内容 A 已入库 |
| 2 | 构造新内容 B 的 embedding，使其与 A 的余弦相似度为 0.92 | embedding 构造完成 |
| 3 | 调用 checkSemantic(embeddingB) | 返回 { isDuplicate: true, similarity: 0.92, matchUrl } |
| 4 | 检查日志输出 | 包含 "semantic duplicate detected" 及 { similarity, matchUrl, threshold } |

### 验证点

- checkSemantic 返回 isDuplicate === true
- similarity === 0.92
- matchUrl 指向已存储内容 A 的 URL
- 日志包含 "semantic duplicate detected"

### 后置检查

- 无需清理（单元测试级别验证）

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/semantic-dedup-service.test.ts::should return isDuplicate true when top match similarity exceeds threshold
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-011-002

### 关联需求

FR-007（Semantic Deduplication — below threshold, store）

### 测试目标

验证当新内容与现有内容的余弦相似度低于阈值时，系统判定为非重复

### 前置条件

- SemanticDeduplicationService 实例已创建，阈值设为 0.85
- ContentRepository 中存在含有 embedding 的内容记录

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 准备已存储内容 A 的 embedding | 内容 A 已入库 |
| 2 | 构造新内容 C 的 embedding，使其与 A 的余弦相似度为 0.70 | embedding 构造完成 |
| 3 | 调用 checkSemantic(embeddingC) | 返回 { isDuplicate: false } |

### 验证点

- checkSemantic 返回 isDuplicate === false
- 无 "semantic duplicate detected" 日志输出

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/semantic-dedup-service.test.ts::should return isDuplicate false when similarity is below threshold
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-011-003

### 关联需求

FR-007（Semantic Deduplication — custom threshold from config）

### 测试目标

验证当阈值通过配置设为 0.90 时，相似度 0.87 的内容被判定为非重复

### 前置条件

- SemanticDeduplicationService 实例已创建，阈值设为 0.90（通过 DEDUP_THRESHOLD 配置）

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 以 threshold=0.90 创建 SemanticDeduplicationService | 服务创建成功 |
| 2 | 准备相似度为 0.87 的匹配结果 | semanticSearch 返回 similarity=0.87 的结果 |
| 3 | 调用 checkSemantic(embedding) | 返回 { isDuplicate: false } |

### 验证点

- 0.87 < 0.90 → isDuplicate === false
- 系统使用自定义阈值而非默认值

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/semantic-dedup-service.test.ts::should respect custom threshold from config
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-011-001

### 关联需求

FR-007（Semantic Deduplication — exact threshold boundary）

### 测试目标

验证相似度恰好等于阈值时，使用严格大于（>）判定，即不判定为重复

### 前置条件

- SemanticDeduplicationService 实例已创建，阈值设为 0.85

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 准备相似度恰好为 0.85 的匹配结果 | semanticSearch 返回 similarity=0.85 |
| 2 | 调用 checkSemantic(embedding) | 返回 { isDuplicate: false } |

### 验证点

- similarity === threshold (0.85) → isDuplicate === false（严格 > 而非 >=）
- 无 "semantic duplicate detected" 日志

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/services/semantic-dedup-service.test.ts::should return isDuplicate false when similarity equals threshold exactly
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-011-002

### 关联需求

FR-007（Semantic Deduplication — real DB integration round-trip）

### 测试目标

验证语义去重在真实 PostgreSQL + pgvector 环境下的完整流程

### 前置条件

- PostgreSQL 数据库可用，DATABASE_URL 已配置
- pgvector 扩展已启用
- contents 表已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 清理测试 URL 的历史数据 | DELETE 执行成功 |
| 2 | 插入含 embedding（单位向量 [1,0,...,0]）的内容记录 | 记录插入成功 |
| 3 | 以相同 embedding 调用 checkSemantic | 返回 isDuplicate: true, similarity > 0.85 |
| 4 | 以正交 embedding（[0,...,0,1]）调用 checkSemantic | 返回 isDuplicate: false |
| 5 | 清理测试数据 | DELETE 执行成功 |

### 验证点

- 相同向量 → 高相似度 → isDuplicate: true
- 正交向量 → 低相似度 → isDuplicate: false
- pgvector 余弦距离计算正确

### 后置检查

- 删除测试数据
- 关闭数据库连接

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/services/semantic-dedup-service.test.ts::should check semantic similarity against real PostgreSQL with pgvector
- **Test Type**: Real

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-011-001 | FR-007 | VS-1: similarity 0.92 > 0.85 → discard + log | should return isDuplicate true when top match similarity exceeds threshold | Mock | PASS |
| ST-FUNC-011-002 | FR-007 | VS-2: similarity 0.70 < 0.85 → store | should return isDuplicate false when similarity is below threshold | Mock | PASS |
| ST-FUNC-011-003 | FR-007 | VS-3: threshold 0.90, similarity 0.87 → store | should respect custom threshold from config | Mock | PASS |
| ST-BNDRY-011-001 | FR-007 | VS-1 (boundary: exact threshold) | should return isDuplicate false when similarity equals threshold exactly | Mock | PASS |
| ST-BNDRY-011-002 | FR-007 | VS-1 + VS-2 (integration round-trip) | should check semantic similarity against real PostgreSQL with pgvector | Real | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 1 |
| Passed | 1 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
