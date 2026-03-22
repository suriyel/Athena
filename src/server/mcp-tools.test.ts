import { describe, it, expect, vi } from 'vitest';
import { createGetTrendingHandler } from './mcp-tools.js';
import type { QueryService } from '../services/query-service.js';
import { ParameterValidator } from './parameter-validator.js';

// Security: N/A — param validation delegated to ParameterValidator (Feature #16)

function createMockQueryService(overrides?: Record<string, any>): QueryService {
  return {
    searchContext: vi.fn(),
    getTrending: vi.fn().mockResolvedValue({ results: [], total: 0 }),
    ...overrides,
  } as unknown as QueryService;
}

describe('get_trending MCP tool handler', () => {
  // T4: happy path — default params applied (VS-1)
  it('should apply default limit=10 and offset=0 when no params provided', async () => {
    const getTrendingMock = vi.fn().mockResolvedValue({ results: [], total: 0 });
    const qs = createMockQueryService({ getTrending: getTrendingMock });
    const handler = createGetTrendingHandler(qs);

    await handler({});

    expect(getTrendingMock).toHaveBeenCalledWith(10, 0);
  });

  // T5: error — limit=-1 returns validation error (VS-2, FR-002 AC-5)
  it('should throw validation error when limit is -1', async () => {
    const qs = createMockQueryService();
    const handler = createGetTrendingHandler(qs);

    await expect(handler({ limit: -1 })).rejects.toThrow(
      'invalid parameter: limit must be a positive integer'
    );
    expect(qs.getTrending).not.toHaveBeenCalled();
  });

  // T6: error — offset=-5 returns validation error (FR-002 AC-6)
  it('should throw validation error when offset is -5', async () => {
    const qs = createMockQueryService();
    const handler = createGetTrendingHandler(qs);

    await expect(handler({ offset: -5 })).rejects.toThrow(
      'invalid parameter: offset must be a non-negative integer'
    );
    expect(qs.getTrending).not.toHaveBeenCalled();
  });

  // T7: error — limit=0 returns validation error
  it('should throw validation error when limit is 0', async () => {
    const qs = createMockQueryService();
    const handler = createGetTrendingHandler(qs);

    await expect(handler({ limit: 0 })).rejects.toThrow(
      'invalid parameter: limit must be a positive integer'
    );
  });

  // T8: error — limit=1.5 returns validation error
  it('should throw validation error when limit is a float', async () => {
    const qs = createMockQueryService();
    const handler = createGetTrendingHandler(qs);

    await expect(handler({ limit: 1.5 })).rejects.toThrow(
      'invalid parameter: limit must be a positive integer'
    );
  });

  it('should return JSON-stringified result as MCP content', async () => {
    const mockResult = {
      results: [{ name: 'test/repo', url: 'https://github.com/test/repo', stars: 100, weeklyGrowth: 50, description: 'A test', topics: ['ts'] }],
      total: 1,
    };
    const qs = createMockQueryService({ getTrending: vi.fn().mockResolvedValue(mockResult) });
    const handler = createGetTrendingHandler(qs);

    const response = await handler({ limit: 5, offset: 0 });

    expect(response).toEqual({
      content: [{ type: 'text', text: JSON.stringify(mockResult) }],
    });
  });
});
