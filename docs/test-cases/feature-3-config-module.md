# 测试用例集: Config module

**Feature ID**: 3
**关联需求**: Infrastructure (supports all FRs requiring configuration)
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

ST-FUNC-003-001

### 关联需求

Infrastructure (DATABASE_URL, DASHSCOPE_API_KEY loading)

### 测试目标

验证 config 模块正确从环境变量加载 DATABASE_URL 和 DASHSCOPE_API_KEY

### 前置条件

- Athena 项目已构建，依赖已安装
- config 模块可导入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 以 DATABASE_URL='postgresql://...' 和 DASHSCOPE_API_KEY='sk-test' 调用 loadConfig() | 返回 Config 对象 |
| 2 | 检查 config.databaseUrl | 值为 'postgresql://...' |
| 3 | 检查 config.dashscopeApiKey | 值为 'sk-test' |

### 验证点

- DATABASE_URL 正确映射到 config.databaseUrl
- DASHSCOPE_API_KEY 正确映射到 config.dashscopeApiKey

### 后置检查

- 调用 resetConfig() 清理单例状态

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/config/config.test.ts::should load DATABASE_URL and DASHSCOPE_API_KEY from env
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-003-002

### 关联需求

Infrastructure (default values)

### 测试目标

验证 config 模块在缺少可选环境变量时应用正确的默认值

### 前置条件

- config 模块可导入
- 仅设置 DATABASE_URL，不设置其他可选变量

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 仅以 DATABASE_URL 调用 loadConfig() | 返回 Config 对象 |
| 2 | 检查 config.cronSchedule | 默认为 '0 2 * * *' |
| 3 | 检查 config.port | 默认为 3000 |
| 4 | 检查 config.logLevel | 默认为 'info' |
| 5 | 检查 config.dedupThreshold | 默认为 0.85 |
| 6 | 检查 config.githubToken | 默认为 '' |

### 验证点

- cronSchedule 默认 '0 2 * * *'
- port 默认 3000
- logLevel 默认 'info'
- dedupThreshold 默认 0.85
- githubToken 和 dashscopeApiKey 默认空字符串

### 后置检查

- 调用 resetConfig() 清理单例状态

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/config/config.test.ts::should apply all defaults when optional vars are missing
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-003-001

### 关联需求

Infrastructure (error handling)

### 测试目标

验证缺少 DATABASE_URL 时抛出明确错误，以及 getConfig 在 loadConfig 前调用时抛出错误

### 前置条件

- config 模块可导入
- config 单例已重置

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 以空 env 对象调用 loadConfig({}) | 抛出 Error('DATABASE_URL is required') |
| 2 | 重置状态后调用 getConfig() | 抛出 Error('Config not loaded') |

### 验证点

- 缺少必需配置时抛出具体错误消息
- getConfig 在未初始化时抛出具体错误消息

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/config/config.test.ts::should throw Error when DATABASE_URL is missing, src/config/config.test.ts::should throw when getConfig called before loadConfig
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-003-002

### 关联需求

Infrastructure (NaN handling for numeric configs)

### 测试目标

验证 PORT 和 DEDUP_THRESHOLD 为非数字值时回退到默认值

### 前置条件

- config 模块可导入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 以 PORT='abc' 调用 loadConfig() | config.port 为 3000（默认值） |
| 2 | 以 DEDUP_THRESHOLD='abc' 调用 loadConfig() | config.dedupThreshold 为 0.85（默认值） |
| 3 | 以 DEDUP_THRESHOLD='0.90' 调用 loadConfig() | config.dedupThreshold 为 0.90（正确解析） |

### 验证点

- NaN PORT 回退到 3000
- NaN DEDUP_THRESHOLD 回退到 0.85
- 有效浮点数正确解析

### 后置检查

- 调用 resetConfig() 清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/config/config.test.ts::should default port to 3000 when PORT is NaN, src/config/config.test.ts::should default dedupThreshold to 0.85 when DEDUP_THRESHOLD is NaN
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-003-001 | Infrastructure | VS-1: DATABASE_URL + DASHSCOPE_API_KEY | config.test.ts | Mock | PASS |
| ST-FUNC-003-002 | Infrastructure | VS-2,VS-3: defaults | config.test.ts | Mock | PASS |
| ST-BNDRY-003-001 | Infrastructure | VS-1: error handling | config.test.ts | Mock | PASS |
| ST-BNDRY-003-002 | Infrastructure | VS-4: DEDUP_THRESHOLD parsing | config.test.ts | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 0 |
| Passed | 0 |
| Failed | 0 |
| Pending | 0 |

> Config module test cases are Mock type — verified via injected env parameter. Integration test exists in TDD suite.
