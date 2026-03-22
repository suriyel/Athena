# 测试用例集: EmbeddingService (DashScope API)

**Feature ID**: 7
**关联需求**: FR-009, FR-010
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

ST-FUNC-007-001

### 关联需求

FR-009（Embedding Generation — 单文本向量生成）

### 测试目标

验证 generateEmbedding 调用 DashScope API 返回正确维度的向量

### 前置条件

- DASHSCOPE_API_KEY 已配置且有效
- DashScope API 可达

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 调用 `generateEmbedding('Hello world')` | 返回 number[] |
| 2 | 检查返回向量长度 | 向量维度 > 0 |
| 3 | 检查每个元素类型 | 每个元素是 number |

### 验证点

- API 调用使用 Bearer token 认证
- 请求体包含 model='text-embedding-v3' 和 input 数组
- 返回的向量元素均为数字

### 后置检查

- 无

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: embedding-service.test.ts::should return a 1536-dimension vector for valid input
- **Test Type**: Real

---

### 用例编号

ST-FUNC-007-002

### 关联需求

FR-009（Embedding Generation — 批量向量生成）

### 测试目标

验证 generateBatchEmbeddings 能在单次 API 调用中处理多个文本

### 前置条件

- DASHSCOPE_API_KEY 已配置
- DashScope API 可达

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 调用 `generateBatchEmbeddings(['a', 'b', 'c'])` | 返回 3 个向量 |
| 2 | 检查每个向量维度 | 每个向量长度一致 |
| 3 | 验证返回顺序 | 与输入顺序一致（按 index 排序） |

### 验证点

- 批量 API 调用 ≤25 文本时仅发 1 次请求
- 返回向量按 index 排序，与输入顺序一致
- 每个向量的维度相同

### 后置检查

- 无

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: embedding-service.test.ts::should return 3 vectors for 3 input texts
- **Test Type**: Real

---

### 用例编号

ST-FUNC-007-003

### 关联需求

FR-009（Embedding Generation — 429 重试机制）

### 测试目标

验证 API 返回 429 时进行重试，最多重试 2 次后抛出 EmbeddingUnavailableError

### 前置条件

- EmbeddingService 已构造

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | API 返回 429，然后 200 | 重试 1 次后成功返回向量 |
| 2 | API 连续返回 3 次 429 | 抛出 EmbeddingUnavailableError，消息包含 "rate limit" |
| 3 | 验证重试使用指数退避 | 延迟分别为 1s 和 2s |

### 验证点

- 429 触发重试，最多 2 次
- 重试使用指数退避（1s * 2^attempt）
- 超过重试次数抛出 EmbeddingUnavailableError
- 5xx 不触发重试，立即抛出

### 后置检查

- 无

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: embedding-service.test.ts::should retry once on 429, should throw after 3 failed attempts, should use exponential backoff
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-007-001

### 关联需求

FR-009（Embedding Generation — 文本截断边界）

### 测试目标

验证超长文本被截断至 32768 字符，短文本正常处理

### 前置条件

- EmbeddingService 已构造

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 调用 `generateEmbedding` 传入 50000 字符文本 | API 接收到截断至 32768 字符的文本 |
| 2 | 调用 `generateEmbedding` 传入单字符 'a' | 正常返回向量 |
| 3 | 批量文本中每个超长文本均被截断 | 每个输入截断至 32768 |

### 验证点

- 超过 MAX_CHARS 的文本被 substring 截断
- 1 字符文本不被拒绝
- 批量文本各自独立截断

### 后置检查

- 无

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: embedding-service.test.ts::should truncate text longer than 32768 characters, should accept 1-char text, should truncate each text in batch
- **Test Type**: Real

---

### 用例编号

ST-BNDRY-007-002

### 关联需求

FR-009（Embedding Generation — 错误处理边界）

### 测试目标

验证各种错误场景的处理：空 API key、网络错误、畸形响应

### 前置条件

- EmbeddingService 已构造

### 测试步骤

| Step | 操作 | 预期结果 |
|------|------|----------|
| 1 | 使用空 apiKey 调用 generateEmbedding | 抛出 EmbeddingUnavailableError('API key not configured') |
| 2 | 网络错误（ECONNREFUSED） | 抛出 EmbeddingUnavailableError('request failed: ...') |
| 3 | API 返回 200 但无 data 字段 | 抛出 EmbeddingUnavailableError('malformed...') |
| 4 | isAvailable() 在 API 不可用时 | 返回 false（不抛出异常） |

### 验证点

- 空 API key 立即失败，不发送请求
- 网络错误被包装为 EmbeddingUnavailableError
- 畸形响应被检测并报错
- isAvailable 永不抛出，只返回 boolean

### 后置检查

- 无

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: embedding-service.test.ts::should throw when apiKey is empty, should throw on network error, should throw on malformed response, should return false when unavailable
- **Test Type**: Real

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-007-001 | FR-009 | VS-1: generateEmbedding returns vector | embedding-service.test.ts::T1 | Real | PASS |
| ST-FUNC-007-002 | FR-009 | VS-3: generateBatchEmbeddings returns 3 vectors | embedding-service.test.ts::T2 | Real | PASS |
| ST-FUNC-007-003 | FR-009 | VS-2: retry on 429, throw EmbeddingUnavailableError | embedding-service.test.ts::T8,T9,T16 | Real | PASS |
| ST-BNDRY-007-001 | FR-009 | VS-1: text truncation boundary | embedding-service.test.ts::T4,T18 | Real | PASS |
| ST-BNDRY-007-002 | FR-009 | VS-2: error handling boundary | embedding-service.test.ts::T12,T14,T15,T20 | Real | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 5 |
| Passed | 5 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
