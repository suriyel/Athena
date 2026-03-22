import { ParameterValidator } from './parameter-validator.js';
import type { QueryService } from '../services/query-service.js';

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

export interface McpToolResponse {
  content: Array<{ type: string; text: string }>;
}

export function createGetTrendingHandler(
  queryService: QueryService
): (params: GetTrendingParams) => Promise<McpToolResponse> {
  return async (params: GetTrendingParams): Promise<McpToolResponse> => {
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
): (params: GetNewsParams) => Promise<McpToolResponse> {
  return async (params: GetNewsParams): Promise<McpToolResponse> => {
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
