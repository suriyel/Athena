# 测试用例集: Project Skeleton + Build Config

**Feature ID**: 1
**关联需求**: P0 Foundation
**日期**: 2026-03-22
**测试标准**: ISO/IEC/IEEE 29119-3
**模板版本**: 1.0

## 摘要

| 类别 | 用例数 |
|------|--------|
| functional | 2 |
| boundary | 1 |
| **合计** | **3** |

---

### 用例编号

ST-FUNC-001-001

### 关联需求

P0 Foundation（TypeScript 编译与构建）

### 测试目标

验证 TypeScript 项目能够成功编译并产生 dist/ 输出，tsc --noEmit 类型检查通过

### 前置条件

- 项目已 clone 并执行 `npm install`
- Node.js >= 20 已安装

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 执行 `npm run build` | 命令退出码为 0，无错误输出 |
| 2 | 检查 `dist/index.js` 文件是否存在 | 文件存在且大小 > 0 |
| 3 | 执行 `npx tsc --noEmit` | 命令退出码为 0，输出为空（类型检查通过） |

### 验证点

- npm run build 退出码 = 0
- dist/index.js 文件存在
- tsc --noEmit 退出码 = 0 且无输出

### 后置检查

- 无（构建产物保留供后续使用）

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: skeleton.test.ts::should compile TypeScript with tsc --noEmit without errors, skeleton.test.ts::should produce dist/index.js after npm run build
- **Test Type**: Real

---

### 用例编号

ST-FUNC-001-002

### 关联需求

P0 Foundation（测试框架可用性）

### 测试目标

验证 vitest 测试框架能够正常执行并报告测试结果

### 前置条件

- 项目已 clone 并执行 `npm install`
- vitest 已安装（在 devDependencies 中）

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 执行 `npx vitest run` | 命令成功执行 |
| 2 | 检查退出码 | 退出码为 0 |
| 3 | 检查测试输出包含 "passed" | 输出包含通过的测试计数 |

### 验证点

- vitest 命令退出码 = 0
- 输出包含 "Tests N passed"
- 无测试失败

### 后置检查

- 无

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: skeleton.test.ts::all tests
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-001-001

### 关联需求

P0 Foundation（项目目录结构完整性）

### 测试目标

验证项目 src/ 下的 6 个必需子目录全部存在且为真实目录（非文件）

### 前置条件

- 项目已 clone

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 检查 `src/server/` 存在且为目录 | 是目录 |
| 2 | 检查 `src/services/` 存在且为目录 | 是目录 |
| 3 | 检查 `src/repositories/` 存在且为目录 | 是目录 |
| 4 | 检查 `src/adapters/` 存在且为目录 | 是目录 |
| 5 | 检查 `src/config/` 存在且为目录 | 是目录 |
| 6 | 检查 `src/types/` 存在且为目录 | 是目录 |

### 验证点

- 6 个子目录全部存在
- 每个条目为目录类型（非文件）
- 目录名称精确匹配：server, services, repositories, adapters, config, types

### 后置检查

- 无

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: skeleton.test.ts::should have all 6 required src subdirectories, skeleton.test.ts::should have src subdirectories as actual directories not files
- **Test Type**: Real

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-001-001 | VS-1 | Given the project is cloned, when running 'npm run build', then TypeScript compiles without errors and produces dist/ output | skeleton.test.ts::compile + build | Real | PASS |
| ST-FUNC-001-002 | VS-2 | Given the project is built, when running 'npx vitest run', then vitest executes and reports 0 tests without errors | skeleton.test.ts::all tests | Real | PASS |
| ST-BNDRY-001-001 | VS-3 | Given the project structure, when inspecting src/, then directories exist: server/, services/, repositories/, adapters/, config/, types/ | skeleton.test.ts::directories | Real | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 3 |
| Passed | 3 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
