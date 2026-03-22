# 测试用例集: Parameter validation

**Feature ID**: 16
**关联需求**: FR-001, FR-002, FR-003, FR-004 (parameter validation subset)
**日期**: 2026-03-22
**测试标准**: ISO/IEC/IEEE 29119-3
**模板版本**: 1.0

## 摘要

| 类别 | 用例数 |
|------|--------|
| functional | 2 |
| boundary | 3 |
| **合计** | **5** |

---

### 用例编号

ST-FUNC-016-001

### 关联需求

FR-001, FR-002, FR-003（pagination validation）

### 测试目标

验证 validatePagination 对负数 limit 抛出正确错误消息

### 前置条件

- ParameterValidator 类已导入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 validatePagination(-1, 0) | 抛出 Error |
| 2 | 检查错误消息 | 消息为 "invalid parameter: limit must be a positive integer" |

### 验证点

- 抛出 Error 实例
- 错误消息完全匹配 "invalid parameter: limit must be a positive integer"

### 后置检查

- 无

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/parameter-validator.test.ts::should throw for negative limit
- **Test Type**: Real

---

### 用例编号

ST-FUNC-016-002

### 关联需求

FR-003, FR-004（source/type validation）

### 测试目标

验证 validateSource 对未知 source 抛出包含 source 名称的错误消息

### 前置条件

- ParameterValidator 类已导入
- validSources = ['hackernews', 'openai']

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 validateSource('nonexistent', ['hackernews', 'openai']) | 抛出 Error |
| 2 | 检查错误消息 | 消息包含 "unknown source 'nonexistent'" |

### 验证点

- 抛出 Error 实例
- 错误消息包含 source 名称 'nonexistent'

### 后置检查

- 无

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/server/parameter-validator.test.ts::should throw for unknown source with source name in message
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-016-001

### 关联需求

FR-001, FR-002（offset validation boundary）

### 测试目标

验证 validatePagination 对负数 offset 抛出正确错误消息

### 前置条件

- ParameterValidator 类已导入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 validatePagination(10, -5) | 抛出 Error |
| 2 | 检查错误消息 | 消息为 "invalid parameter: offset must be a non-negative integer" |

### 验证点

- 错误消息完全匹配 "invalid parameter: offset must be a non-negative integer"

### 后置检查

- 无

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/server/parameter-validator.test.ts::should throw for negative offset
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-016-002

### 关联需求

FR-001（query validation boundary）

### 测试目标

验证 validateQuery 对空字符串抛出正确错误消息

### 前置条件

- ParameterValidator 类已导入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 validateQuery('') | 抛出 Error |
| 2 | 检查错误消息 | 消息为 "invalid parameter: query must be a non-empty string" |

### 验证点

- 错误消息完全匹配 "invalid parameter: query must be a non-empty string"

### 后置检查

- 无

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/server/parameter-validator.test.ts::should throw for empty string
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-016-003

### 关联需求

FR-004（type validation boundary）

### 测试目标

验证 validateType 对未知 type 抛出包含 type 名称的错误消息

### 前置条件

- ParameterValidator 类已导入
- validTypes = ['all', 'model_updates']

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 调用 validateType('invalid_type', ['all', 'model_updates']) | 抛出 Error |
| 2 | 检查错误消息 | 消息包含 "unknown type 'invalid_type'" |

### 验证点

- 错误消息包含 type 名称 'invalid_type'

### 后置检查

- 无

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/server/parameter-validator.test.ts::should throw for unknown type with type name in message
- **Test Type**: Real

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-016-001 | FR-001 | VS-1: limit=-1 → throws "limit must be a positive integer" | should throw for negative limit | Real | PASS |
| ST-BNDRY-016-001 | FR-001 | VS-2: offset=-5 → throws "offset must be a non-negative integer" | should throw for negative offset | Real | PASS |
| ST-BNDRY-016-002 | FR-001 | VS-3: query='' → throws "query must be a non-empty string" | should throw for empty string | Real | PASS |
| ST-FUNC-016-002 | FR-003 | VS-4: source='nonexistent' → throws containing "unknown source" | should throw for unknown source | Real | PASS |
| ST-BNDRY-016-003 | FR-004 | VS-4 (type variant): type='invalid_type' → throws containing "unknown type" | should throw for unknown type | Real | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 5 |
| Passed | 5 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
