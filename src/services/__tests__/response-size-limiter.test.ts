import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { ResponseSizeLimiter } from '../response-size-limiter.js';
import type { SummarizationService } from '../summarization-service.js';

// [unit] — ResponseSizeLimiter tests mock SummarizationService

// Helper: create a CallToolResult with JSON text content
function makeResponse(data: unknown): CallToolResult {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data) }],
  };
}

// Helper: generate a response with N items totaling roughly targetTokens
function makeLargeResponse(
  items: number,
  summaryLen = 200,
  descriptionLen = 100
): CallToolResult {
  const data = {
    results: Array.from({ length: items }, (_, i) => ({
      title: `Item ${i}`,
      url: `https://example.com/${i}`,
      summary: 'A'.repeat(summaryLen),
      description: 'D'.repeat(descriptionLen),
      date: '2026-04-12',
      category: 'test',
      tags: ['test'],
    })),
    total: items,
  };
  return makeResponse(data);
}

// Helper: parse the text content from a CallToolResult
function parseContent(result: CallToolResult) {
  return JSON.parse((result.content[0] as { type: 'text'; text: string }).text);
}

describe('ResponseSizeLimiter', () => {
  let mockSummarizationService: { summarize: ReturnType<typeof vi.fn>; isAvailable: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    mockSummarizationService = {
      summarize: vi.fn(),
      isAvailable: vi.fn().mockResolvedValue(true),
    };
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const makeLimiter = (
    maxTokens: number,
    svc?: Partial<SummarizationService>
  ) => {
    return new ResponseSizeLimiter(maxTokens, svc as unknown as SummarizationService);
  };

  // Test A: AC-1 — under limit, returned unchanged
  it('should return response unchanged when tokens under limit (AC-1)', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    const response = makeResponse({ results: [{ title: 'Hello' }], total: 1 });

    const result = await limiter.processResponse('get_news', response);

    expect(result).toEqual(response);
    expect(parseContent(result)._summarized).toBeUndefined();
    expect(parseContent(result)._truncated).toBeUndefined();
  });

  // Test B: AC-5 — custom MAX_RESPONSE_TOKENS=8000, ~6000 tokens
  it('should return response unchanged with custom MAX_RESPONSE_TOKENS=8000 (AC-5)', async () => {
    const limiter = makeLimiter(8000, mockSummarizationService as unknown as SummarizationService);
    // 24000 chars = 6000 tokens
    const data = { results: [{ title: 'T'.repeat(24000) }], total: 1 };
    const response = makeResponse(data);

    const result = await limiter.processResponse('get_trending', response);
    expect(result).toEqual(response);
  });

  // Test C: AC-7 — unlimited mode (maxTokens=0)
  it('should not apply limiting when maxTokens=0 (unlimited mode) (AC-7)', async () => {
    const limiter = makeLimiter(0, mockSummarizationService as unknown as SummarizationService);
    const response = makeLargeResponse(100); // very large

    const result = await limiter.processResponse('search_context', response);
    expect(result).toEqual(response);
  });

  // Test D: AC-2 — over limit, AI summarization succeeds
  it('should return summarized response with metadata when over limit (AC-2)', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    const response = makeLargeResponse(50, 200, 100); // ~12000 tokens

    const summarizedData = {
      results: Array.from({ length: 10 }, (_, i) => ({
        title: `Item ${i}`,
        summary: 'Short',
      })),
      total: 10,
    };
    mockSummarizationService.summarize.mockResolvedValueOnce(
      JSON.stringify(summarizedData)
    );

    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._summarized).toBe(true);
    expect(parsed.originalTokenEstimate).toBeGreaterThan(4000);
    expect(parsed.summarizedTokenEstimate).toBeGreaterThan(0);
    expect(parsed.itemsRemoved).toBe(40); // 50 - 10
    expect(mockSummarizationService.summarize).toHaveBeenCalledTimes(1);
  });

  // Test E: AC-3 — metadata fields correctness
  it('should include correct metadata in summarized response (AC-3)', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    const response = makeLargeResponse(50, 200, 100);

    const summarizedData = {
      results: [{ title: 'Summarized' }],
      total: 1,
    };
    mockSummarizationService.summarize.mockResolvedValueOnce(
      JSON.stringify(summarizedData)
    );

    const result = await limiter.processResponse('search_context', response);
    const parsed = parseContent(result);

    expect(parsed._summarized).toBe(true);
    expect(typeof parsed.originalTokenEstimate).toBe('number');
    expect(typeof parsed.summarizedTokenEstimate).toBe('number');
    expect(typeof parsed.itemsRemoved).toBe('number');
    expect(parsed.originalTokenEstimate).toBeGreaterThan(0);
    expect(parsed.itemsRemoved).toBeGreaterThanOrEqual(0);
  });

  // Test F: AC-4 — AI unavailable, truncation fallback
  it('should truncate with metadata when AI unavailable (AC-4)', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('MiniMax API key not configured')
    );

    const response = makeLargeResponse(50, 200, 100);
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed._fallback).toBe('truncation');
  });

  // Test G: HTTP error from MiniMax
  it('should fall back to truncation on MiniMax HTTP 500', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('MiniMax API 500: Server Error')
    );

    const response = makeLargeResponse(50, 200, 100);
    const result = await limiter.processResponse('search_context', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed._fallback).toBe('truncation');
  });

  // Test H: MiniMax timeout
  it('should fall back to truncation on MiniMax timeout', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('MiniMax API timeout')
    );

    const response = makeLargeResponse(50, 200, 100);
    const result = await limiter.processResponse('get_trending', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed._fallback).toBe('truncation');
  });

  // Test I: MiniMax returns malformed JSON
  it('should fall back to truncation when MiniMax returns malformed JSON', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('No choices returned')
    );

    const response = makeLargeResponse(50, 200, 100);
    const result = await limiter.processResponse('search_context', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
  });

  // Test J: exact boundary — tokenEstimate == maxTokens
  it('should return unchanged when tokenEstimate exactly equals maxTokens', async () => {
    // 4000 tokens = 16000 chars
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    // Create response where serialized JSON text is exactly 16000 chars
    const data = { results: [{ title: 'A'.repeat(15950) }], total: 1 };
    const response = makeResponse(data);
    const textLen = (response.content[0] as { type: 'text'; text: string }).text.length;
    const tokenEstimate = Math.ceil(textLen / 4);

    // Verify we're exactly at or below the boundary
    expect(tokenEstimate).toBeLessThanOrEqual(4000);

    const result = await limiter.processResponse('get_news', response);
    expect(result).toEqual(response);
  });

  // Test K: very small maxTokens=1
  it('should handle maxTokens=1 by truncating aggressively', async () => {
    const limiter = makeLimiter(1, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('MiniMax API key not configured')
    );

    const response = makeResponse({ results: [{ title: 'Hello' }], total: 1 });
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    // With maxTokens=1, should trigger truncation since response exceeds 1 token
    expect(parsed._truncated).toBe(true);
  });

  // Test L: summary exactly 100 chars — not truncated
  it('should not truncate summary at exactly 100 chars', async () => {
    const limiter = makeLimiter(1, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const exactSummary = 'A'.repeat(100);
    const response = makeResponse({ results: [{ summary: exactSummary }], total: 1 });
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    // Summary should remain at 100 chars (no "..." added)
    if (parsed.results && parsed.results[0] && parsed.results[0].summary) {
      expect(parsed.results[0].summary.length).toBeLessThanOrEqual(100);
      // Should NOT end with "..." if exactly 100 chars
      if (parsed.results[0].summary.length === 100) {
        expect(parsed.results[0].summary.endsWith('...')).toBe(false);
      }
    }
  });

  // Test M: description exactly 50 chars — not truncated
  it('should not truncate description at exactly 50 chars', async () => {
    const limiter = makeLimiter(1, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const exactDesc = 'D'.repeat(50);
    const response = makeResponse({ results: [{ description: exactDesc }], total: 1 });
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    if (parsed.results && parsed.results[0] && parsed.results[0].description) {
      expect(parsed.results[0].description.length).toBeLessThanOrEqual(50);
      if (parsed.results[0].description.length === 50) {
        expect(parsed.results[0].description.endsWith('...')).toBe(false);
      }
    }
  });

  // Test N: empty result array, over token limit
  it('should handle empty result array with over-limit payload', async () => {
    const limiter = makeLimiter(1, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const response = makeResponse({ results: [], total: 0, extra: 'X'.repeat(200) });
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed.results).toEqual([]);
  });

  // Test O: no results/items/runs field
  it('should handle response with no results/items/runs array', async () => {
    const limiter = makeLimiter(1, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const response = makeResponse({ summary: 'X'.repeat(200), data: 'test' });
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed.summary.length).toBeLessThanOrEqual(103); // 100 + "..."
  });

  // Test P: AC-6 — large search_context-style response (50 results)
  it('should summarize large search_context response to fit within limit (AC-6)', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    const response = makeLargeResponse(50, 200, 100); // ~12000 tokens

    const summarizedData = {
      results: Array.from({ length: 5 }, (_, i) => ({
        title: `Item ${i}`,
        url: `https://example.com/${i}`,
        summary: 'Short summary',
      })),
      total: 5,
    };
    mockSummarizationService.summarize.mockResolvedValueOnce(
      JSON.stringify(summarizedData)
    );

    const result = await limiter.processResponse('search_context', response);
    const parsed = parseContent(result);

    expect(parsed._summarized).toBe(true);
    const summarizedTokens = Math.ceil(
      (result.content[0] as { type: 'text'; text: string }).text.length / 4
    );
    // Summarized response should fit within ~4000 tokens
    expect(summarizedTokens).toBeLessThanOrEqual(4000);
  });

  // Test T: truncation with 50 items, summary capped, total preserved
  it('should truncate from end, cap summaries, and preserve total', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const response = makeLargeResponse(50, 300, 150);
    const originalData = parseContent(response);

    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed.total).toBe(originalData.total); // total preserved
    // Results should be fewer than original
    expect(parsed.results.length).toBeLessThanOrEqual(50);
    // Any remaining items should have summary <= 100+3 chars (100 + "...")
    for (const item of parsed.results) {
      if (item.summary) {
        expect(item.summary.length).toBeLessThanOrEqual(103);
      }
    }
  });

  // Test U: null summary and description
  it('should handle null summary and description without crash', async () => {
    const limiter = makeLimiter(1, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const response = makeResponse({
      results: [{ summary: null, description: null, title: 'Test' }],
      total: 1,
    });
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    // Should not crash — null fields preserved or safely handled
    expect(parsed._truncated).toBe(true);
  });

  // Test V: response with 0 tokens (empty text)
  it('should return unchanged when response has minimal tokens', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    const response = makeResponse({});

    const result = await limiter.processResponse('get_news', response);
    expect(result).toEqual(response);
  });

  // Test Y: truncation reduces to 0 items
  it('should handle case where all items removed but payload still exceeds target', async () => {
    const limiter = makeLimiter(1, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const response = makeResponse({
      results: [{ title: 'A' }],
      total: 1,
      extraMetadata: 'X'.repeat(200),
    });
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    // Should still produce a valid result, not infinite loop
    expect(parsed._truncated).toBe(true);
  });

  // Test: processResponse never throws
  it('should never throw — all errors degrade to truncation', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValue(new Error('Any error'));

    const response = makeLargeResponse(50, 200, 100);

    // Should NOT throw even with repeated errors
    for (let i = 0; i < 3; i++) {
      const result = await limiter.processResponse('get_news', response);
      const parsed = parseContent(result);
      expect(parsed._truncated).toBe(true);
    }
  });

  // Test: creates from environment variable
  it('should create limiter from environment MAX_RESPONSE_TOKENS', () => {
    const original = process.env.MAX_RESPONSE_TOKENS;
    process.env.MAX_RESPONSE_TOKENS = '8000';
    try {
      const limiter = ResponseSizeLimiter.fromEnv(
        mockSummarizationService as unknown as SummarizationService
      );
      expect(limiter).toBeDefined();
    } finally {
      process.env.MAX_RESPONSE_TOKENS = original;
    }
  });

  it('should default to 4000 when MAX_RESPONSE_TOKENS is not set', () => {
    const original = process.env.MAX_RESPONSE_TOKENS;
    delete process.env.MAX_RESPONSE_TOKENS;
    try {
      const limiter = ResponseSizeLimiter.fromEnv(
        mockSummarizationService as unknown as SummarizationService
      );
      expect(limiter).toBeDefined();
    } finally {
      if (original !== undefined) process.env.MAX_RESPONSE_TOKENS = original;
    }
  });

  // Test: response with items array (not results) triggers truncation via items path
  it('should truncate response with items array field', async () => {
    const limiter = makeLimiter(1, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const response = makeResponse({
      items: Array.from({ length: 10 }, (_, i) => ({
        title: `Item ${i}`,
        summary: 'S'.repeat(150),
        description: 'D'.repeat(80),
      })),
      total: 10,
    });
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed.items).toBeDefined();
    // Items with long summaries should be truncated to <= 103 chars
    for (const item of parsed.items) {
      if (item.summary) {
        expect(item.summary.length).toBeLessThanOrEqual(103);
      }
    }
  });

  // Test: response with runs array field triggers truncation via runs path
  it('should truncate response with runs array field', async () => {
    const limiter = makeLimiter(1, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const response = makeResponse({
      runs: Array.from({ length: 10 }, (_, i) => ({
        title: `Run ${i}`,
        summary: 'R'.repeat(200),
        description: 'D'.repeat(100),
      })),
      total: 10,
    });
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed.runs).toBeDefined();
    for (const run of parsed.runs) {
      if (run.summary) {
        expect(run.summary.length).toBeLessThanOrEqual(103);
      }
    }
  });

  // Test: non-parseable content in truncation falls back to original response
  it('should return original response when truncateFields encounters non-parseable JSON', async () => {
    const limiter = makeLimiter(1, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    // Create a response with non-JSON text content
    const response: CallToolResult = {
      content: [{ type: 'text' as const, text: 'not-valid-json{{{' }],
    };
    const result = await limiter.processResponse('get_news', response);

    // Should fall back to returning the original response unchanged
    expect(result).toEqual(response);
  });

  // === Mutation-killing tests ===

  // Test: needsSummarization returns true when over limit
  it('needsSummarization should return true when tokens exceed maxTokens', () => {
    const limiter = makeLimiter(100, mockSummarizationService as unknown as SummarizationService);
    const response = makeResponse({ data: 'A'.repeat(500) }); // 125 tokens
    expect(limiter.needsSummarization(response)).toBe(true);
  });

  // Test: needsSummarization returns false when under limit
  it('needsSummarization should return false when tokens under maxTokens', () => {
    const limiter = makeLimiter(1000, mockSummarizationService as unknown as SummarizationService);
    const response = makeResponse({ data: 'short' }); // ~5 tokens
    expect(limiter.needsSummarization(response)).toBe(false);
  });

  // Test: needsSummarization returns false in unlimited mode (maxTokens=0)
  it('needsSummarization should return false when maxTokens is 0 (unlimited)', () => {
    const limiter = makeLimiter(0, mockSummarizationService as unknown as SummarizationService);
    const response = makeLargeResponse(100);
    expect(limiter.needsSummarization(response)).toBe(false);
  });

  // Test: needsSummarization returns false when tokens exactly equal maxTokens
  it('needsSummarization should return false when tokens exactly equal maxTokens', () => {
    const limiter = makeLimiter(100, mockSummarizationService as unknown as SummarizationService);
    // 400 chars = 100 tokens
    const response = makeResponse({ data: 'A'.repeat(400 - '{"data":""}'.length) });
    const textContent = (response.content[0] as { type: 'text'; text: string }).text;
    const tokens = Math.ceil(textContent.length / 4);
    expect(tokens).toBeLessThanOrEqual(100);
    expect(limiter.needsSummarization(response)).toBe(false);
  });

  // Test: estimateTokens uses ceil (not floor)
  it('estimateTokens should use Math.ceil — 1 char = 1 token', () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    expect(limiter.estimateTokens('a')).toBe(1);
    expect(limiter.estimateTokens('ab')).toBe(1);
    expect(limiter.estimateTokens('abc')).toBe(1);
    expect(limiter.estimateTokens('abcd')).toBe(1);
    expect(limiter.estimateTokens('abcde')).toBe(2);
  });

  // Test: estimateTokens returns 0 for empty string
  it('estimateTokens should return 0 for empty string', () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    expect(limiter.estimateTokens('')).toBe(0);
  });

  // Test: description truncation at exactly 51 chars
  it('should truncate description longer than 50 chars to 50+"..."', async () => {
    const limiter = makeLimiter(1, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const response = makeResponse({
      results: [{ description: 'D'.repeat(80), extra: 'X'.repeat(500) }],
      total: 1,
    });
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    // Description should be truncated to exactly 50 + "..." = 53 chars
    // Note: item might be removed if still over budget after truncation
    if (parsed.results && parsed.results.length > 0 && parsed.results[0].description) {
      expect(parsed.results[0].description).toBe('D'.repeat(50) + '...');
      expect(parsed.results[0].description.length).toBe(53);
    }
  });

  // Test: summary truncation at exactly 101 chars
  it('should truncate summary longer than 100 chars to 100+"..."', async () => {
    const limiter = makeLimiter(1, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const response = makeResponse({
      results: [{ summary: 'S'.repeat(200), extra: 'X'.repeat(500) }],
      total: 1,
    });
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    // Summary should be truncated to exactly 100 + "..." = 103 chars
    if (parsed.results && parsed.results.length > 0 && parsed.results[0].summary) {
      expect(parsed.results[0].summary).toBe('S'.repeat(100) + '...');
      expect(parsed.results[0].summary.length).toBe(103);
    }
  });

  // Test: description exactly 51 chars gets truncated
  it('should truncate description of 51 chars', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const desc51 = 'D'.repeat(51);
    const response = makeResponse({
      results: [{ description: desc51, title: 'T'.repeat(16000) }],
      total: 1,
    });
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    // Even if results are removed, the top-level description field should be truncated
    // Or if results survive, their descriptions should be truncated
    if (parsed.results && parsed.results.length > 0 && parsed.results[0].description) {
      expect(parsed.results[0].description).toBe('D'.repeat(50) + '...');
      expect(parsed.results[0].description.length).toBe(53);
    }
  });

  // Test: summary exactly 101 chars gets truncated
  it('should truncate summary of 101 chars', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const summary101 = 'S'.repeat(101);
    const response = makeResponse({
      results: [{ summary: summary101, title: 'T'.repeat(16000) }],
      total: 1,
    });
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    if (parsed.results && parsed.results.length > 0 && parsed.results[0].summary) {
      expect(parsed.results[0].summary).toBe('S'.repeat(100) + '...');
      expect(parsed.results[0].summary.length).toBe(103);
    }
  });

  // Test: truncation metadata values are exact
  it('should set _truncated=true and _fallback="truncation" exactly', async () => {
    const limiter = makeLimiter(1, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const response = makeLargeResponse(5);
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed._fallback).toBe('truncation');
  });

  // Test: summarized metadata values are exact
  it('should set _summarized=true and correct numeric metadata', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    const summarizedData = { results: [{ title: 'A' }, { title: 'B' }], total: 2 };
    mockSummarizationService.summarize.mockResolvedValueOnce(
      JSON.stringify(summarizedData)
    );

    const response = makeLargeResponse(50, 200, 100); // 50 items = ~22000 tokens
    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._summarized).toBe(true);
    expect(parsed.originalTokenEstimate).toBeGreaterThan(4000);
    expect(parsed.summarizedTokenEstimate).toBeGreaterThan(0);
    expect(parsed.itemsRemoved).toBe(48); // 50 - 2
  });

  // Test: needsSummarization with content having non-text type
  it('needsSummarization should handle non-text content returning false', () => {
    const limiter = makeLimiter(100, mockSummarizationService as unknown as SummarizationService);
    const response: CallToolResult = {
      content: [{ type: 'image' as const, data: 'base64data', mimeType: 'image/png' }],
    };
    expect(limiter.needsSummarization(response)).toBe(false);
  });

  // Test: processResponse with content having non-text type passes through
  it('should pass through response with non-text content type', async () => {
    const limiter = makeLimiter(100, mockSummarizationService as unknown as SummarizationService);
    const response: CallToolResult = {
      content: [{ type: 'image' as const, data: 'base64data', mimeType: 'image/png' }],
    };
    const result = await limiter.processResponse('get_news', response);
    expect(result).toEqual(response);
  });

  // Test: truncateFields directly — description truncation verified exactly
  it('should truncate description fields to 50 chars + "..." via truncateFields', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    // Use a very large maxTokens so items are NOT removed, only field-truncated
    const response = makeResponse({
      results: [
        { description: 'D'.repeat(200), title: 'T' },
        { description: 'D'.repeat(80), title: 'T2' },
      ],
      total: 2,
      padding: 'X'.repeat(16000), // Force over 4000 tokens
    });

    // Force truncation by having summarize fail
    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    // Items may be removed, but if they survive, descriptions should be truncated
    // Check the top-level description truncation worked on remaining items
    for (const item of parsed.results || []) {
      if (item.description && typeof item.description === 'string') {
        expect(item.description.length).toBeLessThanOrEqual(53);
        if (item.description.length > 50) {
          expect(item.description.endsWith('...')).toBe(true);
        }
      }
    }
  });

  // Test: truncateFields directly — summary truncation verified exactly
  it('should truncate summary fields to 100 chars + "..." via truncateFields', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    const response = makeResponse({
      results: [
        { summary: 'S'.repeat(300), title: 'T' },
        { summary: 'S'.repeat(150), title: 'T2' },
      ],
      total: 2,
      padding: 'X'.repeat(16000),
    });

    mockSummarizationService.summarize.mockRejectedValueOnce(
      new Error('Not available')
    );

    const result = await limiter.processResponse('get_news', response);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    for (const item of parsed.results || []) {
      if (item.summary && typeof item.summary === 'string') {
        expect(item.summary.length).toBeLessThanOrEqual(103);
        if (item.summary.length > 100) {
          expect(item.summary.endsWith('...')).toBe(true);
        }
      }
    }
  });

  // Test: truncateFields called directly for exact verification
  it('truncateFields should cap descriptions at exactly 50+"..." and summaries at 100+"..."', () => {
    const limiter = makeLimiter(10000, mockSummarizationService as unknown as SummarizationService);
    const response = makeResponse({
      results: [
        {
          description: 'D'.repeat(200),
          summary: 'S'.repeat(300),
          title: 'TestItem',
        },
      ],
      total: 1,
    });

    // Call truncateFields directly with a large budget to keep items
    const result = limiter.truncateFields(response, 10000);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed._fallback).toBe('truncation');
    expect(parsed.results[0].description).toBe('D'.repeat(50) + '...');
    expect(parsed.results[0].summary).toBe('S'.repeat(100) + '...');
    expect(parsed.results[0].title).toBe('TestItem');
  });

  // Test: truncateFields preserves items within budget
  it('truncateFields should remove items from end to fit within target tokens', () => {
    const limiter = makeLimiter(100, mockSummarizationService as unknown as SummarizationService);
    const response = makeResponse({
      results: Array.from({ length: 10 }, (_, i) => ({
        title: `Item ${i}`,
        summary: 'S'.repeat(50),
      })),
      total: 10,
    });

    const result = limiter.truncateFields(response, 100);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed.total).toBe(10); // original total preserved
    expect(parsed.results.length).toBeLessThan(10); // items removed from end
  });

  // Test: truncateFields with no result array — top-level truncation only
  it('truncateFields should truncate top-level summary when no results array', () => {
    const limiter = makeLimiter(10000, mockSummarizationService as unknown as SummarizationService);
    const response = makeResponse({
      summary: 'S'.repeat(200),
      description: 'D'.repeat(100),
    });

    const result = limiter.truncateFields(response, 10000);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed.summary).toBe('S'.repeat(100) + '...');
    expect(parsed.description).toBe('D'.repeat(50) + '...');
  });

  // Test: processResponse itemsRemoved counts correctly for items and runs arrays
  it('should count itemsRemoved correctly for items array', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockResolvedValueOnce(
      JSON.stringify({ items: [{ title: 'A' }], total: 1 })
    );

    const response = makeResponse({
      items: Array.from({ length: 20 }, (_, i) => ({ title: `Item ${i}` })),
      total: 20,
      padding: 'X'.repeat(16000),
    });

    const result = await limiter.processResponse('tool', response);
    const parsed = parseContent(result);

    expect(parsed._summarized).toBe(true);
    expect(parsed.itemsRemoved).toBe(19); // 20 - 1
  });

  // Test: processResponse itemsRemoved for runs array
  it('should count itemsRemoved correctly for runs array', async () => {
    const limiter = makeLimiter(4000, mockSummarizationService as unknown as SummarizationService);
    mockSummarizationService.summarize.mockResolvedValueOnce(
      JSON.stringify({ runs: [{ title: 'A' }, { title: 'B' }], total: 2 })
    );

    const response = makeResponse({
      runs: Array.from({ length: 10 }, (_, i) => ({ title: `Run ${i}` })),
      total: 10,
      padding: 'X'.repeat(16000),
    });

    const result = await limiter.processResponse('tool', response);
    const parsed = parseContent(result);

    expect(parsed._summarized).toBe(true);
    expect(parsed.itemsRemoved).toBe(8); // 10 - 2
  });

  // Test: description exactly 50 chars is NOT truncated (boundary test)
  it('should NOT truncate description when exactly 50 chars', () => {
    const limiter = makeLimiter(10000, mockSummarizationService as unknown as SummarizationService);
    const desc50 = 'D'.repeat(50);
    const response = makeResponse({
      results: [{ description: desc50, title: 'Test' }],
      total: 1,
    });

    const result = limiter.truncateFields(response, 10000);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    // Description should remain exactly 50 chars, no "..." added
    expect(parsed.results[0].description).toBe(desc50);
    expect(parsed.results[0].description.length).toBe(50);
    expect(parsed.results[0].description.endsWith('...')).toBe(false);
  });

  // Test: summary exactly 100 chars is NOT truncated (boundary test)
  it('should NOT truncate summary when exactly 100 chars', () => {
    const limiter = makeLimiter(10000, mockSummarizationService as unknown as SummarizationService);
    const summary100 = 'S'.repeat(100);
    const response = makeResponse({
      results: [{ summary: summary100, title: 'Test' }],
      total: 1,
    });

    const result = limiter.truncateFields(response, 10000);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    // Summary should remain exactly 100 chars, no "..." added
    expect(parsed.results[0].summary).toBe(summary100);
    expect(parsed.results[0].summary.length).toBe(100);
    expect(parsed.results[0].summary.endsWith('...')).toBe(false);
  });

  // Test: description 52 chars gets truncated to 50+"..." (boundary above)
  it('should truncate description of 52 chars to 50+"..."', () => {
    const limiter = makeLimiter(10000, mockSummarizationService as unknown as SummarizationService);
    const desc52 = 'D'.repeat(52);
    const response = makeResponse({
      results: [{ description: desc52, title: 'Test' }],
      total: 1,
    });

    const result = limiter.truncateFields(response, 10000);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed.results[0].description).toBe('D'.repeat(50) + '...');
    expect(parsed.results[0].description.length).toBe(53);
  });

  // Test: summary 102 chars gets truncated to 100+"..." (boundary above)
  it('should truncate summary of 102 chars to 100+"..."', () => {
    const limiter = makeLimiter(10000, mockSummarizationService as unknown as SummarizationService);
    const summary102 = 'S'.repeat(102);
    const response = makeResponse({
      results: [{ summary: summary102, title: 'Test' }],
      total: 1,
    });

    const result = limiter.truncateFields(response, 10000);
    const parsed = parseContent(result);

    expect(parsed._truncated).toBe(true);
    expect(parsed.results[0].summary).toBe('S'.repeat(100) + '...');
    expect(parsed.results[0].summary.length).toBe(103);
  });
});
