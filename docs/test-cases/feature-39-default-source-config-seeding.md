# 测试用例集: Default Source Config Seeding (FR-012)

**Feature ID**: 39
**关联需求**: FR-012（Default Source Configuration Seeding）
**日期**: 2026-04-12
**测试标准**: ISO/IEC/IEEE 29119-3
**模板版本**: 1.0

## 摘要

| 类别 | 用例数 |
|------|--------|
| functional | 6 |
| boundary | 3 |
| ui | 0 |
| security | 0 |
| accessibility | 0 |
| performance | 0 |
| **合计** | **9** |

---

### 用例编号

ST-FUNC-039-001

### 关联需求

FR-012 AC-1（Empty table seed — 11 records inserted）

### 测试目标

Verify that running `npm run db:seed` against an empty `source_configs` table inserts exactly 11 records with the correct adapter names.

### 前置条件

- PostgreSQL container is running and accessible
- `DATABASE_URL` environment variable is set correctly
- `source_configs` table exists (schema migrated)
- `source_configs` table is empty (all rows deleted before test)
- All required env vars (GITHUB_TOKEN, MINIMAX_API_KEY) are set in environment

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Connect to PostgreSQL and run `DELETE FROM source_configs` to ensure empty state | Table is empty: `SELECT COUNT(*) FROM source_configs` returns 0 |
| 2 | Run `npm run db:seed` | Command exits with code 0 (success) |
| 3 | Query `SELECT COUNT(*) FROM source_configs` | Result is 11 |
| 4 | Query `SELECT name FROM source_configs ORDER BY name` | Result contains exactly: ai-browser, aiera, almosthuman, ars, github, github-api, hackernews, openai, qbitai, techcrunch, theverge |

### 验证点

- Exactly 11 rows exist in `source_configs` after seed
- All 11 adapter names from the design spec (4.6.4) are present
- No extra or duplicate rows exist

### 后置检查

- Delete all rows from `source_configs` to clean up test data

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: N/A (black-box execution)
- **Test Type**: Real

---

### 用例编号

ST-FUNC-039-002

### 关联需求

FR-012 AC-2（Partial env vars — enabled status validation with warning log）

### 测试目标

Verify that when GITHUB_TOKEN is set and MINIMAX_API_KEY is not set, github-api has `enabled=true` and ai-browser has `enabled=false`, and a warning log is emitted for the disabled adapter.

### 前置条件

- PostgreSQL container is running and accessible
- `DATABASE_URL` environment variable is set correctly
- `source_configs` table exists
- `GITHUB_TOKEN` is set to a non-empty value in the environment
- `MINIMAX_API_KEY` is NOT set (unset) in the environment
- `source_configs` table is empty

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Delete all rows from `source_configs` | Table is empty |
| 2 | Temporarily unset MINIMAX_API_KEY from environment, keep GITHUB_TOKEN set | MINIMAX_API_KEY is undefined in process.env |
| 3 | Run seed with modified environment | Command exits with code 0 |
| 4 | Query `SELECT enabled FROM source_configs WHERE name='github-api'` | `enabled` is `true` |
| 5 | Query `SELECT enabled FROM source_configs WHERE name='ai-browser'` | `enabled` is `false` |
| 6 | Check stderr/stdout for warning log output | Log contains "adapter disabled, missing environment variables" and mentions "ai-browser" and "MINIMAX_API_KEY" |

### 验证点

- `github-api` adapter has `enabled=true` because GITHUB_TOKEN is present
- `ai-browser` adapter has `enabled=false` because MINIMAX_API_KEY is missing
- Warning log message is emitted for the disabled adapter
- Other 9 adapters (no required env vars) all have `enabled=true`

### 后置检查

- Restore original MINIMAX_API_KEY environment variable
- Delete all rows from `source_configs`

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: N/A (black-box execution)
- **Test Type**: Real

---

### 用例编号

ST-FUNC-039-003

### 关联需求

FR-012 AC-3（Idempotent upsert — re-running seed does not create duplicates）

### 测试目标

Verify that running `npm run db:seed` twice produces exactly 11 rows with no duplicates (idempotent UPSERT behavior).

### 前置条件

- PostgreSQL container is running and accessible
- `DATABASE_URL` environment variable is set correctly
- `source_configs` table exists
- `source_configs` table is empty
- All required env vars are set

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Delete all rows from `source_configs` | Table is empty |
| 2 | Run `npm run db:seed` (first run) | Command exits with code 0; 11 rows inserted |
| 3 | Query `SELECT COUNT(*) FROM source_configs` | Result is 11 |
| 4 | Run `npm run db:seed` (second run) | Command exits with code 0 |
| 5 | Query `SELECT COUNT(*) FROM source_configs` | Result is still 11 (no duplicates) |
| 6 | Query `SELECT name, enabled FROM source_configs ORDER BY name` | All 11 adapter rows present with correct values, same as after first run |

### 验证点

- Row count remains 11 after second seed run (no duplicates)
- No errors on second run
- Existing row values are preserved/updated (not duplicated)

### 后置检查

- Delete all rows from `source_configs`

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: N/A (black-box execution)
- **Test Type**: Real

---

### 用例编号

ST-FUNC-039-004

### 关联需求

FR-012 AC-4（All env vars present — all adapters enabled）

### 测试目标

Verify that when all required environment variables (GITHUB_TOKEN, MINIMAX_API_KEY) are present and non-empty, all 11 adapters have `enabled=true` after seeding.

### 前置条件

- PostgreSQL container is running and accessible
- `DATABASE_URL` environment variable is set correctly
- `source_configs` table exists
- `GITHUB_TOKEN` is set to a non-empty value
- `MINIMAX_API_KEY` is set to a non-empty value
- `source_configs` table is empty

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Delete all rows from `source_configs` | Table is empty |
| 2 | Ensure both GITHUB_TOKEN and MINIMAX_API_KEY are set in environment | Both variables are present and non-empty |
| 3 | Run `npm run db:seed` | Command exits with code 0 |
| 4 | Query `SELECT COUNT(*) FROM source_configs WHERE enabled=true` | Result is 11 |
| 5 | Query `SELECT COUNT(*) FROM source_configs WHERE enabled=false` | Result is 0 |

### 验证点

- All 11 adapters have `enabled=true`
- No adapters are disabled
- Summary log shows `{ total: 11, enabled: 11, disabled: 0 }`

### 后置检查

- Delete all rows from `source_configs`

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: N/A (black-box execution)
- **Test Type**: Real

---

### 用例编号

ST-FUNC-039-005

### 关联需求

FR-012 AC-5（Pipeline integration — at least one source fetch succeeds with enabled adapters）

### 测试目标

Verify that after seeding source_configs with at least one enabled adapter, triggering a pipeline run results in at least one source fetch succeeding (sourcesSuccess >= 1).

### 前置条件

- PostgreSQL container is running and accessible
- `DATABASE_URL` is set correctly
- `source_configs` table is seeded with adapters, at least one enabled
- Athena MCP Server is NOT running (to avoid port conflicts)
- Network connectivity is available for source fetching

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Ensure `source_configs` is seeded with at least one enabled adapter | At least one row with `enabled=true` exists |
| 2 | Trigger a pipeline run via the pipeline CLI or API | Pipeline begins execution |
| 3 | Wait for pipeline completion and check `pipeline_runs` table for latest run | Latest run has `status='completed'` |
| 4 | Query `SELECT sources_success FROM pipeline_runs ORDER BY started_at DESC LIMIT 1` | `sources_success >= 1` |

### 验证点

- Pipeline run completes (status is not 'failed')
- At least one source fetch succeeds (sourcesSuccess >= 1)
- This validates the end-to-end integration between seed data and pipeline execution

### 后置检查

- No cleanup required (seeded data is valid for subsequent operations)

### 元数据

- **优先级**: Medium
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: N/A (black-box execution)
- **Test Type**: Real

---

### 用例编号

ST-FUNC-039-006

### 关联需求

FR-012 AC-3（Idempotent upsert — existing rows updated on re-seed）

### 测试目标

Verify that when seed is re-run with changed environment state, existing rows are updated (e.g., an adapter previously enabled gets disabled when env var is removed).

### 前置条件

- PostgreSQL container is running and accessible
- `DATABASE_URL` is set correctly
- `source_configs` table exists
- First seed run with GITHUB_TOKEN set
- Second seed run with GITHUB_TOKEN unset

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Delete all rows from `source_configs` | Table is empty |
| 2 | Set GITHUB_TOKEN in environment, run `npm run db:seed` | 11 rows inserted; github-api has `enabled=true` |
| 3 | Unset GITHUB_TOKEN, run `npm run db:seed` again | Command exits with code 0 |
| 4 | Query `SELECT enabled FROM source_configs WHERE name='github-api'` | `enabled` is `false` (updated) |
| 5 | Query `SELECT COUNT(*) FROM source_configs` | Still 11 rows (no duplicates) |

### 验证点

- Existing row for github-api is updated from enabled=true to enabled=false
- Row count remains 11 (no new rows created)
- The UPSERT updates the existing row rather than inserting a duplicate

### 后置检查

- Restore GITHUB_TOKEN environment variable
- Delete all rows from `source_configs`

### 元数据

- **优先级**: Medium
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: N/A (black-box execution)
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-039-001

### 关联需求

FR-012 AC-2（Empty string env var treated as missing）

### 测试目标

Verify that setting a required environment variable to an empty string ("") results in the corresponding adapter being disabled, identical to the variable being unset.

### 前置条件

- PostgreSQL container is running and accessible
- `DATABASE_URL` is set correctly
- `source_configs` table exists and is empty
- `GITHUB_TOKEN` is set to `""` (empty string)

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Delete all rows from `source_configs` | Table is empty |
| 2 | Set `GITHUB_TOKEN=""` (empty string) in environment | GITHUB_TOKEN is present but empty |
| 3 | Run `npm run db:seed` | Command exits with code 0 |
| 4 | Query `SELECT enabled FROM source_configs WHERE name='github-api'` | `enabled` is `false` |

### 验证点

- Empty string env var is treated as missing
- github-api is disabled when GITHUB_TOKEN is empty string
- Behavior matches the case where GITHUB_TOKEN is completely unset

### 后置检查

- Restore GITHUB_TOKEN to original value
- Delete all rows from `source_configs`

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: N/A (black-box execution)
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-039-002

### 关联需求

FR-012 AC-3（Idempotent — pre-existing rows with different values are correctly upserted）

### 测试目标

Verify that if a row already exists in `source_configs` with different values (e.g., enabled=false, different config), re-running seed updates the row to match the seed defaults.

### 前置条件

- PostgreSQL container is running and accessible
- `DATABASE_URL` is set correctly
- `source_configs` table exists
- A row for "github" exists with `enabled=false` and `config='{"custom": true}'`
- All env vars are set

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Delete all rows from `source_configs` | Table is empty |
| 2 | Insert a row: `name='github', type='github', enabled=false, config='{"custom": true}'` | Row inserted |
| 3 | Run `npm run db:seed` with all env vars set | Command exits with code 0 |
| 4 | Query `SELECT enabled, config FROM source_configs WHERE name='github'` | `enabled=true`, `config='{}'` (updated to seed defaults) |
| 5 | Query `SELECT COUNT(*) FROM source_configs` | Result is 11 (pre-existing row was updated, not duplicated) |

### 验证点

- Pre-existing row is updated to match seed values
- No duplicate rows are created
- Total row count is exactly 11 after seed

### 后置检查

- Delete all rows from `source_configs`

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: N/A (black-box execution)
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-039-003

### 关联需求

FR-012 AC-4（Whitespace-only env var treated as valid/present）

### 测试目标

Verify that setting a required environment variable to a whitespace-only value (" ") results in the adapter being enabled, since whitespace is a non-empty string.

### 前置条件

- PostgreSQL container is running and accessible
- `DATABASE_URL` is set correctly
- `source_configs` table exists and is empty
- `MINIMAX_API_KEY` is set to `" "` (single space)

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | Delete all rows from `source_configs` | Table is empty |
| 2 | Set `MINIMAX_API_KEY=" "` (single space) in environment | MINIMAX_API_KEY is present and non-empty |
| 3 | Run `npm run db:seed` | Command exits with code 0 |
| 4 | Query `SELECT enabled FROM source_configs WHERE name='ai-browser'` | `enabled` is `true` (whitespace is non-empty, treated as present) |

### 验证点

- Whitespace-only env var is treated as present (non-empty string)
- ai-browser is enabled when MINIMAX_API_KEY is a single space
- This confirms the truthy check is `value !== undefined && value !== ''`, not a trim-based check

### 后置检查

- Restore MINIMAX_API_KEY to original value
- Delete all rows from `source_configs`

### 元数据

- **优先级**: Low
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: N/A (black-box execution)
- **Test Type**: Real

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-039-001 | FR-012 AC-1 | verification_step[0] | npm run db:seed + SQL count/query | Real | PASS |
| ST-FUNC-039-002 | FR-012 AC-2 | verification_step[1] | env var manipulation + seed + SQL query + log check | Real | PASS |
| ST-FUNC-039-003 | FR-012 AC-3 | verification_step[2] | double seed execution + SQL count | Real | PASS |
| ST-FUNC-039-004 | FR-012 AC-4 | verification_step[3] | all env vars set + seed + SQL query | Real | PASS |
| ST-FUNC-039-005 | FR-012 AC-5 | verification_step[4] | pipeline run + SQL query on pipeline_runs | Real | PASS |
| ST-FUNC-039-006 | FR-012 AC-3 | verification_step[2] | env var change + re-seed + SQL query | Real | PASS |
| ST-BNDRY-039-001 | FR-012 AC-2 | boundary: empty string env | env var = "" + seed + SQL query | Real | PASS |
| ST-BNDRY-039-002 | FR-012 AC-3 | boundary: pre-existing row | insert row + seed + SQL query | Real | PASS |
| ST-BNDRY-039-003 | FR-012 AC-4 | boundary: whitespace env | env var = " " + seed + SQL query | Real | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 9 |
| Passed | 9 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
