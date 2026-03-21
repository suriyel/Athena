# 测试用例集: TrendingRepository (star time-series)

**Feature ID**: 6
**关联需求**: FR-002, FR-002a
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

ST-FUNC-006-001

### 关联需求

FR-002a（Trending Time-Series Data — recordStarCount + getGrowth）

### 测试目标

验证 recordStarCount 能记录每日星标数，getGrowth 正确计算增长

### 前置条件

- PostgreSQL 可用
- `star_history` 表已创建
- 目标 repo URL 存在于 `contents` 表中

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 为 repo-a 插入 7 天星标历史 (100, 105, 110, 115, 120, 125, 150) | 7 条记录成功插入 |
| 2 | 调用 `getGrowth('repo-a', 7)` | 返回 50 (150 - 100) |
| 3 | 同一天再次调用 `recordStarCount('repo-a', 160)` | 更新已有记录（UPSERT），不报错 |

### 验证点

- getGrowth 返回 latest - earliest (50)
- UPSERT 语义：同日重复记录更新而非插入

### 后置检查

- 清理测试数据

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: trending-repository.test.ts::should return 50 when 7-day history goes from 100 to 150, trending-repository.test.ts::should upsert when recording for the same repo on the same day
- **Test Type**: Real

---

### 用例编号

ST-FUNC-006-002

### 关联需求

FR-002a（Trending Time-Series Data — 部分数据场景）

### 测试目标

验证 getGrowth 在数据不足 N 天时使用可用数据计算增长

### 前置条件

- repo-b 仅有 3 天数据 (100, 120, 130)

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 为 repo-b 插入 3 天数据 | 3 条记录插入 |
| 2 | 调用 `getGrowth('repo-b', 7)` | 返回 30 (130 - 100)，使用可用数据 |

### 验证点

- 不要求完整 N 天数据
- 增长 = 最新值 - 最早值 = 30

### 后置检查

- 清理测试数据

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: trending-repository.test.ts::should return 30 when only 3 days of history available
- **Test Type**: Real

---

### 用例编号

ST-FUNC-006-003

### 关联需求

FR-002（GitHub Trending Projects Query — findTrending 排序）

### 测试目标

验证 findTrending 返回按周增长降序排列的前 N 个仓库

### 前置条件

- 5 个仓库有不同的周增长: repo-c=80, repo-e=60, repo-a=50, repo-b=30, repo-d=10

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 调用 `findTrending(3, 0)` | 返回 3 个结果 |
| 2 | 检查排序 | [repo-c(80), repo-e(60), repo-a(50)] 降序 |
| 3 | 调用 `findTrending(3, 3)` | 返回 [repo-b(30), repo-d(10)]，offset 跳过前 3 |

### 验证点

- limit=3 返回恰好 3 个结果
- 按 weeklyGrowth 降序排列
- offset 正确跳过前 N 个结果

### 后置检查

- 清理测试数据

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: trending-repository.test.ts::should return top 3 repos by weekly growth in descending order, trending-repository.test.ts::should skip first 3 when offset=3
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-006-001

### 关联需求

FR-002a（getGrowth 边界条件）

### 测试目标

验证 getGrowth 在无数据和单条数据时的边界行为

### 前置条件

- 测试数据库可用

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 调用 `getGrowth` 对不存在的仓库 | 返回 `null` |
| 2 | 仅插入 1 条今日记录，调用 `getGrowth` | 返回 `0` |
| 3 | 调用 `getGrowth` with days=1 | 仅查看今日数据 |

### 验证点

- 无数据返回 null（非 0、非 undefined）
- 单条记录返回 0（非 null）
- null 和 0 是不同的语义

### 后置检查

- 无

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: trending-repository.test.ts::should return null when no star_history records exist, trending-repository.test.ts::should return 0 when only 1 record exists
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-006-002

### 关联需求

FR-002（findTrending 边界条件）

### 测试目标

验证 findTrending 在空数据库和负增长场景的行为

### 前置条件

- 测试数据库可用

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 调用 `findTrending(3, 0)` 空数据库 | 返回空数组 `[]` |
| 2 | 插入有负增长的仓库（星标减少） | 负增长值有效 |
| 3 | 调用 `findTrending(10, 100)` offset 超出范围 | 返回空数组 `[]` |

### 验证点

- 空数据不抛异常
- 负增长是有效值，排在正增长之后
- offset 超出范围返回空数组

### 后置检查

- 清理测试数据

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: trending-repository.test.ts::should return empty array when no star_history data exists, trending-repository.test.ts::should include repos with negative growth
- **Test Type**: Real

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-006-001 | FR-002a | VS-1: getGrowth 7 days returns 50 | trending-repository.test.ts::T1,T2,T3 | Real | PASS |
| ST-FUNC-006-002 | FR-002a | VS-2: getGrowth partial data returns 30 | trending-repository.test.ts::T4 | Real | PASS |
| ST-FUNC-006-003 | FR-002 | VS-3: findTrending top 3 by growth | trending-repository.test.ts::T5,T6 | Real | PASS |
| ST-BNDRY-006-001 | FR-002a | VS-1: getGrowth boundary null/0 | trending-repository.test.ts::T8,T9 | Real | PASS |
| ST-BNDRY-006-002 | FR-002 | VS-3: findTrending boundary empty/negative | trending-repository.test.ts::T11,T17 | Real | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 5 |
| Passed | 5 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
