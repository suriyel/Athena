import { ParameterValidator } from './parameter-validator.js';
import type { QueryService } from '../services/query-service.js';
import type { PipelineService } from '../services/pipeline-service.js';
import type { CronScheduler } from '../services/cron-scheduler.js';
import type { PipelineRunRepository } from '../repositories/pipeline-run-repository.js';
import type { SourceConfigRepository } from '../repositories/source-config-repository.js';
import type { SourceAdapterRegistry } from '../adapters/source-adapter-registry.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

export interface GetNewsParams {
  type?: string;
  source?: string;
  limit?: number;
  offset?: number;
}

export interface GetTrendingParams {
  limit?: number;
  offset?: number;
}

export interface ScheduleSetParams {
  schedule: string;
}

export interface PipelineHistoryParams {
  limit?: number;
  offset?: number;
}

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

export function createGetTrendingHandler(
  queryService: QueryService
): (params: GetTrendingParams) => Promise<CallToolResult> {
  return async (params: GetTrendingParams): Promise<CallToolResult> => {
    const limit = params.limit ?? 10;
    const offset = params.offset ?? 0;

    ParameterValidator.validatePagination(limit, offset);

    const result = await queryService.getTrending(limit, offset);

    return {
      content: [{ type: 'text', text: JSON.stringify(result) }],
    };
  };
}

export function createGetNewsHandler(
  queryService: QueryService,
  validSources: string[],
  validTypes: string[]
): (params: GetNewsParams) => Promise<CallToolResult> {
  return async (params: GetNewsParams): Promise<CallToolResult> => {
    const limit = params.limit ?? 10;
    const offset = params.offset ?? 0;

    ParameterValidator.validatePagination(limit, offset);

    if (params.type !== undefined) {
      ParameterValidator.validateType(params.type, validTypes);
    }

    if (params.source !== undefined) {
      ParameterValidator.validateSource(params.source, validSources);
    }

    const result = await queryService.getNews(params.type, params.source, limit, offset);

    return {
      content: [{ type: 'text', text: JSON.stringify(result) }],
    };
  };
}

export function createScheduleGetHandler(
  cronScheduler: CronScheduler
): () => Promise<CallToolResult> {
  return async (): Promise<CallToolResult> => {
    const result = {
      schedule: cronScheduler.getSchedule(),
      active: cronScheduler.isRunning(),
    };
    return {
      content: [{ type: 'text', text: JSON.stringify(result) }],
    };
  };
}

export function createScheduleSetHandler(
  cronScheduler: CronScheduler
): (params: ScheduleSetParams) => Promise<CallToolResult> {
  return async (params: ScheduleSetParams): Promise<CallToolResult> => {
    cronScheduler.updateSchedule(params.schedule);
    const result = {
      schedule: cronScheduler.getSchedule(),
      message: `Schedule updated to "${params.schedule}"`,
    };
    return {
      content: [{ type: 'text', text: JSON.stringify(result) }],
    };
  };
}

export function createPipelineRunHandler(
  pipelineService: PipelineService
): () => Promise<CallToolResult> {
  return async (): Promise<CallToolResult> => {
    if (pipelineService.isRunning()) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'Pipeline is already running' }) }],
        isError: true,
      };
    }
    const result = await pipelineService.runDaily();
    return {
      content: [{ type: 'text', text: JSON.stringify({ ok: true, result }) }],
    };
  };
}

export function createPipelineHistoryHandler(
  pipelineRunRepo: PipelineRunRepository
): (params: PipelineHistoryParams) => Promise<CallToolResult> {
  return async (params: PipelineHistoryParams): Promise<CallToolResult> => {
    const limit = params.limit ?? 10;
    const offset = params.offset ?? 0;

    ParameterValidator.validatePagination(limit, offset);

    const [runs, total] = await Promise.all([
      pipelineRunRepo.findRecent(limit, offset),
      pipelineRunRepo.count(),
    ]);

    return {
      content: [{ type: 'text', text: JSON.stringify({ runs, total }) }],
    };
  };
}

export function createSourceListHandler(
  configRepo: SourceConfigRepository
): () => Promise<CallToolResult> {
  return async (): Promise<CallToolResult> => {
    const sources = await configRepo.findAll();
    return {
      content: [{ type: 'text', text: JSON.stringify({ sources, total: sources.length }) }],
    };
  };
}

export function createSourceAddHandler(
  configRepo: SourceConfigRepository,
  adapterRegistry: SourceAdapterRegistry
): (params: SourceAddParams) => Promise<CallToolResult> {
  return async (params: SourceAddParams): Promise<CallToolResult> => {
    ParameterValidator.validateSourceName(params.name);
    if (!params.type || params.type.trim().length === 0) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'type is required' }) }],
        isError: true,
      };
    }

    const existing = await configRepo.findByName(params.name);
    if (existing) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `Source with name '${params.name}' already exists` }) }],
        isError: true,
      };
    }

    const source = await configRepo.create({
      name: params.name,
      type: params.type,
      config: params.config ?? {},
      enabled: params.enabled ?? true,
    });

    const validSources = adapterRegistry.getValidSources();
    const warning = !validSources.includes(params.name)
      ? `No registered adapter found for name '${params.name}'. This source will be skipped by the pipeline until a matching adapter is registered.`
      : undefined;

    return {
      content: [{ type: 'text', text: JSON.stringify({ ok: true, source, ...(warning ? { warning } : {}) }) }],
    };
  };
}

export function createSourceUpdateHandler(
  configRepo: SourceConfigRepository
): (params: SourceUpdateParams) => Promise<CallToolResult> {
  return async (params: SourceUpdateParams): Promise<CallToolResult> => {
    ParameterValidator.validateSourceName(params.name);

    if (params.type === undefined && params.config === undefined && params.enabled === undefined) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: 'At least one of type, config, or enabled must be provided' }) }],
        isError: true,
      };
    }

    const existing = await configRepo.findByName(params.name);
    if (!existing) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `Source with name '${params.name}' not found` }) }],
        isError: true,
      };
    }

    const source = await configRepo.updateByName(params.name, {
      type: params.type,
      config: params.config,
      enabled: params.enabled,
    });

    return {
      content: [{ type: 'text', text: JSON.stringify({ ok: true, source }) }],
    };
  };
}

export function createSourceRemoveHandler(
  configRepo: SourceConfigRepository
): (params: { name: string }) => Promise<CallToolResult> {
  return async (params: { name: string }): Promise<CallToolResult> => {
    ParameterValidator.validateSourceName(params.name);

    const removed = await configRepo.deleteByName(params.name);
    if (!removed) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ ok: false, error: `Source with name '${params.name}' not found` }) }],
        isError: true,
      };
    }

    return {
      content: [{ type: 'text', text: JSON.stringify({ ok: true, removed: params.name }) }],
    };
  };
}
