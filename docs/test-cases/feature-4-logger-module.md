# 测试用例集: Logger module

**Feature ID**: 4
**关联需求**: NFR-004 (Structured JSON Logging)
**日期**: 2026-03-22
**测试标准**: ISO/IEC/IEEE 29119-3
**模板版本**: 1.0

## 摘要

| 类别 | 用例数 |
|------|--------|
| functional | 2 |
| boundary | 2 |
| **合计** | **4** |

---

### 用例编号

ST-FUNC-004-001

### 关联需求

NFR-004（Structured JSON Logging）

### 测试目标

验证 logger.info 输出有效 JSON，包含 level、msg、上下文字段和时间戳

### 前置条件

- logger 模块可导入
- createLogger 可用

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 以 level='info' 创建 logger | logger 实例创建成功 |
| 2 | 调用 logger.info({key:'value'}, 'test message') | 产生一行输出 |
| 3 | 解析输出为 JSON | 解析成功 |
| 4 | 检查 JSON 字段 | level=30, msg='test message', key='value', time 存在 |

### 验证点

- 输出为有效 JSON
- 包含 level 数字（30=info）
- 包含 msg 字符串
- 包含自定义上下文字段
- 包含时间戳

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/logger/logger.test.ts::should output valid JSON with level, msg, context fields, and timestamp at info level
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-004-002

### 关联需求

NFR-004（Structured JSON Logging）

### 测试目标

验证 debug 级别日志在 LOG_LEVEL=debug 时正确输出

### 前置条件

- logger 模块可导入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 以 level='debug' 创建 logger | logger 实例创建成功 |
| 2 | 调用 logger.debug('detail') | 产生一行输出 |
| 3 | 检查 JSON level 字段 | level=20 (debug) |

### 验证点

- debug 消息在 debug 级别时正确输出
- level 数字为 20

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/logger/logger.test.ts::should output debug messages when level is debug
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-004-001

### 关联需求

NFR-004（Structured JSON Logging）

### 测试目标

验证 info 消息在 LOG_LEVEL=warn 时被抑制（不输出）

### 前置条件

- logger 模块可导入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 以 level='warn' 创建 logger | logger 实例创建成功 |
| 2 | 调用 logger.info('test') | 无输出产生 |

### 验证点

- 低于当前级别的消息被完全抑制
- 无输出行

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/logger/logger.test.ts::should suppress info messages when level is warn
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-004-002

### 关联需求

NFR-004（Structured JSON Logging）

### 测试目标

验证默认日志级别为 info，以及 resolveLogLevel 正确从环境变量解析

### 前置条件

- logger 模块可导入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 不指定 level 创建 logger | logger 实例创建成功 |
| 2 | 调用 logger.info('test') | 输出一行 |
| 3 | 调用 logger.debug('test') | 无输出（debug < info） |
| 4 | 检查 resolveLogLevel() 无 LOG_LEVEL 时 | 返回 'info' |

### 验证点

- 默认级别为 info
- debug 消息在 info 级别被抑制
- resolveLogLevel 回退到 'info'

### 后置检查

- 恢复原始 LOG_LEVEL 环境变量

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/logger/logger.test.ts::should default to info level when no level specified, src/logger/logger.test.ts::should resolve log level from LOG_LEVEL env or default to info
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-004-001 | NFR-004 | VS-1: JSON output with level, msg, context, timestamp | logger.test.ts | Mock | PASS |
| ST-FUNC-004-002 | NFR-004 | VS-3: debug output at debug level | logger.test.ts | Mock | PASS |
| ST-BNDRY-004-001 | NFR-004 | VS-2: info suppressed at warn level | logger.test.ts | Mock | PASS |
| ST-BNDRY-004-002 | NFR-004 | VS-1,VS-2: default level, resolveLogLevel | logger.test.ts | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 0 |
| Passed | 0 |
| Failed | 0 |
| Pending | 0 |

> Logger module test cases use captured streams (Mock type). Integration test verifies singleton export exists.
