/**
 * Additional coverage tests for ai-browser-adapter.ts
 * Focuses on error handling, retry logic, extractWithGoal, and parseGoalResponse
 * These tests complement the existing ai-browser-adapter.test.ts
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SourceConfig } from '../types.js';

// Mock playwright
const mockLaunch = vi.fn();
const mockNewContext = vi.fn();
const mockNewPage = vi.fn();
const mockGoto = vi.fn();
const mockWaitForSelector = vi.fn();
const mockWaitForTimeout = vi.fn();
const mockEvaluate = vi.fn();
const mockContextClose = vi.fn();
const mockClose = vi.fn();

vi.mock('playwright', () => ({
  chromium: {
    launch: () => mockLaunch(),
  },
}));

const createMockBrowser = () => ({
  close: mockClose,
  newContext: mockNewContext,
});

const createMockContext = () => ({
  newPage: mockNewPage,
  close: mockContextClose,
});

const createMockPage = () => ({
  goto: mockGoto,
  waitForSelector: mockWaitForSelector,
  waitForTimeout: mockWaitForTimeout,
  evaluate: mockEvaluate,
  context: () => ({ close: mockContextClose }),
});

describe('AIBrowserAdapter — coverage supplement', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let AIBrowserAdapter: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let adapter: any;
  const originalFetch = global.fetch;
  const mockFetch = vi.fn();

  beforeEach(async () => {
    vi.clearAllMocks();

    mockLaunch.mockResolvedValue(createMockBrowser());
    mockNewContext.mockResolvedValue(createMockContext());
    mockNewPage.mockResolvedValue(createMockPage());
    mockGoto.mockResolvedValue(undefined);
    mockWaitForSelector.mockResolvedValue(undefined);
    mockWaitForTimeout.mockResolvedValue(undefined);
    mockEvaluate.mockResolvedValue('Test content');
    mockContextClose.mockResolvedValue(undefined);
    mockClose.mockResolvedValue(undefined);

    global.fetch = mockFetch;

    const module = await import('../ai-browser-adapter.js');
    AIBrowserAdapter = module.AIBrowserAdapter;
    adapter = new AIBrowserAdapter('test-api-key', 'coverage-test');
  });

  afterEach(async () => {
    if (adapter) {
      try {
        await adapter.close();
      } catch {
        // Ignore
      }
    }
    global.fetch = originalFetch;
  });

  // ==============================
  // callMiniMaxAPI error paths
  // ==============================

  it('should throw on HTTP error (500) and retry with backoff', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => 'Internal Server Error',
    });
    // Mock sleep to be instant
    adapter.sleep = vi.fn().mockResolvedValue(undefined);

    await expect(adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'https://example.com' }, createdAt: new Date(),
    })).rejects.toThrow('MiniMax API error: 500');

    // 3 retries (MAX_RETRIES)
    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(adapter.sleep).toHaveBeenCalledTimes(2); // sleep between retries
  });

  it('should throw on 401 unauthorized', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 401,
      text: async () => 'Unauthorized',
    });
    adapter.sleep = vi.fn().mockResolvedValue(undefined);

    await expect(adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'https://example.com' }, createdAt: new Date(),
    })).rejects.toThrow('MiniMax API error: 401');
  });

  it('should throw when API returns error in response body', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ error: { message: 'Rate exceeded', code: '429' } }),
    });
    adapter.sleep = vi.fn().mockResolvedValue(undefined);

    await expect(adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'https://example.com' }, createdAt: new Date(),
    })).rejects.toThrow('MiniMax API error: Rate exceeded');
  });

  it('should throw when choices array is empty', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({ choices: [] }),
    });
    adapter.sleep = vi.fn().mockResolvedValue(undefined);

    await expect(adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'https://example.com' }, createdAt: new Date(),
    })).rejects.toThrow('MiniMax API returned no choices');
  });

  it('should retry and succeed on transient 429 error', async () => {
    let callCount = 0;
    mockFetch.mockImplementation(async () => {
      callCount++;
      if (callCount === 1) {
        return { ok: false, status: 429, text: async () => 'Rate limited' };
      }
      return {
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: JSON.stringify([{
                title: 'Retry Success', url: 'https://example.com/r', summary: 'Works',
              }]),
            },
          }],
        }),
      };
    });
    adapter.sleep = vi.fn().mockResolvedValue(undefined);

    const result = await adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'https://example.com' }, createdAt: new Date(),
    });

    expect(callCount).toBe(2);
    expect(result.length).toBe(1);
    expect(result[0].title).toBe('Retry Success');
  });

  it('should throw on invalid JSON response', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'this is not valid json at all' } }],
      }),
    });
    adapter.sleep = vi.fn().mockResolvedValue(undefined);

    await expect(adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'https://example.com' }, createdAt: new Date(),
    })).rejects.toThrow();
  });

  it('should throw on network error and retry', async () => {
    mockFetch.mockRejectedValue(new Error('Network error'));
    adapter.sleep = vi.fn().mockResolvedValue(undefined);

    await expect(adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'https://example.com' }, createdAt: new Date(),
    })).rejects.toThrow('Network error');

    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  // ==============================
  // parseAIResponse edge cases
  // ==============================

  it('should parse response with markdown code block wrapping', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: '```json\n[{"title":"T","url":"https://example.com/a","summary":"S"}]\n```',
          },
        }],
      }),
    });

    const result = await adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'https://example.com' }, createdAt: new Date(),
    });

    expect(result.length).toBe(1);
    expect(result[0].title).toBe('T');
  });

  it('should parse response with surrounding text and JSON array', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: 'Here are the articles:\n[{"title":"Found","url":"https://example.com/f","summary":"S"}]\nEnd of list.',
          },
        }],
      }),
    });

    const result = await adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'https://example.com' }, createdAt: new Date(),
    });

    expect(result.length).toBe(1);
    expect(result[0].title).toBe('Found');
  });

  // ==============================
  // extractContent edge cases
  // ==============================

  it('should truncate content exceeding MAX_CONTENT_LENGTH', async () => {
    const longContent = 'x'.repeat(35000);
    mockEvaluate.mockResolvedValue(longContent);
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify([{
              title: 'Long', url: 'https://example.com/long', summary: 'S',
            }]),
          },
        }],
      }),
    });

    const result = await adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'https://example.com' }, createdAt: new Date(),
    });

    expect(result.length).toBe(1);
  });

  // ==============================
  // extractWithGoal method
  // ==============================

  describe('extractWithGoal', () => {
    it('should extract data using goal-based extraction', async () => {
      mockEvaluate.mockResolvedValue('Product: Widget A, Price: $9.99\nProduct: Widget B, Price: $19.99');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: JSON.stringify([
                { name: 'Widget A', price: '$9.99' },
                { name: 'Widget B', price: '$19.99' },
              ]),
            },
          }],
        }),
      });

      const result = await adapter.extractWithGoal(
        'extract all product names and prices',
        'https://example.com/products'
      );

      expect(result).toHaveLength(2);
      expect(result[0].name).toBe('Widget A');
      expect(result[1].name).toBe('Widget B');
    });

    it('should use waitForSelector when provided', async () => {
      mockEvaluate.mockResolvedValue('Content');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '[]' } }],
        }),
      });

      await adapter.extractWithGoal(
        'extract data',
        'https://example.com',
        '.product-list'
      );

      expect(mockWaitForSelector).toHaveBeenCalledWith('.product-list', { timeout: 10000 });
    });

    it('should return empty array when AI returns invalid JSON', async () => {
      mockEvaluate.mockResolvedValue('Content');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: 'not valid json' } }],
        }),
      });

      const result = await adapter.extractWithGoal('extract data', 'https://example.com');
      expect(result).toEqual([]);
    });

    it('should handle markdown code block in goal response', async () => {
      mockEvaluate.mockResolvedValue('Content');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: '```json\n[{"name":"Widget","price":"$5"}]\n```',
            },
          }],
        }),
      });

      const result = await adapter.extractWithGoal('extract data', 'https://example.com');
      expect(result).toHaveLength(1);
      expect(result[0].name).toBe('Widget');
    });

    it('should throw when URL fails to navigate', async () => {
      mockGoto.mockRejectedValue(new Error('Navigation failed'));

      await expect(
        adapter.extractWithGoal('extract data', 'https://example.com')
      ).rejects.toThrow('Navigation failed');
    });

    it('should fall back to waitForTimeout when waitForFunction times out', async () => {
      // Make waitForFunction throw to simulate timeout
      const originalPage = mockNewPage.mockResolvedValue({
        ...createMockPage(),
        waitForFunction: vi.fn().mockRejectedValue(new Error('timeout')),
      });
      mockNewContext.mockResolvedValue({
        newPage: originalPage,
        close: mockContextClose,
      });
      mockEvaluate.mockResolvedValue('Content');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: '[]' } }],
        }),
      });

      // Create fresh adapter to use the new mocks
      const freshAdapter = new AIBrowserAdapter('test-key', 'fresh');
      freshAdapter.sleep = vi.fn().mockResolvedValue(undefined);

      const result = await freshAdapter.extractWithGoal('extract data', 'https://example.com');
      expect(result).toEqual([]);

      await freshAdapter.close();
    });

    it('should close page context in finally block even on error', async () => {
      mockFetch.mockRejectedValue(new Error('API error'));
      adapter.sleep = vi.fn().mockResolvedValue(undefined);

      await expect(
        adapter.extractWithGoal('extract data', 'https://example.com')
      ).rejects.toThrow('API error');

      expect(mockContextClose).toHaveBeenCalled();
    });
  });

  // ==============================
  // parseGoalResponse edge cases
  // ==============================

  describe('parseGoalResponse (via extractWithGoal)', () => {
    it('should handle response with surrounding text and JSON array', async () => {
      mockEvaluate.mockResolvedValue('Content');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [{
            message: {
              content: 'Here are the results:\n[{"item":"A"}]\nDone.',
            },
          }],
        }),
      });

      const result = await adapter.extractWithGoal('extract items', 'https://example.com');
      expect(result).toHaveLength(1);
      expect(result[0].item).toBe('A');
    });

    it('should return empty array for completely non-JSON response', async () => {
      mockEvaluate.mockResolvedValue('Content');
      mockFetch.mockResolvedValue({
        ok: true,
        json: async () => ({
          choices: [{ message: { content: 'No data found on this page.' } }],
        }),
      });

      const result = await adapter.extractWithGoal('extract items', 'https://example.com');
      expect(result).toEqual([]);
    });
  });

  // ==============================
  // fetch() edge cases
  // ==============================

  it('should use default article container wait when no wait strategy configured', async () => {
    // The default path uses waitForFunction for article containers
    const mockWaitForFunction = vi.fn().mockResolvedValue(undefined);
    mockNewPage.mockResolvedValue({
      ...createMockPage(),
      waitForFunction: mockWaitForFunction,
    });
    mockEvaluate.mockResolvedValue('Content');
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify([{
              title: 'Test', url: 'https://example.com/a', summary: 'S',
            }]),
          },
        }],
      }),
    });

    const result = await adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'https://example.com' }, createdAt: new Date(),
    });

    expect(result.length).toBe(1);
    // waitForFunction was called with a function
    expect(mockWaitForFunction).toHaveBeenCalled();
  });

  it('should handle fetch with no config.config (null)', async () => {
    mockEvaluate.mockResolvedValue('Content');
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify([{
              title: 'Test', url: 'https://example.com/a', summary: 'S',
            }]),
          },
        }],
      }),
    });

    // config.config is undefined — url should default to ''
    await expect(adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: undefined, createdAt: new Date(),
    })).rejects.toThrow('AI Browser adapter: no URL configured');
  });

  it('should handle article without optional fields (author, date)', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify([{
              title: 'Minimal Article',
              url: 'https://example.com/minimal',
              // no summary, author, date
            }]),
          },
        }],
      }),
    });

    const result = await adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'https://example.com' }, createdAt: new Date(),
    });

    expect(result[0].content).toBe(''); // summary defaults to empty string
    expect(result[0].metadata.author).toBeNull();
    expect(result[0].metadata.date).toBeNull();
  });

  // ==============================
  // resolveUrl edge cases (tested indirectly)
  // ==============================

  it('should leave relative URL unchanged when base URL is invalid', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{
          message: {
            content: JSON.stringify([{
              title: 'Broken',
              url: '/relative/path',
              summary: 'S',
            }]),
          },
        }],
      }),
    });

    // Pass a malformed base URL — resolveUrl should return the url unchanged
    const result = await adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'not-a-valid-url' }, createdAt: new Date(),
    });

    expect(result[0].url).toBe('/relative/path');
  });

  // ==============================
  // close() edge cases
  // ==============================

  it('should handle close when browser was never launched', async () => {
    const freshAdapter = new AIBrowserAdapter('test-key', 'never-launched');
    // browser is null — close should be safe
    await expect(freshAdapter.close()).resolves.toBeUndefined();
  });

  // ==============================
  // buildUserPrompt (indirect coverage)
  // ==============================

  it('should pass content and baseUrl to AI prompt', async () => {
    const capturedBody: string[] = [];
    mockFetch.mockImplementation(async (_url: string, opts: any) => {
      capturedBody.push(opts.body as string);
      return {
        ok: true,
        json: async () => ({
          choices: [{
            message: { content: '[]' },
          }],
        }),
      };
    });

    await adapter.fetch({
      id: 1, name: 'test', type: 'news', enabled: true,
      config: { url: 'https://custom-base.com' }, createdAt: new Date(),
    });

    expect(capturedBody.length).toBeGreaterThan(0);
    const body = JSON.parse(capturedBody[0]);
    const userMsg = body.messages.find((m: any) => m.role === 'user');
    expect(userMsg.content).toContain('https://custom-base.com');
  });
});
