# 测试用例集: Data normalization (FR-008)

**Feature ID**: 9
**关联需求**: FR-008（Data Normalization）
**日期**: 2026-03-22
**测试标准**: ISO/IEC/IEEE 29119-3
**模板版本**: 1.0

## 摘要

| 类别 | 用例数 |
|------|--------|
| functional | 4 |
| boundary | 2 |
| **合计** | **6** |

---

### 用例编号

ST-FUNC-009-001

### 关联需求

FR-008（Data Normalization — GitHub source）

### 测试目标

验证 GitHub 类型的 RawItem 经过标准化后包含所有基础字段、元数据字段和 GitHub 特有的 source_specific 字段

### 前置条件

- normalizeItem 函数可用
- 输入为完整的 GitHub RawItem（含 stars, forks, topics）

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造含完整 metadata 的 GitHub RawItem | RawItem 对象创建成功 |
| 2 | 调用 normalizeItem(raw, 'github') | 返回 NormalizedItem |
| 3 | 检查 source 字段 | source === 'github' |
| 4 | 检查 sourceSpecific 字段 | 包含 {stars, forks, open_issues, topics} |
| 5 | 检查所有 base 和 metadata 字段 | title, url, content, date, category, tags, author, language, summary 均正确填充 |

### 验证点

- source === 'github'
- sourceSpecific.stars === 100, sourceSpecific.forks === 20
- sourceSpecific.open_issues === null（未提供时默认 null）
- sourceSpecific.topics === ['ai']
- 所有 base 字段与输入一致

### 后置检查

- 无需清理（纯函数）

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/normalizer.test.ts::should normalize a GitHub RawItem with all fields populated (VS-1)
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-009-002

### 关联需求

FR-008（Data Normalization — missing fields）

### 测试目标

验证当 RawItem 缺少 author 字段时，标准化结果中 author 设为 null 并记录警告日志

### 前置条件

- normalizeItem 函数可用
- 输入 RawItem 的 metadata 中不含 author 字段

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造不含 author 的 RawItem | RawItem 创建成功 |
| 2 | 调用 normalizeItem(raw, 'github') | 返回 NormalizedItem |
| 3 | 检查 author 字段 | author === null |
| 4 | 检查日志 | 包含 field='author' 的 warn 级别日志 |

### 验证点

- result.author === null
- 日志包含 "Missing optional field in raw item" 且 field='author'

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/normalizer.test.ts::should set author to null and log warning when author is missing
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-009-003

### 关联需求

FR-008（Data Normalization — model vendor source）

### 测试目标

验证 model_vendor 类型的 RawItem 标准化后 source_specific 包含 model_name 和 release_type

### 前置条件

- normalizeItem 函数可用
- 输入为含 model_name, release_type 的 model vendor RawItem

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造含 model_name='GPT-5', release_type='major' 的 RawItem | 创建成功 |
| 2 | 调用 normalizeItem(raw, 'model_vendor') | 返回 NormalizedItem |
| 3 | 检查 sourceSpecific | {model_name: 'GPT-5', release_type: 'major'} |

### 验证点

- source === 'model_vendor'
- sourceSpecific.model_name === 'GPT-5'
- sourceSpecific.release_type === 'major'

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/normalizer.test.ts::should normalize a model vendor RawItem with model_name and release_type (VS-3)
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-009-004

### 关联需求

FR-008（Data Normalization — unknown source）

### 测试目标

验证传入未知 source 类型时抛出 Error

### 前置条件

- normalizeItem 函数可用

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造任意 RawItem | 创建成功 |
| 2 | 调用 normalizeItem(raw, 'unknown_source') | 抛出 Error |
| 3 | 检查错误消息 | 'Unknown source type: unknown_source' |

### 验证点

- 抛出 Error
- 错误消息包含 'Unknown source type: unknown_source'

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/normalizer.test.ts::should throw Error for unknown source type
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-009-001

### 关联需求

FR-008（Data Normalization — boundary: stars=0）

### 测试目标

验证 stars=0 和 forks=0 作为有效值保留（不被视为缺失）

### 前置条件

- normalizeItem 函数可用
- 输入 metadata 含 stars: 0, forks: 0

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造含 stars=0, forks=0 的 GitHub RawItem | 创建成功 |
| 2 | 调用 normalizeItem(raw, 'github') | 返回 NormalizedItem |
| 3 | 检查 sourceSpecific.stars 和 sourceSpecific.forks | 均为 0（非 null） |

### 验证点

- sourceSpecific.stars === 0
- sourceSpecific.forks === 0

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/services/normalizer.test.ts::should preserve stars=0 and forks=0 as valid values, not null
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-009-002

### 关联需求

FR-008（Data Normalization — boundary: empty metadata）

### 测试目标

验证空 metadata 对象时所有字段获得正确默认值

### 前置条件

- normalizeItem 函数可用
- 输入 metadata 为空对象 {}

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 构造 metadata={} 的 RawItem | 创建成功 |
| 2 | 调用 normalizeItem(raw, 'github') | 返回 NormalizedItem |
| 3 | 检查所有元数据字段 | category='', tags=[], author=null, language='', summary='' |
| 4 | 检查 sourceSpecific | {stars:null, forks:null, open_issues:null, topics:[]} |

### 验证点

- category === ''
- tags 为空数组 []
- author === null
- sourceSpecific 所有字段为 null 或空数组

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/services/normalizer.test.ts::should default github sourceSpecific fields when metadata is empty
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-009-001 | FR-008 | verification_steps[0] | normalizer.test.ts::should normalize a GitHub RawItem (VS-1) | Real | PASS |
| ST-FUNC-009-002 | FR-008 | verification_steps[1] | normalizer.test.ts::should set author to null and log warning | Mock | PASS |
| ST-FUNC-009-003 | FR-008 | verification_steps[2] | normalizer.test.ts::should normalize a model vendor RawItem (VS-3) | Mock | PASS |
| ST-FUNC-009-004 | FR-008 | verification_steps[1] (negative) | normalizer.test.ts::should throw Error for unknown source type | Mock | PASS |
| ST-BNDRY-009-001 | FR-008 | verification_steps[0] (boundary) | normalizer.test.ts::should preserve stars=0 and forks=0 | Mock | PASS |
| ST-BNDRY-009-002 | FR-008 | verification_steps[0] (boundary) | normalizer.test.ts::should default github sourceSpecific fields | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 1 |
| Passed | 1 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
