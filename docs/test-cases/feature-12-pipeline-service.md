# 测试用例集: PipelineService (FR-005)

**Feature ID**: 12
**关联需求**: FR-005, FR-006, FR-007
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

ST-FUNC-012-001

### 关联需求

FR-005（Scheduled Data Collection — multi-source pipeline with retry and summary）

### 测试目标

验证 PipelineService 成功处理多个适配器、失败适配器带重试、并返回正确的汇总统计

### 前置条件

- PostgreSQL 数据库已启动且可连接
- feature-list.json 中配置了 DATABASE_URL
- 至少有 2 个 SourceAdapter 已注册到 SourceAdapterRegistry
- source_configs 表中有对应的 enabled 记录

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 配置 2 个已启用的适配器：adapter-A 返回 3 个条目，adapter-B 模拟失败 | 适配器注册成功 |
| 2 | 调用 runDaily() | Pipeline 开始执行 |
| 3 | 检查 adapter-B 的重试行为 | adapter-B 被重试 3 次，延迟分别为 1s、4s、16s（指数退避，因子 4） |
| 4 | 检查返回的 PipelineRunSummary | sourcesSuccess=1, sourcesFailed=1, itemsAdded 对应 adapter-A 成功项数 |
| 5 | 查询 pipeline_runs 表 | 存在一条记录，status='completed'，sourcesSuccess=1, sourcesFailed=1 |

### 验证点

- adapter-A 的 3 个条目全部通过 pipeline 处理（URL 去重 → 嵌入生成 → 语义去重 → 存储）
- adapter-B 在 3 次重试后标记为失败，不影响 adapter-A 的处理
- summary 中 sourcesSuccess 和 sourcesFailed 的值与实际结果一致
- pipeline_runs 表中记录了正确的统计数据

### 后置检查

- 清理 pipeline_runs 表中测试生成的记录
- 清理 contents 表中测试插入的条目

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/pipeline-service.test.ts::should process all enabled adapters and return correct summary, should continue processing when one adapter fails after retries
- **Test Type**: Real

---

### 用例编号

ST-FUNC-012-002

### 关联需求

FR-005, FR-006（URL-Level Deduplication in pipeline context）

### 测试目标

验证 pipeline 处理过程中 URL 重复的条目被跳过，itemsSkipped 计数正确

### 前置条件

- PostgreSQL 数据库已启动
- contents 表中已存在 URL 为 'https://github.com/dup' 的记录

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 配置 1 个适配器返回 3 个条目，其中第 2 个 URL 与数据库中已有记录重复 | 适配器配置成功 |
| 2 | 调用 runDaily() | Pipeline 开始执行 |
| 3 | 检查 PipelineRunSummary | itemsAdded=2, itemsSkipped=1 |
| 4 | 检查日志输出 | 包含 'duplicate URL skipped' 消息，且关联正确的 URL |
| 5 | 检查 embeddingService.generateEmbedding 调用次数 | 仅调用 2 次（重复 URL 的条目跳过了嵌入生成） |

### 验证点

- URL 去重检查在嵌入生成之前执行（节省 API 调用）
- 重复 URL 的条目不会被存储到 contents 表
- itemsSkipped 准确反映被跳过的条目数
- 非重复条目正常完成 pipeline 全流程

### 后置检查

- 清理测试插入的 contents 和 pipeline_runs 记录

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/pipeline-service.test.ts::should skip items with duplicate URLs and count them as skipped, should NOT call embedding when URL is duplicate
- **Test Type**: Real

---

### 用例编号

ST-FUNC-012-003

### 关联需求

FR-005（Cron schedule registration）

### 测试目标

验证 CronScheduler 使用配置的 cron 表达式注册定时任务，并能正确触发回调

### 前置条件

- node-cron 模块可用
- 配置的 cron 表达式有效（如 '0 2 * * *'）

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 创建 CronScheduler 实例，使用 '0 2 * * *' 表达式 | 实例创建成功 |
| 2 | 调用 start() | cron 任务注册成功，日志输出 'Cron scheduled' 及 schedule 信息 |
| 3 | 模拟 cron 触发 | 回调函数被调用，日志输出 'Pipeline cron triggered' |
| 4 | 调用 stop() | cron 任务停止，不再触发 |

### 验证点

- CronScheduler 使用正确的 cron 表达式注册任务
- 触发时正确调用配置的回调函数
- stop() 后不再触发回调

### 后置检查

- 确保 cron 任务已停止

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/services/cron-scheduler.test.ts::should register a cron job with the given schedule expression, should invoke callback when cron job fires
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-012-001

### 关联需求

FR-005（Pipeline with zero adapters）

### 测试目标

验证当没有启用的适配器时，pipeline 正常完成并返回全零汇总

### 前置条件

- PostgreSQL 数据库已启动
- source_configs 表中没有 enabled=true 的记录（或 SourceAdapterRegistry 返回空数组）

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 配置 SourceAdapterRegistry 返回空适配器列表 | 配置成功 |
| 2 | 调用 runDaily() | Pipeline 正常完成（不崩溃） |
| 3 | 检查 PipelineRunSummary | sourcesSuccess=0, sourcesFailed=0, itemsAdded=0, itemsSkipped=0 |
| 4 | 查询 pipeline_runs 表 | 存在一条记录，status='completed'，所有计数器为 0 |

### 验证点

- 空适配器列表不会导致异常
- pipeline_runs 表中记录了完成状态
- 返回的 summary 所有字段为 0

### 后置检查

- 清理 pipeline_runs 表中测试生成的记录

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/services/pipeline-service.test.ts::should return all-zeros summary when no adapters are enabled
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-012-002

### 关联需求

FR-005（Invalid cron expression）

### 测试目标

验证 CronScheduler 对无效的 cron 表达式抛出明确的错误

### 前置条件

- node-cron 模块可用

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 创建 CronScheduler 实例，使用无效表达式 'invalid' | 实例创建成功 |
| 2 | 调用 start() | 抛出 Error，消息包含 'Invalid cron expression' |

### 验证点

- 无效 cron 表达式不会静默失败
- 错误消息明确指示问题原因

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/services/cron-scheduler.test.ts::should throw Error for invalid cron expression
- **Test Type**: Mock

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-012-001 | FR-005 | verification_steps[0]: adapter success/fail, retry, summary | pipeline-service.test.ts::should process all enabled adapters, should continue processing when one adapter fails | Real | PASS |
| ST-FUNC-012-002 | FR-005, FR-006 | verification_steps[1]: duplicate URL skipped | pipeline-service.test.ts::should skip items with duplicate URLs | Real | PASS |
| ST-FUNC-012-003 | FR-005 | verification_steps[2]: cron schedule | cron-scheduler.test.ts::should register a cron job | Mock | PASS |
| ST-BNDRY-012-001 | FR-005 | verification_steps[0]: edge case — zero adapters | pipeline-service.test.ts::should return all-zeros summary | Real | PASS |
| ST-BNDRY-012-002 | FR-005 | verification_steps[2]: edge case — invalid cron | cron-scheduler.test.ts::should throw Error for invalid cron | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 3 |
| Passed | 3 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
