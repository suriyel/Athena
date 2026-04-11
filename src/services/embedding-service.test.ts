import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { EmbeddingUnavailableError } from '../errors/index.js';
import {
  EmbeddingService,
  DEFAULT_API_URL,
  MODEL,
  MAX_RETRIES,
  BASE_DELAY_MS,
  MAX_CHARS,
  BATCH_SIZE,
  BATCH_DELAY_MS,
} from './embedding-service.js';
import type { Logger } from 'pino';

// Security: N/A — internal service; API key validation is tested

// --- Test helpers ---

function makeLogger(): Logger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  } as unknown as Logger;
}

function makeVector(dim: number = 1024): number[] {
  return new Array(dim).fill(0.1);
}

function makeApiResponse(vectors: number[][]): object {
  return {
    data: vectors.map((v, i) => ({ embedding: v, index: i })),
    model: 'text-embedding-v3',
    usage: { prompt_tokens: 10, total_tokens: 10 },
  };
}

function makeOkResponse(vectors: number[][]): Response {
  return new Response(JSON.stringify(makeApiResponse(vectors)), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('EmbeddingService', () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('constructor', () => {
    it('should create an instance with apiKey and logger', () => {
      const svc = new EmbeddingService({
        apiKey: 'test-key',
        logger: makeLogger(),
      });
      expect(svc).toBeInstanceOf(EmbeddingService);
    });
  });

  describe('generateEmbedding', () => {
    // T1: happy path — returns 1024-dim vector
    it('should return a 1024-dimension vector for valid input', async () => {
      const vec = makeVector(1024);
      globalThis.fetch = vi.fn().mockResolvedValue(makeOkResponse([vec]));

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const result = await svc.generateEmbedding('Hello world');

      expect(result).toHaveLength(1024);
      expect(result).toEqual(vec);
    });

    // T7: request format verification
    it('should send correct headers and body format', async () => {
      const mockFetch = vi.fn().mockResolvedValue(makeOkResponse([makeVector()]));
      globalThis.fetch = mockFetch;

      const svc = new EmbeddingService({ apiKey: 'my-api-key', logger: makeLogger() });
      await svc.generateEmbedding('test text');

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [url, options] = mockFetch.mock.calls[0];
      expect(url).toContain('embeddings');
      expect(options.method).toBe('POST');
      expect(options.headers['Authorization']).toBe('Bearer my-api-key');
      expect(options.headers['Content-Type']).toBe('application/json');

      const body = JSON.parse(options.body);
      expect(body.model).toBe('text-embedding-v3');
      expect(body.input).toEqual(['test text']);
    });

    // T4: truncation of long text
    it('should truncate text longer than 32768 characters', async () => {
      const mockFetch = vi.fn().mockResolvedValue(makeOkResponse([makeVector()]));
      globalThis.fetch = mockFetch;

      const longText = 'a'.repeat(50000);
      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      await svc.generateEmbedding(longText);

      const body = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(body.input[0]).toHaveLength(32768);
    });

    // T18: boundary — 1 character text
    it('should accept and embed a single character text', async () => {
      const vec = makeVector();
      globalThis.fetch = vi.fn().mockResolvedValue(makeOkResponse([vec]));

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const result = await svc.generateEmbedding('a');

      expect(result).toHaveLength(1024);
    });

    // T8: retry on 429 then success
    it('should retry once on 429 and return vector on success', async () => {
      const vec = makeVector();
      const mockFetch = vi.fn()
        .mockResolvedValueOnce(new Response('', { status: 429 }))
        .mockResolvedValueOnce(makeOkResponse([vec]));
      globalThis.fetch = mockFetch;

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const result = await svc.generateEmbedding('test');

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(result).toEqual(vec);
    });

    // T16: boundary — 429, 429, then 200 (exactly 2 retries)
    it('should retry twice on 429 and succeed on third attempt', async () => {
      const vec = makeVector();
      const mockFetch = vi.fn()
        .mockResolvedValueOnce(new Response('', { status: 429 }))
        .mockResolvedValueOnce(new Response('', { status: 429 }))
        .mockResolvedValueOnce(makeOkResponse([vec]));
      globalThis.fetch = mockFetch;

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const result = await svc.generateEmbedding('test');

      expect(mockFetch).toHaveBeenCalledTimes(3);
      expect(result).toEqual(vec);
    });

    // T9: 429 all retries exhausted
    it('should throw EmbeddingUnavailableError after 3 failed attempts (429)', async () => {
      const mockFetch = vi.fn()
        .mockResolvedValue(new Response('', { status: 429 }));
      globalThis.fetch = mockFetch;

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });

      const error = await svc.generateEmbedding('test').catch((e) => e);
      expect(error).toBeInstanceOf(EmbeddingUnavailableError);
      expect(error.message).toMatch(/rate limit/i);

      // Initial + 2 retries = 3 calls
      expect(mockFetch).toHaveBeenCalledTimes(3);
    }, 10000);

    // T10: 500 immediate failure (no retry)
    it('should throw EmbeddingUnavailableError immediately on 500', async () => {
      const mockFetch = vi.fn()
        .mockResolvedValue(new Response('', { status: 500 }));
      globalThis.fetch = mockFetch;

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });

      await expect(svc.generateEmbedding('test'))
        .rejects.toThrow(EmbeddingUnavailableError);
      expect(mockFetch).toHaveBeenCalledTimes(1); // No retry
    });

    // T11: 503 immediate failure (no retry)
    it('should throw EmbeddingUnavailableError immediately on 503', async () => {
      const mockFetch = vi.fn()
        .mockResolvedValue(new Response('', { status: 503 }));
      globalThis.fetch = mockFetch;

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });

      await expect(svc.generateEmbedding('test'))
        .rejects.toThrow(EmbeddingUnavailableError);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    // T12: network error
    it('should throw EmbeddingUnavailableError on network error', async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });

      const error = await svc.generateEmbedding('test').catch((e) => e);
      expect(error).toBeInstanceOf(EmbeddingUnavailableError);
      expect(error.message).toMatch(/request failed/i);
    });

    // T13: 401 invalid key
    it('should throw EmbeddingUnavailableError on 401', async () => {
      globalThis.fetch = vi.fn()
        .mockResolvedValue(new Response('', { status: 401 }));

      const svc = new EmbeddingService({ apiKey: 'bad-key', logger: makeLogger() });

      await expect(svc.generateEmbedding('test'))
        .rejects.toThrow(EmbeddingUnavailableError);
    });

    // T15: empty API key
    it('should throw EmbeddingUnavailableError when apiKey is empty', async () => {
      const svc = new EmbeddingService({ apiKey: '', logger: makeLogger() });

      await expect(svc.generateEmbedding('test'))
        .rejects.toThrow(EmbeddingUnavailableError);
      await expect(svc.generateEmbedding('test'))
        .rejects.toThrow(/API key not configured/i);
    });

    // T20: malformed response (no data field)
    it('should throw on malformed API response without data field', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ model: 'test' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });

      await expect(svc.generateEmbedding('test'))
        .rejects.toThrow(EmbeddingUnavailableError);
    });
  });

  describe('generateBatchEmbeddings', () => {
    // T2: happy path — 3 texts in single API call
    it('should return 3 vectors for 3 input texts', async () => {
      const vecs = [makeVector(), makeVector(), makeVector()];
      globalThis.fetch = vi.fn().mockResolvedValue(makeOkResponse(vecs));

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const result = await svc.generateBatchEmbeddings(['a', 'b', 'c']);

      expect(result).toHaveLength(3);
      expect(result[0]).toHaveLength(1024);
      expect(result[1]).toHaveLength(1024);
      expect(result[2]).toHaveLength(1024);
    });

    // T5: exactly 25 texts = 1 API call
    it('should make exactly 1 API call for 25 texts', async () => {
      const vecs = Array.from({ length: 25 }, () => makeVector());
      const mockFetch = vi.fn().mockResolvedValue(makeOkResponse(vecs));
      globalThis.fetch = mockFetch;

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const texts = Array.from({ length: 25 }, (_, i) => `text ${i}`);
      const result = await svc.generateBatchEmbeddings(texts);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(result).toHaveLength(25);
    });

    // T6: 26 texts = 2 API calls
    it('should make 2 API calls for 26 texts with delay between them', async () => {
      const vecs25 = Array.from({ length: 25 }, () => makeVector());
      const vecs1 = [makeVector()];
      const mockFetch = vi.fn()
        .mockResolvedValueOnce(makeOkResponse(vecs25))
        .mockResolvedValueOnce(makeOkResponse(vecs1));
      globalThis.fetch = mockFetch;

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const texts = Array.from({ length: 26 }, (_, i) => `text ${i}`);
      const result = await svc.generateBatchEmbeddings(texts);

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(result).toHaveLength(26);
    });

    // T17: boundary — 1 text = 1 API call, no delay
    it('should make 1 API call for 1 text without delay', async () => {
      const mockFetch = vi.fn().mockResolvedValue(makeOkResponse([makeVector()]));
      globalThis.fetch = mockFetch;

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const result = await svc.generateBatchEmbeddings(['single']);

      expect(mockFetch).toHaveBeenCalledTimes(1);
      expect(result).toHaveLength(1);
    });

    // T19: partial batch failure — second chunk fails
    it('should throw when second chunk fails, not returning partial results', async () => {
      const vecs25 = Array.from({ length: 25 }, () => makeVector());
      const mockFetch = vi.fn()
        .mockResolvedValueOnce(makeOkResponse(vecs25))
        .mockResolvedValueOnce(new Response('', { status: 500 }));
      globalThis.fetch = mockFetch;

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const texts = Array.from({ length: 26 }, (_, i) => `text ${i}`);

      await expect(svc.generateBatchEmbeddings(texts))
        .rejects.toThrow(EmbeddingUnavailableError);
    });
  });

  describe('isAvailable', () => {
    // T3: happy path — returns true
    it('should return true when API is responsive', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(makeOkResponse([makeVector()]));

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const available = await svc.isAvailable();

      expect(available).toBe(true);
    });

    // T14: returns false when API unavailable
    it('should return false when API is unavailable (does not throw)', async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const available = await svc.isAvailable();

      expect(available).toBe(false);
    });
  });

  describe('constants verification', () => {
    it('should have correct constant values', () => {
      expect(DEFAULT_API_URL).toBe('https://dashscope.aliyuncs.com/compatible-mode/v1/embeddings');
      expect(MODEL).toBe('text-embedding-v3');
      expect(MAX_RETRIES).toBe(2);
      expect(BASE_DELAY_MS).toBe(1000);
      expect(MAX_CHARS).toBe(32768);
      expect(BATCH_SIZE).toBe(25);
      expect(BATCH_DELAY_MS).toBe(100);
    });
  });

  describe('response index ordering', () => {
    // Mutation kill: verify data is sorted by index (a.index - b.index, not +)
    it('should sort response data by index to match input order', async () => {
      // API returns embeddings out of order
      const response = {
        data: [
          { embedding: [0.2, 0.2], index: 1 },
          { embedding: [0.1, 0.1], index: 0 },
          { embedding: [0.3, 0.3], index: 2 },
        ],
        model: 'test',
        usage: {},
      };
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify(response), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const result = await svc.generateBatchEmbeddings(['a', 'b', 'c']);

      // Must be in index order: index 0 first, then 1, then 2
      expect(result[0]).toEqual([0.1, 0.1]);
      expect(result[1]).toEqual([0.2, 0.2]);
      expect(result[2]).toEqual([0.3, 0.3]);
    });
  });

  describe('malformed response handling', () => {
    // Mutation kill: verify both !json.data and !Array.isArray are checked
    it('should throw when data is not an array', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ data: 'not-array' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      await expect(svc.generateEmbedding('test'))
        .rejects.toThrow(EmbeddingUnavailableError);
    });

    it('should throw when data is null', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ data: null }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
      );

      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      await expect(svc.generateEmbedding('test'))
        .rejects.toThrow(EmbeddingUnavailableError);
    });
  });

  describe('batch truncation', () => {
    // Mutation kill: verify batch texts are truncated
    it('should truncate each text in batch to MAX_CHARS', async () => {
      const mockFetch = vi.fn().mockResolvedValue(makeOkResponse([makeVector(), makeVector()]));
      globalThis.fetch = mockFetch;

      const longText1 = 'x'.repeat(50000);
      const longText2 = 'y'.repeat(40000);
      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      await svc.generateBatchEmbeddings([longText1, longText2]);

      const body = JSON.parse(mockFetch.mock.calls[0][1].body);
      expect(body.input[0]).toHaveLength(32768);
      expect(body.input[1]).toHaveLength(32768);
    });
  });

  describe('5xx status range', () => {
    // Mutation kill: verify >= 500 (not > 500 or == 500)
    it('should throw on status 500 (lower bound of 5xx)', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(new Response('', { status: 500 }));
      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      await expect(svc.generateEmbedding('test')).rejects.toThrow(EmbeddingUnavailableError);
    });

    it('should throw on status 599 (upper bound of 5xx)', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(new Response('', { status: 599 }));
      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      await expect(svc.generateEmbedding('test')).rejects.toThrow(EmbeddingUnavailableError);
    });

    it('should NOT throw 5xx error on status 499', async () => {
      // 499 is not 5xx, should be handled as "other 4xx"
      globalThis.fetch = vi.fn().mockResolvedValue(new Response('', { status: 499 }));
      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      // Should still throw (as 4xx client error), but NOT as "service error"
      const err = await svc.generateEmbedding('test').catch((e) => e);
      expect(err).toBeInstanceOf(EmbeddingUnavailableError);
      expect(err.message).toContain('API error');
      expect(err.message).not.toContain('service error');
    });
  });

  describe('error message verification', () => {
    // Mutation kill: verify specific error messages for each failure type
    it('should include "service error" in 5xx error message', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(new Response('', { status: 502 }));
      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const err = await svc.generateEmbedding('test').catch((e) => e);
      expect(err.message).toContain('service error');
      expect(err.message).toContain('502');
    });

    it('should include "API error" in non-429 4xx error message', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(new Response('', { status: 403 }));
      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const err = await svc.generateEmbedding('test').catch((e) => e);
      expect(err.message).toContain('API error');
      expect(err.message).toContain('403');
    });

    it('should include "malformed" in bad response error message', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(
        new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })
      );
      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      const err = await svc.generateEmbedding('test').catch((e) => e);
      expect(err.message).toContain('malformed');
    });
  });

  describe('logger calls verification', () => {
    // Mutation kill: verify logger.warn is called on retry and logger.error on failure
    it('should log warning on 429 retry with attempt and delay info', async () => {
      const vec = makeVector();
      globalThis.fetch = vi.fn()
        .mockResolvedValueOnce(new Response('', { status: 429 }))
        .mockResolvedValueOnce(makeOkResponse([vec]));

      const logger = makeLogger();
      const svc = new EmbeddingService({ apiKey: 'test-key', logger });
      await svc.generateEmbedding('test');

      expect(logger.warn).toHaveBeenCalled();
      const warnArgs = (logger.warn as any).mock.calls[0];
      expect(warnArgs[0]).toHaveProperty('attempt');
      expect(warnArgs[0]).toHaveProperty('delayMs');
    });

    it('should log error on 5xx with status info', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(new Response('', { status: 500 }));

      const logger = makeLogger();
      const svc = new EmbeddingService({ apiKey: 'test-key', logger });
      await svc.generateEmbedding('test').catch(() => {});

      expect(logger.error).toHaveBeenCalled();
      const errorArgs = (logger.error as any).mock.calls[0];
      expect(errorArgs[0]).toHaveProperty('status', 500);
    });

    it('should log error on network failure with error info', async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('timeout'));

      const logger = makeLogger();
      const svc = new EmbeddingService({ apiKey: 'test-key', logger });
      await svc.generateEmbedding('test').catch(() => {});

      expect(logger.error).toHaveBeenCalled();
      const errorArgs = (logger.error as any).mock.calls[0];
      expect(errorArgs[0]).toHaveProperty('error');
    });

    it('should log warning in isAvailable when service is down', async () => {
      globalThis.fetch = vi.fn().mockRejectedValue(new Error('down'));

      const logger = makeLogger();
      const svc = new EmbeddingService({ apiKey: 'test-key', logger });
      await svc.isAvailable();

      expect(logger.warn).toHaveBeenCalledWith('Embedding service unavailable');
    });
  });

  describe('retry delay calculation', () => {
    // Mutation kill: verify exponential backoff (1s, 2s), not (1s/1, 1s*1)
    it('should use exponential backoff: 1s for first retry, 2s for second', async () => {
      const mockFetch = vi.fn()
        .mockResolvedValueOnce(new Response('', { status: 429 }))
        .mockResolvedValueOnce(new Response('', { status: 429 }))
        .mockResolvedValueOnce(makeOkResponse([makeVector()]));
      globalThis.fetch = mockFetch;

      const logger = makeLogger();
      const svc = new EmbeddingService({ apiKey: 'test-key', logger });

      const start = Date.now();
      await svc.generateEmbedding('test');
      const elapsed = Date.now() - start;

      // 1s + 2s = 3s total delay (with some tolerance)
      expect(elapsed).toBeGreaterThanOrEqual(2800);
      expect(elapsed).toBeLessThan(4000);

      // Verify warn calls had increasing delay values
      const warnCalls = (logger.warn as any).mock.calls.filter(
        (c: any[]) => typeof c[0] === 'object' && 'delayMs' in c[0]
      );
      expect(warnCalls).toHaveLength(2);
      expect(warnCalls[0][0].delayMs).toBe(1000); // BASE_DELAY_MS * 2^0
      expect(warnCalls[1][0].delayMs).toBe(2000); // BASE_DELAY_MS * 2^1
    }, 10000);
  });

  describe('batch delay behavior', () => {
    // Mutation kill: verify delay only between chunks, not before first
    it('should not delay before first chunk', async () => {
      const mockFetch = vi.fn().mockResolvedValue(makeOkResponse([makeVector()]));
      globalThis.fetch = mockFetch;

      const start = Date.now();
      const svc = new EmbeddingService({ apiKey: 'test-key', logger: makeLogger() });
      await svc.generateBatchEmbeddings(['single']);
      const elapsed = Date.now() - start;

      // Should complete almost instantly (no 100ms delay)
      expect(elapsed).toBeLessThan(50);
    });
  });

  // [integration] feature #7 — uses real DashScope API
  describe('real DashScope API', () => {
    it('should generate a real embedding from DashScope API', async () => {
      const apiKey = process.env.DASHSCOPE_API_KEY;
      if (!apiKey) {
        console.log('[integration] skipped — DASHSCOPE_API_KEY not set');
        return;
      }

      const { createLogger } = await import('../logger/index.js');
      const svc = new EmbeddingService({
        apiKey,
        logger: createLogger({ level: 'warn' }),
      });

      const result = await svc.generateEmbedding('Hello world');

      expect(result).toBeDefined();
      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBeGreaterThan(0);
      // Each element should be a number
      expect(typeof result[0]).toBe('number');
    });
  });
});
