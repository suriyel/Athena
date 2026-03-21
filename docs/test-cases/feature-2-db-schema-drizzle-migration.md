# 测试用例集: DB schema + Drizzle migration

**Feature ID**: 2
**关联需求**: FR-006 (URL-Level Deduplication), FR-002a (Trending Time-Series Data), FR-008 (Data Normalization), FR-005 (Scheduled Data Collection)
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

ST-FUNC-002-001

### 关联需求

FR-006（URL-Level Deduplication）/ FR-008（Data Normalization）

### 测试目标

验证 contents 表定义包含全部 16 个列，且列名、类型、约束符合设计规范

### 前置条件

- Athena 项目已构建，依赖已安装
- schema 模块可导入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 导入 schema 模块，获取 contents 表配置 | contents 表对象成功导入 |
| 2 | 检查表名 | 表名为 'contents' |
| 3 | 检查列数量 | 恰好 16 列 |
| 4 | 检查必需列名：id, title, url, source, content, date, category, tags, author, language, summary, source_specific, embedding, embedding_status, created_at, updated_at | 全部存在且 SQL 名称正确 |
| 5 | 检查 url 列唯一约束 | url 列有 UNIQUE 约束 |
| 6 | 检查 id 列类型和主键 | id 为 UUID 类型且为主键 |
| 7 | 检查 source_specific 列类型 | JSONB 类型 |
| 8 | 检查 embedding 列 SQL 类型 | vector(1536) |

### 验证点

- contents 表有恰好 16 列
- url 列有 UNIQUE 约束（支持 FR-006 URL 去重）
- id 为 UUID 主键
- embedding 列为 vector(1536) 类型
- 所有 snake_case 列使用显式 SQL 名称（keyAsName=false）

### 后置检查

- 无需清理（只读检查）

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/db/schema.test.ts::should have all 16 columns with correct SQL names, src/db/schema.test.ts::should have UNIQUE constraint on url column, src/db/schema.test.ts::should have id as UUID primary key
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-002-002

### 关联需求

FR-002a（Trending Time-Series Data）

### 测试目标

验证 star_history 表定义包含全部 4 个列，且复合唯一约束 (repo_url, recorded_at) 正确配置

### 前置条件

- Athena 项目已构建，依赖已安装
- schema 模块可导入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 导入 schema 模块，获取 starHistory 表配置 | starHistory 表对象成功导入 |
| 2 | 检查表名 | 表名为 'star_history' |
| 3 | 检查列数量 | 恰好 4 列：id, repo_url, stars_count, recorded_at |
| 4 | 检查复合唯一索引 | 存在覆盖 (repo_url, recorded_at) 的唯一索引 |
| 5 | 检查唯一索引名称 | 索引名为 'star_history_repo_date_idx' |

### 验证点

- star_history 表有恰好 4 列
- repo_url 和 stars_count 均为 NOT NULL
- 存在 UNIQUE(repo_url, recorded_at) 复合约束
- 所有列使用显式 SQL 名称

### 后置检查

- 无需清理（只读检查）

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/db/schema.test.ts::should have 4 columns with correct SQL names, src/db/schema.test.ts::should have composite unique constraint on (repo_url, recorded_at)
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-002-003

### 关联需求

FR-005（Scheduled Data Collection）/ FR-008（Data Normalization）

### 测试目标

验证 source_configs 和 pipeline_runs 表定义完整且约束正确

### 前置条件

- Athena 项目已构建，依赖已安装
- schema 模块可导入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 导入 schema 模块，获取 sourceConfigs 表配置 | sourceConfigs 表对象成功导入 |
| 2 | 检查 sourceConfigs 表名和列数 | 表名 'source_configs'，6 列 |
| 3 | 检查 sourceConfigs.name 唯一约束 | name 列有 UNIQUE 约束 |
| 4 | 检查 sourceConfigs.enabled 默认值 | 默认值为 true |
| 5 | 导入 pipelineRuns 表配置 | pipelineRuns 表对象成功导入 |
| 6 | 检查 pipelineRuns 表名和列数 | 表名 'pipeline_runs'，8 列 |
| 7 | 检查 pipelineRuns.status 默认值 | 默认值为 'running' |

### 验证点

- source_configs 表有 6 列且 name 为 UNIQUE
- source_configs.enabled 默认 true
- pipeline_runs 表有 8 列
- pipeline_runs.status 默认 'running'
- 整数统计列（sources_success, sources_failed, items_added, items_skipped）有默认值

### 后置检查

- 无需清理（只读检查）

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/db/schema.test.ts::should have 6 columns with correct SQL names, src/db/schema.test.ts::should have 8 columns with correct SQL names
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-002-001

### 关联需求

FR-006（URL-Level Deduplication）

### 测试目标

验证 getDb() 连接工厂的边界行为：无连接字符串时抛出错误、单例模式正确工作、closeDb 后可重新创建实例

### 前置条件

- Athena 项目已构建，依赖已安装
- connection 模块可导入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 重置单例状态，清除 DATABASE_URL 环境变量 | 单例为空 |
| 2 | 调用 getDb() 无参数 | 抛出 Error，消息为 'DATABASE_URL is not configured' |
| 3 | 调用 getDb('postgresql://...') 传入显式连接字符串 | 返回有效的 Drizzle 实例，不抛异常 |
| 4 | 连续两次调用 getDb() | 两次返回相同实例（引用相等） |
| 5 | 调用 closeDb() 后再调用 getDb() | 返回新实例（与之前不同） |
| 6 | 未调用 getDb() 时调用 closeDb() | 不抛异常，正常返回 |

### 验证点

- 无配置时 getDb() 抛出明确的配置错误
- 单例模式：多次调用返回同一实例
- closeDb() 正确清理：之后 getDb() 创建新实例
- closeDb() 空操作安全：未初始化时不报错
- 显式连接字符串优先于环境变量

### 后置检查

- 调用 closeDb() 清理连接池
- 恢复原始 DATABASE_URL 环境变量

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/db/connection.test.ts::should throw Error when no DATABASE_URL and no connectionString, src/db/connection.test.ts::should return the same instance on repeated calls (singleton), src/db/connection.test.ts::should create new instance after closeDb() resets singleton
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-002-002

### 关联需求

FR-006（URL-Level Deduplication）/ FR-008（Data Normalization）

### 测试目标

验证 contents 表的 varchar 长度约束、索引配置和默认值正确

### 前置条件

- Athena 项目已构建，依赖已安装
- schema 模块可导入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 检查 title 列 varchar 长度 | length = 1024 |
| 2 | 检查 url 列 varchar 长度 | length = 2048 |
| 3 | 检查 source 列 varchar 长度 | length = 255 |
| 4 | 检查 embedding_status 列 varchar 长度和默认值 | length = 20，default = 'pending' |
| 5 | 检查 contents 表索引数量 | 至少 2 个索引 |
| 6 | 检查 contents_source_idx 索引 | 存在且关联 source 列 |
| 7 | 检查 contents_date_idx 索引 | 存在且关联 date 列 |
| 8 | 检查 EMBEDDING_DIMENSION 常量 | 值为 1536 |

### 验证点

- 所有 varchar 列有正确的长度约束
- embedding_status 默认为 'pending'
- contents 表有 source 和 date 索引（支持查询性能）
- EMBEDDING_DIMENSION = 1536（匹配 DashScope embedding 维度）

### 后置检查

- 无需清理（只读检查）

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/db/schema.test.ts::should have correct varchar length constraints, src/db/schema.test.ts::should have indexes on source and date columns with correct names, src/db/schema.test.ts::should export EMBEDDING_DIMENSION as 1536
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-002-001 | FR-006, FR-008 | VS-2: contents table columns | schema.test.ts | Mock | PASS |
| ST-FUNC-002-002 | FR-002a | VS-3: star_history columns + unique | schema.test.ts | Mock | PASS |
| ST-FUNC-002-003 | FR-005, FR-008 | VS-1: 4 tables created | schema.test.ts | Mock | PASS |
| ST-BNDRY-002-001 | FR-006 | VS-1: connection factory | connection.test.ts | Mock | PASS |
| ST-BNDRY-002-002 | FR-006, FR-008 | VS-2: varchar lengths, indexes, defaults | schema.test.ts | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 0 |
| Passed | 0 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> This feature's test cases are all Mock type — schema declarations are verified via Drizzle ORM introspection without requiring a running database.
> The integration test (connection.test.ts real DB connectivity) is covered by the real test in TDD, not as a separate ST test case.
