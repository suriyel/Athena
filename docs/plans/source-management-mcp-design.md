# MCP 订阅管理工具设计

## 1. 背景

Athena 的数据源配置存储在 `source_configs` 表中，目前仅通过 `SeedRunner` 初始化，没有运行时管理接口。用户添加新订阅只能直接操作数据库或修改 seed 代码重新播种。需要为 MCP 协议增加 CRUD 工具，使订阅管理可通过任意 MCP client 完成。

## 2. 现有架构

```
MCP Client → McpServerSetup → Tool Handler → Service/Repository → Database
```

- **DB Schema**: `source_configs` 表（id, name, type, enabled, config, created_at）
- **Repository**: `SourceConfigRepository` — 仅有 `findAll()` 和 `findEnabled()`
- **Adapter Registry**: `SourceAdapterRegistry` — 通过 name 将 DB 配置与代码中的 adapter 实例关联
- **MCP Tools**: 7 个工具（get_news, get_trending, ping, pipeline_run, pipeline_history, schedule_get, schedule_set），均无配置管理能力

## 3. 新增 MCP 工具

### 3.1 `source_list` — 列出所有订阅源

**用途**: 查看系统中所有已配置的数据源及其状态。

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| （无参数） | | | |

**响应**:
```json
{
  "sources": [
    {
      "id": 1,
      "name": "github",
      "type": "github",
      "enabled": true,
      "config": {},
      "createdAt": "2026-04-01T00:00:00.000Z"
    }
  ],
  "total": 11
}
```

### 3.2 `source_add` — 添加订阅源

**用途**: 向系统添加新的数据源订阅。

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 是 | 唯一标识，建议与已注册 adapter name 匹配 |
| `type` | string | 是 | 适配器类型（如 `github`, `news`, `model_vendor`, `ai-browser` 等） |
| `config` | object | 否 | 适配器配置，结构取决于 adapter 类型 |
| `enabled` | boolean | 否 | 默认 `true` |

**adapter 类型与 config 结构参考**:

| adapter 类型 | config 示例 |
|---|---|
| `hackernews` 等简单抓取器 | `{}` |
| `techcrunch` 等 CSS 选择器类 | `{ "selectors": { "title": "h2 a", "link": "a" } }` |
| `ai-browser` | `{ "url": "https://example.com", "waitForSelector": ".article-list" }` |
| `github-api` | `{ "repos": ["owner/repo"] }` |

**校验规则**:
- `name` 不能为空，不能与现有记录重复
- `name` 不匹配已注册 adapter 时返回警告信息，但**不阻止创建**（宽松策略）
- `type` 不能为空

**响应（成功）**:
```json
{
  "ok": true,
  "source": { "id": 12, "name": "my-source", "type": "ai-browser", "enabled": true, "config": { "url": "..." }, "createdAt": "..." },
  "warning": "No registered adapter found for name 'my-source'. This source will be skipped by the pipeline until a matching adapter is registered."
}
```

**响应（失败）**:
```json
{
  "ok": false,
  "error": "Source with name 'github' already exists"
}
```

### 3.3 `source_update` — 更新订阅源

**用途**: 修改已有数据源的配置、启用状态或类型。

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 是 | 要更新的源标识（不可更改） |
| `type` | string | 否 | 新的适配器类型 |
| `config` | object | 否 | 新的适配器配置（**整体替换**，非合并） |
| `enabled` | boolean | 否 | 启用/禁用 |

**校验规则**:
- `name` 必须对应已有记录
- 至少提供一个可选字段（type/config/enabled）
- config 为整体替换语义，调用方需先获取当前 config 再修改

**响应（成功）**:
```json
{
  "ok": true,
  "source": { "id": 12, "name": "my-source", "type": "ai-browser", "enabled": false, "config": { "url": "..." }, "createdAt": "..." }
}
```

### 3.4 `source_remove` — 删除订阅源

**用途**: 从系统中移除数据源配置。

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 是 | 要删除的源标识 |

**响应（成功）**:
```json
{
  "ok": true,
  "removed": "my-source"
}
```

## 4. 实现方案

### 4.1 Repository 层扩展

**文件**: `src/repositories/source-config-repository.ts`

新增方法:

```typescript
// 按名称查找
async findByName(name: string): Promise<SourceConfigRow | null>

// 创建，返回完整行
async create(data: { name: string; type: string; config?: unknown; enabled?: boolean }): Promise<SourceConfigRow>

// 按名称更新，返回更新后的行
async updateByName(name: string, data: { type?: string; config?: unknown; enabled?: boolean }): Promise<SourceConfigRow | null>

// 按名称删除
async deleteByName(name: string): Promise<boolean>
```

Drizzle 实现要点:
- `create` 使用 `.returning()` 获取插入后的完整行
- `updateByName` 使用 `.where(eq(sourceConfigs.name, name)).returning()`
- `deleteByName` 使用 `.where(eq(sourceConfigs.name, name)).returning()` 判断是否删除了行

### 4.2 参数校验扩展

**文件**: `src/server/parameter-validator.ts`

```typescript
static validateSourceName(name: string): void {
  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new Error('invalid parameter: name must be a non-empty string');
  }
  if (name.length > 255) {
    throw new Error('invalid parameter: name must not exceed 255 characters');
  }
}
```

### 4.3 MCP Tool Handler

**文件**: `src/server/mcp-tools.ts`

新增 param 接口和 handler factory:

```typescript
export interface SourceAddParams {
  name: string;
  type: string;
  config?: Record<string, unknown>;
  enabled?: boolean;
}

export interface SourceUpdateParams {
  name: string;
  type?: string;
  config?: Record<string, unknown>;
  enabled?: boolean;
}
```

Handler 依赖: `SourceConfigRepository` + `SourceAdapterRegistry`（用于校验 name 是否匹配已注册 adapter）。

错误处理统一使用 `{ ok: false, error: "..." }` + `isError: true` 模式（与 `pipeline_run` 一致）。

### 4.4 MCP Server 注册

**文件**: `src/server/mcp-server-setup.ts`

修改:
- `McpServerSetupConfig` 接口新增 `sourceConfigRepository?: SourceConfigRepository`
- `McpServerSetup` 构造函数保存该依赖
- `createMcpServer()` 中新增条件注册块:

```typescript
if (this.sourceConfigRepository && this.adapterRegistry) {
  // 注册 source_list, source_add, source_update, source_remove
}
```

Zod schema 设计:
- `source_list`: `z.object({})`
- `source_add`: `z.object({ name: z.string(), type: z.string(), config: z.record(z.unknown()).optional(), enabled: z.boolean().optional() })`
- `source_update`: `z.object({ name: z.string(), type: z.string().optional(), config: z.record(z.unknown()).optional(), enabled: z.boolean().optional() })`
- `source_remove`: `z.object({ name: z.string() })`

### 4.5 启动注入

**文件**: `src/index.ts`

在 `new McpServerSetup({...})` 调用中添加 `sourceConfigRepository: sourceConfigRepo`。

## 5. 修改文件清单

| 文件 | 变更 |
|---|---|
| `src/repositories/source-config-repository.ts` | 新增 4 个方法 |
| `src/server/parameter-validator.ts` | 新增 `validateSourceName()` |
| `src/server/mcp-tools.ts` | 新增 2 个 param 接口 + 4 个 handler factory |
| `src/server/mcp-server-setup.ts` | 新增依赖 + 注册 4 个工具 |
| `src/index.ts` | 传入 `sourceConfigRepository` |

## 6. 验证步骤

1. 启动服务，MCP client 调用 `source_list`，确认返回现有记录
2. 调用 `source_add` 添加测试源（name: `test-ai-browser`, type: `ai-browser`, config: `{ url: "https://example.com" }`）
3. 调用 `source_list` 确认新记录出现
4. 调用 `source_update` 修改 enabled 为 false
5. 调用 `source_update` 修改 config
6. 调用 `source_remove` 删除测试源
7. 调用 `source_list` 确认已移除
8. 测试重复 name 添加、更新不存在的 name、删除不存在的 name 等异常场景
9. 运行 `npm test` 确认无回归
