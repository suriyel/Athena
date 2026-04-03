# 测试用例集: Star time-series (FR-002a)

**Feature ID**: 31
**关联需求**: FR-002a
**日期**: 2026-04-03
**测试标准**: ISO/IEC/IEEE 29119-3
**模板版本**: 1.0

---

## 摘要

| 类别 | 用例数 |
|------|--------|
| functional | 5 |
| boundary | 3 |
| ui | 0 |
| security | 0 |
| accessibility | 0 |
| performance | 0 |
| **合计** | **8** |

> Note: ui=false — no UI or security categories required. FR-002a has no traceable NFR-xxx performance requirements. Internal pipeline service with no user-facing input so security category is not applicable (confirmed in TDD comment).

---

### 用例编号

ST-FUNC-031-001

### 关联需求

FR-002a（Trending Time-Series Data — AC-1, VS-1）

### 测试目标

验证当 GitHubApiAdapter 返回含 stars=1500 的 repo 时，pipeline 处理后 TrendingRepository.recordStarCount(repoUrl, 1500) 恰好被调用一次，且 star_history 表中生成当天日期的记录。

### 前置条件

- PostgreSQL 容器已启动，athena 数据库可连接（`pg_isready -U athena -h localhost -p 5432` 返回 accepting connections）
- star_history 表中不存在 `(https://github.com/owner/repo-st-001, today)` 的记录
- `TrendingRepository.recordStarCount()` 实现已部署（Feature #6 passing）
- `PipelineService` 构造时注入了有效的 `TrendingRepository` 实例

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 启动 PostgreSQL：`docker start postgres`；验证 `pg_isready -U athena -h localhost -p 5432` | 输出 `localhost:5432 - accepting connections` |
| 2 | 运行 Feature #31 TDD 测试套件：`npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts --reporter=verbose` | 测试输出显示 T01 测试通过：`T01: should call recordStarCount once for a GitHub item with stars=1500` ✓ |
| 3 | 运行真实数据库集成测试 T13：验证 star_history 行插入：`npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts -t "T13"` | T13 通过：`T13: should persist star_history row to real PostgreSQL when pipeline processes a GitHub item` ✓ |
| 4 | 直接查询 star_history 表确认记录存在：`PGPASSWORD=athena psql -U athena -h localhost -d athena -c "SELECT repo_url, stars_count, recorded_at FROM star_history ORDER BY recorded_at DESC LIMIT 5;"` | 输出包含至少一行，stars_count 字段不为空，recorded_at 为今日日期 |
| 5 | 验证总测试文件通过：`npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts` | 14 tests passed (14)，无 FAIL |

### 验证点

- `recordStarCount(repoUrl, 1500)` 被精确调用一次（T01 mock 断言）
- `star_history` 表存在 `(repoUrl, 1500, today)` 行（T13 real DB 验证）
- 总测试套件通过，测试文件无 FAIL

### 后置检查

- 集成测试自动清理插入的测试数据（`DELETE` after each test in T13/T14）
- 无需手动清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: `src/services/__tests__/pipeline-service-star-recording.test.ts::T01`, `T13`
- **Test Type**: Real

---

### 用例编号

ST-FUNC-031-002

### 关联需求

FR-002a（Trending Time-Series Data — VS-2）

### 测试目标

验证同一 repo 在同一天第二次调用 recordStarCount 时执行 UPSERT 操作，而非创建重复行（保持 star_history 中每 (repo_url, date) 唯一一行）。

### 前置条件

- PostgreSQL 容器已启动，athena 数据库可连接
- star_history 表中目标 repo 已存在当天记录（stars=1000）
- `TrendingRepository.recordStarCount()` 实现了 UPSERT（Feature #6 passing）
- `PipelineService` 已注入 `TrendingRepository`

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 运行真实数据库集成测试 T14：`npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts -t "T14"` | T14 通过：`T14: should UPSERT star_history row when recordStarCount called twice for same repo on same day` ✓ |
| 2 | 验证 UPSERT 语义：查询 star_history 对应行数：测试内部验证 `SELECT count(*) WHERE repo_url = testUrl AND recorded_at = today` | 结果 = 1（非 2），第二次调用更新了 stars_count 而非插入新行 |
| 3 | 验证更新值：测试断言最终 `stars_count` 为第二次传入值（1200，而非第一次的 1000） | `stars_count = 1200` |

### 验证点

- 同一 (repo_url, date) 组合只存在一行（UPSERT 而非 INSERT）
- 最终 `stars_count` 为最后一次调用的值（1200）
- T14 通过，无 unique constraint 异常

### 后置检查

- T14 集成测试自动清理插入行

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: `src/services/__tests__/pipeline-service-star-recording.test.ts::T14`
- **Test Type**: Real

---

### 用例编号

ST-FUNC-031-003

### 关联需求

FR-002a（AC-1 — star recording independence from dedup）

### 测试目标

验证即使 URL 已是重复项（dedup 返回 true），recordStarCount 仍被调用（星数记录与去重无关）。

### 前置条件

- PipelineService 已注入 TrendingRepository mock
- UrlDeduplicationService mock 配置为对目标 URL 返回 `{ isDuplicate: true }`
- GitHub adapter 返回 `stars=1500` 的 item

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 运行 T02 测试：`npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts -t "T02"` | T02 通过：`T02: should call recordStarCount even when item is a URL duplicate` ✓ |
| 2 | 验证 mock 调用记录：recordStarCount 的 `mock.calls.length === 1` | recordStarCount 被调用恰好一次，参数为 `(repoUrl, 1500)` |
| 3 | 验证 processItem 仍调用（URL dup 走 skip 路径，不 abort 整个 item 处理） | processItem 调用了，item 被标记为 skipped |

### 验证点

- recordStarCount 在 URL 重复时仍被调用（star 记录在 dedup 检查之前）
- processItem 仍被调用（流程完整）

### 后置检查

- 无真实 DB 写入（使用 mock）

### 元数据

- **优先级**: Medium
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: `src/services/__tests__/pipeline-service-star-recording.test.ts::T02`
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-031-004

### 关联需求

FR-002a（Error handling — recordStarCount failure isolation）

### 测试目标

验证当 recordStarCount 抛出 DB 错误时，pipeline 仍继续处理该 item，processItem 被调用，SourceResult 无 error 字段，且 logger.warn 记录了错误详情。

### 前置条件

- TrendingRepository mock 配置为 `recordStarCount` 抛出 `new Error('DB error')`
- GitHub adapter 返回含 stars 的 item
- logger mock 可捕获 warn 调用

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 运行 T05 测试：`npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts -t "T05"` | T05 通过：`T05: should continue processing item when recordStarCount throws a DB error` ✓ |
| 2 | 验证 processItem 仍被调用（内容存储不受影响） | contentRepo.insert 被调用一次 |
| 3 | 验证 SourceResult 不含 error：`summary.error === null` 或 `undefined` | SourceResult 正常，无错误字段 |
| 4 | 验证 logger.warn 被调用，参数包含 url 和 error 信息 | warn 调用包含 `recordStarCount failed` 消息 |

### 验证点

- DB 错误被吞并（fire-and-forget），不传播到 processItem
- logger.warn 记录错误上下文（url + error）
- SourceResult 返回正常（itemsAdded/Skipped 按实际结果计算）

### 后置检查

- 无真实 DB 写入

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: `src/services/__tests__/pipeline-service-star-recording.test.ts::T05`
- **Test Type**: Mock

---

### 用例编号

ST-FUNC-031-005

### 关联需求

FR-002a（AC-1 — non-GitHub adapter guard）

### 测试目标

验证 news 和 model_vendor 类型的 adapter item 不触发 recordStarCount（只有 adapter.type === 'github' 时才记录 star）。

### 前置条件

- TrendingRepository mock 已注入到 PipelineService
- news adapter 返回含 publisher 字段（无 stars）的 item
- model_vendor adapter 返回对应类型 item

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 运行 T07 测试：`npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts -t "T07"` | T07 通过：`T07: should NOT call recordStarCount for news adapter items` ✓ |
| 2 | 运行 T08 测试：`npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts -t "T08"` | T08 通过：`T08: should NOT call recordStarCount for model_vendor adapter items` ✓ |
| 3 | 验证 mock 调用记录：recordStarCount.mock.calls.length === 0 for both cases | 非 GitHub adapter 不调用 recordStarCount |

### 验证点

- `adapter.type === 'news'`：recordStarCount 从未被调用
- `adapter.type === 'model_vendor'`：recordStarCount 从未被调用
- processItem 在两种情况下仍被正常调用（内容处理不受影响）

### 后置检查

- 无真实 DB 写入

### 元数据

- **优先级**: Medium
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: `src/services/__tests__/pipeline-service-star-recording.test.ts::T07`, `T08`
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-031-001

### 关联需求

FR-002a（Boundary — stars=0 valid value）

### 测试目标

验证当 GitHub repo 的 stars=0（新 repo）时，recordStarCount 仍被调用（0 是有效值，falsy guard 不应跳过）。

### 前置条件

- GitHub adapter 返回 metadata.stars=0 的 item
- TrendingRepository mock 已注入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 运行 T04 和 T10 测试：`npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts -t "T04\|T10"` | T04 和 T10 均通过 |
| 2 | 验证 recordStarCount 以 stars=0 被调用：`recordStarCount.mock.calls[0]` = `[repoUrl, 0]` | 调用参数为 `(url, 0)`，非跳过 |
| 3 | 验证 processItem 正常调用（content 处理继续） | contentRepo.insert 被调用 |

### 验证点

- `stars=0` 不触发 falsy-skip（`if (stars != null)` 而非 `if (stars)`）
- recordStarCount 以 `(url, 0)` 调用
- 真实 DB 可接受 0 作为 stars_count（T13 路径涵盖 DB 写入）

### 后置检查

- 无持久化副作用（mock 测试）

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: `src/services/__tests__/pipeline-service-star-recording.test.ts::T04`, `T10`
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-031-002

### 关联需求

FR-002a（Boundary — null stars guard）

### 测试目标

验证当 GitHub adapter item 的 metadata.stars 缺失（normalizer 将 sourceSpecific.stars 设为 null）时，recordStarCount 不被调用。

### 前置条件

- GitHub adapter 返回 metadata.stars=null 的 item（模拟 adapter 未提供 stars 字段）
- TrendingRepository mock 已注入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 运行 T06 测试：`npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts -t "T06"` | T06 通过：`T06: should NOT call recordStarCount when stars metadata is null` ✓ |
| 2 | 验证 recordStarCount mock 未被调用：`recordStarCount.mock.calls.length === 0` | 0 次调用 |
| 3 | 验证 processItem 仍被调用（内容处理不受影响）：`contentRepo.insert` 被调用 | item 正常处理 |

### 验证点

- `stars=null` 时不调用 recordStarCount（null guard 生效）
- processItem 继续执行（no-op star recording 不中断 pipeline）

### 后置检查

- 无副作用

### 元数据

- **优先级**: High
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: `src/services/__tests__/pipeline-service-star-recording.test.ts::T06`
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-031-003

### 关联需求

FR-002a（Boundary — empty rawItems array）

### 测试目标

验证当 adapter.fetch() 返回空数组时，recordStarCount 从未被调用，SourceResult 为 `{itemsAdded:0, itemsSkipped:0, error:null}`。

### 前置条件

- GitHub adapter.fetch() mock 返回 `[]`
- TrendingRepository mock 已注入

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 运行 T09 测试：`npx vitest run src/services/__tests__/pipeline-service-star-recording.test.ts -t "T09"` | T09 通过：`T09: should never call recordStarCount when adapter returns empty items array` ✓ |
| 2 | 验证 recordStarCount 从未被调用：`recordStarCount.mock.calls.length === 0` | 0 次调用 |
| 3 | 验证 SourceResult：`{itemsAdded:0, itemsSkipped:0, error:null}` | 符合预期 |

### 验证点

- 空数组不触发任何 recordStarCount 调用（无越界访问）
- SourceResult 正确返回零计数，无 error

### 后置检查

- 无副作用

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: `src/services/__tests__/pipeline-service-star-recording.test.ts::T09`
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|-----------|------|
| ST-FUNC-031-001 | FR-002a AC-1, VS-1 | Given GitHubApiAdapter returns repo with stars=1500, when pipeline processes it, then TrendingRepository.recordStarCount(repoUrl, 1500) is called and a star_history record with today's date is created | T01, T13 | Real | PASS |
| ST-FUNC-031-002 | FR-002a VS-2 | Given a repo already has a star_history entry for today, when recordStarCount is called again, then it updates the existing entry (UPSERT) rather than creating a duplicate | T14 | Real | PASS |
| ST-FUNC-031-003 | FR-002a AC-1 | Given URL-duplicate item from GitHub adapter, when pipeline processes it, then recordStarCount is still called before dedup check | T02 | Mock | PASS |
| ST-FUNC-031-004 | FR-002a AC-1 | Given recordStarCount throws DB error, when pipeline processes GitHub item, then processItem is still called and SourceResult has no error | T05 | Mock | PASS |
| ST-FUNC-031-005 | FR-002a AC-1 | Given non-GitHub adapter items (news, model_vendor), when pipeline processes them, then recordStarCount is never called | T07, T08 | Mock | PASS |
| ST-BNDRY-031-001 | FR-002a AC-1 | Given GitHub repo with stars=0, when pipeline processes it, then recordStarCount(url, 0) is called (zero is valid) | T04, T10 | Mock | PASS |
| ST-BNDRY-031-002 | FR-002a AC-1 | Given GitHub item where metadata.stars is null, when pipeline processes it, then recordStarCount is NOT called | T06 | Mock | PASS |
| ST-BNDRY-031-003 | FR-002a AC-1 | Given GitHub adapter returns empty array, when pipeline processes, then recordStarCount is never called and SourceResult={0,0,null} | T09 | Mock | PASS |

---

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 2 |
| Passed | 2 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
