# 测试用例集: URL deduplication (FR-006)

**Feature ID**: 10
**关联需求**: FR-006（URL-Level Deduplication）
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

ST-FUNC-010-001

### 关联需求

FR-006（URL-Level Deduplication — duplicate URL skipped）

### 测试目标

验证当 URL 已存在于 contents 表中时，checkDuplicate 返回 isDuplicate: true 并记录 "duplicate URL skipped" 日志

### 前置条件

- UrlDeduplicationService 实例已创建
- ContentRepository 中已存在 URL 'https://example.com/article-1' 的记录

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 在 ContentRepository 中插入 URL 为 'https://example.com/article-1' 的记录 | 记录插入成功 |
| 2 | 调用 checkDuplicate('https://example.com/article-1') | 返回 { isDuplicate: true, existingUrl: 'https://example.com/article-1' } |
| 3 | 检查日志输出 | 日志中包含 "duplicate URL skipped" 和 { url: 'https://example.com/article-1' } |

### 验证点

- checkDuplicate 返回值的 isDuplicate === true
- checkDuplicate 返回值的 existingUrl === 'https://example.com/article-1'
- 日志记录了 "duplicate URL skipped" 消息

### 后置检查

- 无需清理（单元测试级别验证）

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/url-dedup-service.test.ts::should return isDuplicate true when URL already exists in database
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-010-002

### 关联需求

FR-006（URL-Level Deduplication — new URL stored）

### 测试目标

验证当 URL 不存在于 contents 表中时，processItem 成功存储该条目并返回 stored: true

### 前置条件

- UrlDeduplicationService 实例已创建
- ContentRepository 中不存在目标 URL 的记录

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造 NormalizedItem，URL 为 'https://example.com/article-2' | NormalizedItem 对象创建成功 |
| 2 | 确认 ContentRepository 中无 'https://example.com/article-2' 记录 | findByUrl 返回 null |
| 3 | 调用 processItem(item) | 返回 { stored: true, id: <uuid> } |
| 4 | 通过 findByUrl 验证记录已存储 | findByUrl('https://example.com/article-2') 返回非 null 记录 |

### 验证点

- processItem 返回值的 stored === true
- processItem 返回值的 id 为有效 UUID 字符串
- 记录已通过 ContentRepository.insert 存储

### 后置检查

- 无需清理（单元测试级别验证）

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/url-dedup-service.test.ts::should store item and return stored true with id when URL is new
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-010-003

### 关联需求

FR-006（URL-Level Deduplication — processItem with duplicate URL）

### 测试目标

验证当 URL 已存在时 processItem 返回 stored: false 且不进行重复插入

### 前置条件

- UrlDeduplicationService 实例已创建
- ContentRepository 中已存在目标 URL 的记录

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 在 ContentRepository 中预置 URL 为 'https://example.com/article-1' 的记录 | 记录存在 |
| 2 | 构造 NormalizedItem，URL 为 'https://example.com/article-1' | NormalizedItem 对象创建成功 |
| 3 | 调用 processItem(item) | 返回 { stored: false, reason: 'duplicate_url' } |
| 4 | 验证 insert 未被调用 | ContentRepository.insert 未被调用 |

### 验证点

- processItem 返回值的 stored === false
- processItem 返回值的 reason === 'duplicate_url'
- ContentRepository.insert 未被调用（无重复写入）

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/url-dedup-service.test.ts::should return stored false with reason duplicate_url when URL already exists
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-010-001

### 关联需求

FR-006（URL-Level Deduplication — empty URL boundary）

### 测试目标

验证空字符串 URL 不触发数据库查询，直接返回 isDuplicate: false

### 前置条件

- UrlDeduplicationService 实例已创建

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 checkDuplicate('') | 返回 { isDuplicate: false } |
| 2 | 验证 findByUrl 未被调用 | ContentRepository.findByUrl 未被调用 |

### 验证点

- checkDuplicate 返回值的 isDuplicate === false
- ContentRepository.findByUrl 未被调用（跳过空 URL 的数据库查询）

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/services/url-dedup-service.test.ts::should return isDuplicate false for empty string URL
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-010-002

### 关联需求

FR-006（URL-Level Deduplication — real DB integration round-trip）

### 测试目标

验证 URL 去重在真实 PostgreSQL 数据库环境下的完整流程：新 URL 存储 → 重复 URL 检测 → 跳过重复

### 前置条件

- PostgreSQL 数据库可用，DATABASE_URL 已配置
- contents 表已创建
- 测试 URL 'https://test.example.com/dedup-integration-10' 不存在于数据库中

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 清理数据库中测试 URL 的历史数据 | DELETE 执行成功 |
| 2 | 调用 checkDuplicate(testUrl) | 返回 { isDuplicate: false } |
| 3 | 调用 processItem(item) 存储新条目 | 返回 { stored: true, id: <uuid> } |
| 4 | 再次调用 checkDuplicate(testUrl) | 返回 { isDuplicate: true, existingUrl: testUrl } |
| 5 | 再次调用 processItem(item) | 返回 { stored: false, reason: 'duplicate_url' } |
| 6 | 清理测试数据 | DELETE 执行成功 |

### 验证点

- 首次 checkDuplicate 返回 isDuplicate: false（URL 不存在）
- processItem 成功存储并返回有效 id
- 第二次 checkDuplicate 返回 isDuplicate: true（URL 已存在）
- 第二次 processItem 返回 stored: false, reason: 'duplicate_url'
- 真实数据库读写一致性验证

### 后置检查

- 删除测试数据以恢复数据库初始状态
- 关闭数据库连接

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/services/url-dedup-service.test.ts::should detect duplicate URLs and store new URLs against real PostgreSQL
- **Test Type**: Real

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-010-001 | FR-006 | VS-1: Given URL exists, when processed, then skipped and logged | should return isDuplicate true when URL already exists in database | Mock | PASS |
| ST-FUNC-010-002 | FR-006 | VS-2: Given URL does not exist, when processed, then stored | should store item and return stored true with id when URL is new | Mock | PASS |
| ST-FUNC-010-003 | FR-006 | VS-1: Given URL exists, when processed, then NOT stored | should return stored false with reason duplicate_url when URL already exists | Mock | PASS |
| ST-BNDRY-010-001 | FR-006 | VS-1 (boundary: empty URL) | should return isDuplicate false for empty string URL | Mock | PASS |
| ST-BNDRY-010-002 | FR-006 | VS-1 + VS-2 (integration round-trip) | should detect duplicate URLs and store new URLs against real PostgreSQL | Real | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 1 |
| Passed | 1 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
