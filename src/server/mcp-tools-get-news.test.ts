import { describe, it, expect, vi } from 'vitest';
import { createGetNewsHandler } from './mcp-tools.js';
import type { QueryService } from '../services/query-service.js';

// Security: N/A — param validation delegated to ParameterValidator (Feature #16)
// [no integration test] — handler is pure function: validates params, delegates to QueryService mock

const VALID_SOURCES = ['hackernews', 'openai', 'anthropic', 'google', 'meta'];
const VALID_TYPES = ['news', 'model_updates'];

function createMockQueryService(overrides?: Record<string, any>): QueryService {
  return {
    searchContext: vi.fn(),
    getTrending: vi.fn(),
    getNews: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    ...overrides,
  } as unknown as QueryService;
}

function makeNewsResult(items: any[], total?: number) {
  return { items, total: total ?? items.length };
}

function makeNewsItem(overrides?: Record<string, any>) {
  return {
    title: 'Default Title',
    url: 'https://example.com/news',
    source: 'hackernews',
    summary: 'A summary',
    date: new Date('2026-03-20'),
    tags: ['ai'],
    ...overrides,
  };
}

describe('get_news MCP tool handler', () => {
  // T01: happy path — returns items sorted by date desc with all fields (VS-1, FR-003 AC-1)
  it('should return news items sorted by date desc with all required fields', async () => {
    const items = [
      makeNewsItem({ title: 'Newest', date: new Date('2026-03-22'), url: 'https://example.com/3' }),
      makeNewsItem({ title: 'Middle', date: new Date('2026-03-21'), url: 'https://example.com/2' }),
      makeNewsItem({ title: 'Oldest', date: new Date('2026-03-20'), url: 'https://example.com/1' }),
    ];
    const getNewsMock = vi.fn().mockResolvedValue(makeNewsResult(items, 3));
    const qs = createMockQueryService({ getNews: getNewsMock });
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    const response = await handler({});
    expect(response.content[0].type).toBe('text');
    const parsed = JSON.parse(response.content[0].text);

    expect(getNewsMock).toHaveBeenCalledWith(undefined, undefined, 10, 0);
    expect(parsed.items).toHaveLength(3);
    expect(parsed.total).toBe(3);
    // Verify all required fields present on first item
    const first = parsed.items[0];
    expect(first).toHaveProperty('title', 'Newest');
    expect(first).toHaveProperty('url', 'https://example.com/3');
    expect(first).toHaveProperty('source', 'hackernews');
    expect(first).toHaveProperty('summary', 'A summary');
    expect(first).toHaveProperty('date');
    expect(first).toHaveProperty('tags');
  });

  // T02: happy path — type=model_updates + source=openai returns only matching (VS-2, FR-004 AC-2)
  it('should pass type and source to QueryService when both provided', async () => {
    const items = [
      makeNewsItem({ title: 'GPT-5', source: 'openai' }),
      makeNewsItem({ title: 'GPT-4.5', source: 'openai' }),
    ];
    const getNewsMock = vi.fn().mockResolvedValue(makeNewsResult(items, 2));
    const qs = createMockQueryService({ getNews: getNewsMock });
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    const response = await handler({ type: 'model_updates', source: 'openai' });
    const parsed = JSON.parse(response.content[0].text);

    expect(getNewsMock).toHaveBeenCalledWith('model_updates', 'openai', 10, 0);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.items.every((i: any) => i.source === 'openai')).toBe(true);
    expect(parsed.total).toBe(2);
  });

  // T03: happy path — source-only filter (FR-003 AC-2)
  it('should pass source filter to QueryService when source only provided', async () => {
    const items = [
      makeNewsItem({ source: 'hackernews', title: 'HN 1' }),
      makeNewsItem({ source: 'hackernews', title: 'HN 2' }),
      makeNewsItem({ source: 'hackernews', title: 'HN 3' }),
    ];
    const getNewsMock = vi.fn().mockResolvedValue(makeNewsResult(items, 3));
    const qs = createMockQueryService({ getNews: getNewsMock });
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    const response = await handler({ source: 'hackernews' });
    const parsed = JSON.parse(response.content[0].text);

    expect(getNewsMock).toHaveBeenCalledWith(undefined, 'hackernews', 10, 0);
    expect(parsed.items).toHaveLength(3);
    expect(parsed.total).toBe(3);
  });

  // T04: happy path — type=model_updates returns only vendor entries (FR-004 AC-1)
  it('should pass type filter to QueryService when type only provided', async () => {
    const items = [
      makeNewsItem({ source: 'openai', title: 'OpenAI news' }),
      makeNewsItem({ source: 'google', title: 'Google news' }),
    ];
    const getNewsMock = vi.fn().mockResolvedValue(makeNewsResult(items, 2));
    const qs = createMockQueryService({ getNews: getNewsMock });
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    const response = await handler({ type: 'model_updates' });
    const parsed = JSON.parse(response.content[0].text);

    expect(getNewsMock).toHaveBeenCalledWith('model_updates', undefined, 10, 0);
    expect(parsed.items).toHaveLength(2);
    expect(parsed.total).toBe(2);
  });

  // T05: happy path — pagination with limit=5, offset=10 (FR-003 AC-3)
  it('should pass custom limit and offset to QueryService', async () => {
    const items = Array.from({ length: 5 }, (_, i) =>
      makeNewsItem({ title: `Item ${i + 11}`, url: `https://example.com/${i + 11}` })
    );
    const getNewsMock = vi.fn().mockResolvedValue(makeNewsResult(items, 20));
    const qs = createMockQueryService({ getNews: getNewsMock });
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    const response = await handler({ limit: 5, offset: 10 });
    const parsed = JSON.parse(response.content[0].text);

    expect(getNewsMock).toHaveBeenCalledWith(undefined, undefined, 5, 10);
    expect(parsed.items).toHaveLength(5);
    expect(parsed.total).toBe(20);
  });

  // T06: happy path — empty DB returns empty result (FR-003 AC-4)
  it('should return empty items and total 0 when no news exists', async () => {
    const getNewsMock = vi.fn().mockResolvedValue(makeNewsResult([], 0));
    const qs = createMockQueryService({ getNews: getNewsMock });
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    const response = await handler({});
    const parsed = JSON.parse(response.content[0].text);

    expect(parsed.items).toEqual([]);
    expect(parsed.total).toBe(0);
  });

  // T07: error — unknown source (VS-3, FR-003 AC-5)
  it('should throw error for unknown source', async () => {
    const qs = createMockQueryService();
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    await expect(handler({ source: 'nonexistent_source' })).rejects.toThrow(
      "invalid parameter: unknown source 'nonexistent_source'"
    );
    expect(qs.getNews).not.toHaveBeenCalled();
  });

  // T08: error — unknown type (VS-4, FR-004 AC-4)
  it('should throw error for unknown type', async () => {
    const qs = createMockQueryService();
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    await expect(handler({ type: 'invalid_type' })).rejects.toThrow(
      "invalid parameter: unknown type 'invalid_type'"
    );
    expect(qs.getNews).not.toHaveBeenCalled();
  });

  // T09: error — limit=-1 (FR-003 AC-6)
  it('should throw error for negative limit', async () => {
    const qs = createMockQueryService();
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    await expect(handler({ limit: -1 })).rejects.toThrow(
      'invalid parameter: limit must be a positive integer'
    );
    expect(qs.getNews).not.toHaveBeenCalled();
  });

  // T10: error — offset=-5
  it('should throw error for negative offset', async () => {
    const qs = createMockQueryService();
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    await expect(handler({ offset: -5 })).rejects.toThrow(
      'invalid parameter: offset must be a non-negative integer'
    );
    expect(qs.getNews).not.toHaveBeenCalled();
  });

  // T11: error — model_updates + unknown_vendor (FR-004 AC-3)
  it('should throw error for unknown source with model_updates type', async () => {
    const qs = createMockQueryService();
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    await expect(handler({ type: 'model_updates', source: 'unknown_vendor' })).rejects.toThrow(
      "invalid parameter: unknown source 'unknown_vendor'"
    );
    expect(qs.getNews).not.toHaveBeenCalled();
  });

  // T12: boundary — limit=1 returns single item
  it('should return exactly 1 item when limit is 1', async () => {
    const getNewsMock = vi.fn().mockResolvedValue(makeNewsResult(
      [makeNewsItem({ title: 'Only one' })], 5
    ));
    const qs = createMockQueryService({ getNews: getNewsMock });
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    const response = await handler({ limit: 1 });
    const parsed = JSON.parse(response.content[0].text);

    expect(getNewsMock).toHaveBeenCalledWith(undefined, undefined, 1, 0);
    expect(parsed.items).toHaveLength(1);
    expect(parsed.total).toBe(5);
  });

  // T13: boundary — offset beyond total returns empty items
  it('should return empty items when offset exceeds total', async () => {
    const getNewsMock = vi.fn().mockResolvedValue(makeNewsResult([], 3));
    const qs = createMockQueryService({ getNews: getNewsMock });
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    const response = await handler({ offset: 9999 });
    const parsed = JSON.parse(response.content[0].text);

    expect(getNewsMock).toHaveBeenCalledWith(undefined, undefined, 10, 9999);
    expect(parsed.items).toEqual([]);
    expect(parsed.total).toBe(3);
  });

  // T14: boundary — default params applied
  it('should apply default limit=10 and offset=0 when no params provided', async () => {
    const getNewsMock = vi.fn().mockResolvedValue(makeNewsResult([], 0));
    const qs = createMockQueryService({ getNews: getNewsMock });
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    await handler({});

    expect(getNewsMock).toHaveBeenCalledWith(undefined, undefined, 10, 0);
  });

  // T15: error — limit=0 throws
  it('should throw error when limit is 0', async () => {
    const qs = createMockQueryService();
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    await expect(handler({ limit: 0 })).rejects.toThrow(
      'invalid parameter: limit must be a positive integer'
    );
  });

  // T16: error — limit=1.5 throws
  it('should throw error when limit is a float', async () => {
    const qs = createMockQueryService();
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    await expect(handler({ limit: 1.5 })).rejects.toThrow(
      'invalid parameter: limit must be a positive integer'
    );
  });

  // T17: happy path — null summary and empty tags handled
  // QueryService.getNews maps null tags to [] via `row.tags ?? []`
  it('should handle null summary and empty tags in response', async () => {
    const items = [makeNewsItem({ summary: null, tags: [] })];
    const getNewsMock = vi.fn().mockResolvedValue(makeNewsResult(items, 1));
    const qs = createMockQueryService({ getNews: getNewsMock });
    const handler = createGetNewsHandler(qs, VALID_SOURCES, VALID_TYPES);

    const response = await handler({});
    const parsed = JSON.parse(response.content[0].text);

    expect(parsed.items[0].summary).toBeNull();
    expect(parsed.items[0].tags).toEqual([]);
    expect(parsed.total).toBe(1);
  });
});
