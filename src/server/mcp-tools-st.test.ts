import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { McpServerSetup } from './mcp-server-setup.js';
import type { CronScheduler } from '../services/cron-scheduler.js';
import type { PipelineService } from '../services/pipeline-service.js';
import type { PipelineRunRepository } from '../repositories/pipeline-run-repository.js';
import type { QueryService } from '../services/query-service.js';
import type { SourceAdapterRegistry } from '../adapters/source-adapter-registry.js';
import type { PipelineRunSummary } from '../services/pipeline-service.js';
import type { Server } from 'node:http';

const INIT_MESSAGE = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'st-client', version: '1.0.0' },
  },
};

function callToolMsg(toolName: string, args: Record<string, unknown> = {}) {
  return {
    jsonrpc: '2.0',
    id: Date.now(),
    method: 'tools/call',
    params: { name: toolName, arguments: args },
  };
}

const TOOLS_LIST_MSG = {
  jsonrpc: '2.0',
  id: 2,
  method: 'tools/list',
};

describe('ST: MCP tool registration and invocation', () => {
  let setup: McpServerSetup;
  let server: Server;
  let port: number;
  let sessionId: string;
  let cronScheduler: CronScheduler;
  let pipelineService: PipelineService;

  beforeAll(async () => {
    // Create mock dependencies
    cronScheduler = {
      getSchedule: vi.fn().mockReturnValue('0 2 * * *'),
      isRunning: vi.fn().mockReturnValue(true),
      updateSchedule: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    } as unknown as CronScheduler;

    pipelineService = {
      isRunning: vi.fn().mockReturnValue(false),
      runDaily: vi.fn().mockResolvedValue({
        sourcesSuccess: 2,
        sourcesFailed: 0,
        itemsAdded: 10,
        itemsSkipped: 1,
      } as PipelineRunSummary),
    } as unknown as PipelineService;

    const pipelineRunRepo = {
      findRecent: vi.fn().mockResolvedValue([
        { id: 1, startedAt: new Date(), completedAt: new Date(), status: 'completed', sourcesSuccess: 2, sourcesFailed: 0, itemsAdded: 10, itemsSkipped: 1 },
      ]),
      count: vi.fn().mockResolvedValue(1),
    } as unknown as PipelineRunRepository;

    const queryService = {
      getNews: vi.fn().mockResolvedValue({ items: [], total: 0 }),
      getTrending: vi.fn().mockResolvedValue({ results: [], total: 0 }),
      searchContext: vi.fn().mockResolvedValue({ results: [], total: 0 }),
    } as unknown as QueryService;

    const adapterRegistry = {
      getValidSources: vi.fn().mockReturnValue(['hackernews', 'openai']),
      getValidTypes: vi.fn().mockReturnValue(['news', 'model_vendor']),
    } as unknown as SourceAdapterRegistry;

    setup = new McpServerSetup({
      port: 0,
      queryService,
      adapterRegistry,
      cronScheduler,
      pipelineService,
      pipelineRunRepository: pipelineRunRepo,
    });

    server = await setup.start();
    port = (server.address() as any).port;

    // Initialize MCP session
    const initRes = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
      },
      body: JSON.stringify(INIT_MESSAGE),
    });

    sessionId = initRes.headers.get('mcp-session-id')!;
    expect(sessionId).toBeDefined();
  });

  afterAll(async () => {
    await setup.stop();
  });

  // Helper to call MCP tool
  async function callTool(toolName: string, args: Record<string, unknown> = {}): Promise<any> {
    const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
        'mcp-session-id': sessionId,
      },
      body: JSON.stringify(callToolMsg(toolName, args)),
    });

    const text = await res.text();
    // Parse SSE response - find the JSON-RPC response
    const lines = text.split('\n');
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        return JSON.parse(line.slice(6));
      }
    }
    throw new Error(`No data found in SSE response: ${text}`);
  }

  // ST-001: All 7 tools are registered
  it('should register all 7 MCP tools', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
        'mcp-session-id': sessionId,
      },
      body: JSON.stringify(TOOLS_LIST_MSG),
    });

    const text = await res.text();
    const lines = text.split('\n');
    let toolsResponse: any;
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        toolsResponse = JSON.parse(line.slice(6));
        break;
      }
    }

    const toolNames = toolsResponse.result.tools.map((t: any) => t.name);
    expect(toolNames).toContain('get_news');
    expect(toolNames).toContain('get_trending');
    expect(toolNames).toContain('ping');
    expect(toolNames).toContain('schedule_get');
    expect(toolNames).toContain('schedule_set');
    expect(toolNames).toContain('pipeline_run');
    expect(toolNames).toContain('pipeline_history');
    expect(toolNames.length).toBe(7);
  });

  // ST-002: ping tool works
  it('should respond to ping tool call', async () => {
    const response = await callTool('ping');
    expect(response.result.content[0].text).toBe('pong');
  });

  // ST-003: schedule_get returns schedule and active status
  it('should return current schedule via schedule_get tool', async () => {
    const response = await callTool('schedule_get');
    const parsed = JSON.parse(response.result.content[0].text);
    expect(parsed.schedule).toBe('0 2 * * *');
    expect(parsed.active).toBe(true);
  });

  // ST-004: schedule_set updates schedule
  it('should update schedule via schedule_set tool', async () => {
    vi.mocked(cronScheduler.getSchedule).mockReturnValue('*/30 * * * *');

    const response = await callTool('schedule_set', { schedule: '*/30 * * * *' });
    const parsed = JSON.parse(response.result.content[0].text);
    expect(parsed.schedule).toBe('*/30 * * * *');
    expect(parsed.message).toContain('*/30 * * * *');
    expect(cronScheduler.updateSchedule).toHaveBeenCalledWith('*/30 * * * *');
  });

  // ST-005: pipeline_run triggers collection
  it('should trigger pipeline run via pipeline_run tool', async () => {
    const response = await callTool('pipeline_run');
    const parsed = JSON.parse(response.result.content[0].text);
    expect(parsed.ok).toBe(true);
    expect(parsed.result).toEqual({
      sourcesSuccess: 2,
      sourcesFailed: 0,
      itemsAdded: 10,
      itemsSkipped: 1,
    });
    expect(pipelineService.runDaily).toHaveBeenCalled();
  });

  // ST-006: pipeline_run returns error when already running
  it('should return error when pipeline is already running', async () => {
    vi.mocked(pipelineService.isRunning).mockReturnValue(true);

    const response = await callTool('pipeline_run');
    const parsed = JSON.parse(response.result.content[0].text);
    expect(parsed.ok).toBe(false);
    expect(parsed.error).toBe('Pipeline is already running');
    expect(response.result.isError).toBe(true);

    vi.mocked(pipelineService.isRunning).mockReturnValue(false);
  });

  // ST-007: pipeline_history returns runs
  it('should return pipeline run history via pipeline_history tool', async () => {
    const response = await callTool('pipeline_history', { limit: 10, offset: 0 });
    const parsed = JSON.parse(response.result.content[0].text);
    expect(parsed.runs).toHaveLength(1);
    expect(parsed.total).toBe(1);
    expect(parsed.runs[0].status).toBe('completed');
  });

  // ST-008: pipeline_history with default params
  it('should use default pagination for pipeline_history', async () => {
    const response = await callTool('pipeline_history');
    expect(response.result).toBeDefined();
    // Verify the handler was called (response is valid JSON)
    const parsed = JSON.parse(response.result.content[0].text);
    expect(parsed).toHaveProperty('runs');
    expect(parsed).toHaveProperty('total');
  });

  // ST-009: schedule_set with invalid cron propagates error
  it('should return error for invalid cron expression via schedule_set', async () => {
    vi.mocked(cronScheduler.updateSchedule).mockImplementation(() => {
      throw new Error('Invalid cron expression: bad');
    });

    const response = await callTool('schedule_set', { schedule: 'bad' });
    expect(response.result.isError).toBe(true);
    expect(response.result.content[0].text).toContain('Invalid cron expression');

    vi.mocked(cronScheduler.updateSchedule).mockReset();
  });

  // ST-010: schedule_get descriptions are correct
  it('should have correct tool descriptions for schedule tools', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
        'mcp-session-id': sessionId,
      },
      body: JSON.stringify(TOOLS_LIST_MSG),
    });

    const text = await res.text();
    const lines = text.split('\n');
    let toolsResponse: any;
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        toolsResponse = JSON.parse(line.slice(6));
        break;
      }
    }

    const tools = toolsResponse.result.tools;
    const scheduleGet = tools.find((t: any) => t.name === 'schedule_get');
    const scheduleSet = tools.find((t: any) => t.name === 'schedule_set');
    const pipelineRun = tools.find((t: any) => t.name === 'pipeline_run');
    const pipelineHistory = tools.find((t: any) => t.name === 'pipeline_history');

    expect(scheduleGet.description).toContain('schedule');
    expect(scheduleSet.description).toContain('cron');
    expect(scheduleSet.inputSchema.properties.schedule).toBeDefined();
    expect(pipelineRun.description).toContain('trigger');
    expect(pipelineHistory.description).toContain('history');
  });
});
