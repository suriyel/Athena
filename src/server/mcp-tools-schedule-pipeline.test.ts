import { describe, it, expect, vi } from 'vitest';
import {
  createScheduleGetHandler,
  createScheduleSetHandler,
  createPipelineRunHandler,
  createPipelineHistoryHandler,
} from './mcp-tools.js';
import type { CronScheduler } from '../services/cron-scheduler.js';
import type { PipelineService } from '../services/pipeline-service.js';
import type { PipelineRunRepository } from '../repositories/pipeline-run-repository.js';
import type { PipelineRunSummary } from '../services/pipeline-service.js';

// --- Mock factories ---

function createMockCronScheduler(overrides?: Partial<CronScheduler>): CronScheduler {
  return {
    getSchedule: vi.fn().mockReturnValue('0 2 * * *'),
    isRunning: vi.fn().mockReturnValue(true),
    updateSchedule: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    ...overrides,
  } as unknown as CronScheduler;
}

function createMockPipelineService(overrides?: Partial<PipelineService>): PipelineService {
  return {
    isRunning: vi.fn().mockReturnValue(false),
    runDaily: vi.fn().mockResolvedValue({
      sourcesSuccess: 2,
      sourcesFailed: 0,
      itemsAdded: 15,
      itemsSkipped: 3,
    } as PipelineRunSummary),
    ...overrides,
  } as unknown as PipelineService;
}

function createMockPipelineRunRepo(overrides?: Partial<PipelineRunRepository>): PipelineRunRepository {
  return {
    findRecent: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(0),
    ...overrides,
  } as unknown as PipelineRunRepository;
}

// --- Tests ---

describe('schedule_get handler', () => {
  it('should return current schedule and active status', async () => {
    const cron = createMockCronScheduler();
    const handler = createScheduleGetHandler(cron);

    const result = await handler();
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed).toEqual({
      schedule: '0 2 * * *',
      active: true,
    });
    expect(cron.getSchedule).toHaveBeenCalled();
    expect(cron.isRunning).toHaveBeenCalled();
  });

  it('should return active=false when scheduler is stopped', async () => {
    const cron = createMockCronScheduler({ isRunning: vi.fn().mockReturnValue(false) });
    const handler = createScheduleGetHandler(cron);

    const result = await handler();
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed.active).toBe(false);
  });

  it('should return different schedule after update', async () => {
    const cron = createMockCronScheduler({
      getSchedule: vi.fn().mockReturnValue('*/30 * * * *'),
    });
    const handler = createScheduleGetHandler(cron);

    const result = await handler();
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed.schedule).toBe('*/30 * * * *');
  });
});

describe('schedule_set handler', () => {
  it('should call updateSchedule and return confirmation', async () => {
    const cron = createMockCronScheduler({
      getSchedule: vi.fn().mockReturnValue('*/30 * * * *'),
    });
    const handler = createScheduleSetHandler(cron);

    const result = await handler({ schedule: '*/30 * * * *' });
    const parsed = JSON.parse(result.content[0].text);

    expect(cron.updateSchedule).toHaveBeenCalledWith('*/30 * * * *');
    expect(parsed).toEqual({
      schedule: '*/30 * * * *',
      message: 'Schedule updated to "*/30 * * * *"',
    });
  });

  it('should propagate error for invalid cron expression', async () => {
    const cron = createMockCronScheduler({
      updateSchedule: vi.fn().mockImplementation(() => {
        throw new Error('Invalid cron expression: bad-expr');
      }),
    });
    const handler = createScheduleSetHandler(cron);

    await expect(handler({ schedule: 'bad-expr' })).rejects.toThrow(
      'Invalid cron expression: bad-expr'
    );
  });

  it('should return MCP content format', async () => {
    const cron = createMockCronScheduler();
    const handler = createScheduleSetHandler(cron);

    const result = await handler({ schedule: '0 2 * * *' });

    expect(result).toHaveProperty('content');
    expect(result.content[0]).toHaveProperty('type', 'text');
    expect(result.content[0]).toHaveProperty('text');
    // Should be valid JSON
    expect(() => JSON.parse(result.content[0].text)).not.toThrow();
  });
});

describe('pipeline_run handler', () => {
  it('should trigger pipeline and return summary', async () => {
    const service = createMockPipelineService();
    const handler = createPipelineRunHandler(service);

    const result = await handler();
    const parsed = JSON.parse(result.content[0].text);

    expect(service.runDaily).toHaveBeenCalledOnce();
    expect(parsed).toEqual({
      ok: true,
      result: {
        sourcesSuccess: 2,
        sourcesFailed: 0,
        itemsAdded: 15,
        itemsSkipped: 3,
      },
    });
  });

  it('should return error when pipeline is already running', async () => {
    const service = createMockPipelineService({
      isRunning: vi.fn().mockReturnValue(true),
    });
    const handler = createPipelineRunHandler(service);

    const result = await handler();
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed).toEqual({
      ok: false,
      error: 'Pipeline is already running',
    });
    expect(result.isError).toBe(true);
    expect(service.runDaily).not.toHaveBeenCalled();
  });

  it('should propagate pipeline execution errors', async () => {
    const service = createMockPipelineService({
      runDaily: vi.fn().mockRejectedValue(new Error('DB connection failed')),
    });
    const handler = createPipelineRunHandler(service);

    await expect(handler()).rejects.toThrow('DB connection failed');
  });

  it('should check isRunning before calling runDaily', async () => {
    const service = createMockPipelineService();
    const handler = createPipelineRunHandler(service);

    await handler();

    // isRunning should be checked first
    const callOrder: string[] = [];
    vi.mocked(service.isRunning).mockImplementation(() => { callOrder.push('isRunning'); return false; });
    vi.mocked(service.runDaily).mockImplementation(async () => { callOrder.push('runDaily'); return {} as PipelineRunSummary; });

    await handler();
    expect(callOrder).toEqual(['isRunning', 'runDaily']);
  });
});

describe('pipeline_history handler', () => {
  it('should return pipeline runs with total count', async () => {
    const mockRuns = [
      { id: 2, startedAt: new Date('2026-04-11T02:00:00Z'), completedAt: new Date('2026-04-11T02:05:00Z'), status: 'completed', sourcesSuccess: 3, sourcesFailed: 0, itemsAdded: 20, itemsSkipped: 2 },
      { id: 1, startedAt: new Date('2026-04-10T02:00:00Z'), completedAt: new Date('2026-04-10T02:04:00Z'), status: 'completed', sourcesSuccess: 2, sourcesFailed: 1, itemsAdded: 10, itemsSkipped: 5 },
    ];
    const repo = createMockPipelineRunRepo({
      findRecent: vi.fn().mockResolvedValue(mockRuns),
      count: vi.fn().mockResolvedValue(2),
    });
    const handler = createPipelineHistoryHandler(repo);

    const result = await handler({ limit: 10, offset: 0 });
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed.runs).toHaveLength(2);
    expect(parsed.total).toBe(2);
    expect(repo.findRecent).toHaveBeenCalledWith(10, 0);
    expect(repo.count).toHaveBeenCalled();
  });

  it('should apply default limit=10 and offset=0', async () => {
    const repo = createMockPipelineRunRepo({
      findRecent: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    });
    const handler = createPipelineHistoryHandler(repo);

    await handler({});

    expect(repo.findRecent).toHaveBeenCalledWith(10, 0);
  });

  it('should throw validation error for negative limit', async () => {
    const repo = createMockPipelineRunRepo();
    const handler = createPipelineHistoryHandler(repo);

    await expect(handler({ limit: -1 })).rejects.toThrow(
      'invalid parameter: limit must be a positive integer'
    );
    expect(repo.findRecent).not.toHaveBeenCalled();
  });

  it('should throw validation error for negative offset', async () => {
    const repo = createMockPipelineRunRepo();
    const handler = createPipelineHistoryHandler(repo);

    await expect(handler({ offset: -5 })).rejects.toThrow(
      'invalid parameter: offset must be a non-negative integer'
    );
    expect(repo.findRecent).not.toHaveBeenCalled();
  });

  it('should return empty runs array when no history exists', async () => {
    const repo = createMockPipelineRunRepo({
      findRecent: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(0),
    });
    const handler = createPipelineHistoryHandler(repo);

    const result = await handler({});
    const parsed = JSON.parse(result.content[0].text);

    expect(parsed.runs).toEqual([]);
    expect(parsed.total).toBe(0);
  });

  it('should support custom pagination params', async () => {
    const repo = createMockPipelineRunRepo({
      findRecent: vi.fn().mockResolvedValue([]),
      count: vi.fn().mockResolvedValue(50),
    });
    const handler = createPipelineHistoryHandler(repo);

    await handler({ limit: 5, offset: 20 });

    expect(repo.findRecent).toHaveBeenCalledWith(5, 20);
  });
});
