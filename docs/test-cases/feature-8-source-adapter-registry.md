# 测试用例集: SourceAdapter interface + Registry

**Feature ID**: 8
**关联需求**: FR-008（Data Normalization — adapter interface）, NFR-002（Data Source Extensibility）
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

ST-FUNC-008-001

### 关联需求

FR-008（Data Normalization）, NFR-002（Data Source Extensibility）

### 测试目标

验证注册的 SourceAdapter 在 source_configs 中有启用条目时，通过 getEnabledAdapters() 能正确返回该适配器及其配置

### 前置条件

- PostgreSQL 数据库正在运行，source_configs 表存在
- source_configs 表中有一条 name='test-adapter', enabled=true 的记录
- SourceAdapterRegistry 实例已创建并注入 SourceConfigRepository

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 创建实现 SourceAdapter 接口的适配器，name='test-adapter', type='news' | 适配器对象创建成功，包含 name, type, fetch 属性 |
| 2 | 在数据库 source_configs 表中插入 name='test-adapter', type='news', enabled=true 的记录 | 记录插入成功 |
| 3 | 创建 SourceConfigRepository 和 SourceAdapterRegistry 实例 | 实例创建成功 |
| 4 | 调用 registry.register(adapter) 注册适配器 | 无异常 |
| 5 | 调用 registry.getEnabledAdapters() | 返回长度为 1 的数组，元素包含 adapter（name='test-adapter'）和 config（name='test-adapter', enabled=true） |

### 验证点

- getEnabledAdapters() 返回数组长度为 1
- 返回的 adapter.name === 'test-adapter'
- 返回的 adapter.type === 'news'
- 返回的 config.name === 'test-adapter'
- 返回的 config.enabled === true

### 后置检查

- 清理 source_configs 表中的测试数据

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/source-adapter-registry.test.ts::should return adapter paired with config when adapter is registered and config is enabled
- **Test Type**: Real

---

### 用例编号

ST-FUNC-008-002

### 关联需求

NFR-002（Data Source Extensibility）

### 测试目标

验证当 source_configs 包含启用和禁用条目时，getEnabledAdapters() 仅返回启用的适配器

### 前置条件

- PostgreSQL 数据库正在运行
- source_configs 表中有 3 条记录：adapter-a（enabled=true）、adapter-b（enabled=true）、adapter-c（enabled=false）
- 3 个对应适配器均已注册到 registry

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 在 source_configs 表中插入 3 条记录（2 enabled, 1 disabled） | 3 条记录插入成功 |
| 2 | 注册 3 个适配器（adapter-a, adapter-b, adapter-c） | 注册成功 |
| 3 | 调用 registry.getEnabledAdapters() | 返回长度为 2 的数组 |
| 4 | 检查返回结果中适配器名称 | 包含 adapter-a 和 adapter-b，不包含 adapter-c |

### 验证点

- 返回数组长度 === 2
- 返回的适配器名称集合 === {'adapter-a', 'adapter-b'}
- adapter-c 不在返回结果中

### 后置检查

- 清理 source_configs 表中的测试数据

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/source-adapter-registry.test.ts::should return only adapters with enabled configs
- **Test Type**: Real

---

### 用例编号

ST-FUNC-008-003

### 关联需求

FR-008（Data Normalization）

### 测试目标

验证 SourceAdapter.fetch(config) 返回的 RawItem[] 中每个元素包含 title, url, content, metadata 字段

### 前置条件

- 存在一个实现 SourceAdapter 接口的适配器
- 适配器的 fetch 方法返回包含预定义字段的 RawItem 数组

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 创建实现 SourceAdapter 接口的测试适配器 | 适配器对象创建成功 |
| 2 | 调用 adapter.fetch(config)，传入有效配置 | 返回 RawItem[] 数组 |
| 3 | 检查每个返回项的字段 | 每项包含 title(string), url(string), content(string), metadata(object) |
| 4 | 验证字段值的正确性 | title, url, content 为非空字符串；metadata 为对象类型 |

### 验证点

- fetch 返回类型为数组
- 每个 RawItem 包含 title 属性且类型为 string
- 每个 RawItem 包含 url 属性且类型为 string
- 每个 RawItem 包含 content 属性且类型为 string
- 每个 RawItem 包含 metadata 属性且类型为 object

### 后置检查

- 无需清理

### 元数据

- **优先级**: High
- **类别**: functional
- **已自动化**: Yes
- **测试引用**: src/adapters/source-adapter-registry.test.ts::should return RawItem[] with title, url, content, and metadata from fetch
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-008-001

### 关联需求

NFR-002（Data Source Extensibility）

### 测试目标

验证当没有注册任何适配器但 source_configs 中有启用的配置时，getEnabledAdapters() 返回空数组并记录警告日志

### 前置条件

- source_configs 表中有启用的配置记录
- SourceAdapterRegistry 中未注册任何适配器

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 在 source_configs 中插入 enabled=true 的配置 | 插入成功 |
| 2 | 创建 SourceAdapterRegistry 但不注册任何适配器 | 实例创建成功 |
| 3 | 调用 getEnabledAdapters() | 返回空数组 [] |
| 4 | 检查日志输出 | 包含 "No registered adapter" 警告信息 |

### 验证点

- 返回数组长度 === 0
- 不抛出异常
- 日志中包含 "No registered adapter" 警告

### 后置检查

- 清理 source_configs 表中的测试数据

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/source-adapter-registry.test.ts::should return empty array when no adapters are registered, should return empty array and log warning when config has no registered adapter
- **Test Type**: Mock

---

### 用例编号

ST-BNDRY-008-002

### 关联需求

NFR-002（Data Source Extensibility）

### 测试目标

验证当注册了适配器但 source_configs 表中没有启用的配置时，getEnabledAdapters() 返回空数组

### 前置条件

- source_configs 表为空或所有配置均为 disabled
- SourceAdapterRegistry 中已注册多个适配器

### 测试步骤

| Step | 操作 | 预期结果 |
| ---- | ---- | -------- |
| 1 | 注册多个适配器（adapter-a, adapter-b） | 注册成功 |
| 2 | 确保 source_configs 表中无启用的配置 | 表为空或所有 enabled=false |
| 3 | 调用 getEnabledAdapters() | 返回空数组 [] |

### 验证点

- 返回数组长度 === 0
- 不抛出异常
- findEnabled() 被正确调用

### 后置检查

- 无需清理

### 元数据

- **优先级**: Medium
- **类别**: boundary
- **已自动化**: Yes
- **测试引用**: src/adapters/source-adapter-registry.test.ts::should return empty array when no configs are enabled
- **Test Type**: Mock

---

## 可追溯矩阵

| 用例 ID | 关联需求 | verification_step | 自动化测试 | Test Type | 结果 |
|---------|----------|-------------------|-----------|---------|------|
| ST-FUNC-008-001 | FR-008, NFR-002 | verification_steps[0] | source-adapter-registry.test.ts::should return adapter paired with config | Real | PASS |
| ST-FUNC-008-002 | NFR-002 | verification_steps[1] | source-adapter-registry.test.ts::should return only adapters with enabled configs | Real | PASS |
| ST-FUNC-008-003 | FR-008 | verification_steps[2] | source-adapter-registry.test.ts::should return RawItem[] with title, url, content, and metadata | Mock | PASS |
| ST-BNDRY-008-001 | NFR-002 | verification_steps[0] (negative) | source-adapter-registry.test.ts::should return empty array when no adapters are registered | Mock | PASS |
| ST-BNDRY-008-002 | NFR-002 | verification_steps[1] (negative) | source-adapter-registry.test.ts::should return empty array when no configs are enabled | Mock | PASS |

## Real Test Case Execution Summary

| Metric | Count |
|--------|-------|
| Total Real Test Cases | 2 |
| Passed | 2 |
| Failed | 0 |
| Pending | 0 |

> Real test cases = test cases with Test Type `Real` (executed against a real running environment, not Mock).
> Any Real test case FAIL blocks the feature from being marked `"passing"` — must be fixed and re-executed.
