import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RetryPolicy } from './retry-policy.js';
import { createLogger } from '../logger/index.js';
import pino from 'pino';

describe('RetryPolicy', () => {
  let logger: pino.Logger;

  beforeEach(() => {
    logger = createLogger({ level: 'silent' });
  });

  // Happy path
  describe('execute', () => {
    it('should return result on first successful attempt', async () => {
      const policy = new RetryPolicy(3, 1, logger);
      const fn = vi.fn().mockResolvedValue('success');

      const result = await policy.execute(fn);

      expect(result).toBe('success');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    // Error: B1 — exponential backoff 1s, 4s, 16s
    it('should retry with exponential backoff (factor 4) and throw after exhausting retries', async () => {
      const policy = new RetryPolicy(3, 1000, logger);
      const error = new Error('fetch failed');
      const fn = vi.fn().mockRejectedValue(error);
      const sleepSpy = vi.spyOn(policy as any, 'sleep').mockResolvedValue(undefined);

      await expect(policy.execute(fn)).rejects.toThrow('fetch failed');

      // 1 initial + 3 retries = 4 total calls
      expect(fn).toHaveBeenCalledTimes(4);

      // Verify backoff delays: 1000 * 4^0 = 1000, 1000 * 4^1 = 4000, 1000 * 4^2 = 16000
      expect(sleepSpy).toHaveBeenCalledTimes(3);
      expect(sleepSpy).toHaveBeenNthCalledWith(1, 1000);
      expect(sleepSpy).toHaveBeenNthCalledWith(2, 4000);
      expect(sleepSpy).toHaveBeenNthCalledWith(3, 16000);
    });

    // Error: E1 — fn succeeds on 2nd attempt
    it('should return result when fn succeeds on retry', async () => {
      const policy = new RetryPolicy(3, 1, logger);
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('fail'))
        .mockResolvedValueOnce('recovered');
      vi.spyOn(policy as any, 'sleep').mockResolvedValue(undefined);

      const result = await policy.execute(fn);

      expect(result).toBe('recovered');
      expect(fn).toHaveBeenCalledTimes(2);
    });

    // Boundary: C2 — maxRetries=0
    it('should call fn once and throw on failure when maxRetries=0', async () => {
      const policy = new RetryPolicy(0, 1000, logger);
      const fn = vi.fn().mockRejectedValue(new Error('no retries'));

      await expect(policy.execute(fn)).rejects.toThrow('no retries');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should log warning with correct attempt number and delay on retry', async () => {
      const logSpy = vi.spyOn(logger, 'warn');
      const policy = new RetryPolicy(2, 100, logger);
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('fail-1'))
        .mockResolvedValueOnce('ok');
      vi.spyOn(policy as any, 'sleep').mockResolvedValue(undefined);

      await policy.execute(fn);

      expect(logSpy).toHaveBeenCalledWith(
        expect.objectContaining({ attempt: 1, maxRetries: 2, delayMs: 100 }),
        expect.stringContaining('Retry attempt 1/2')
      );
    });

    it('should throw the last error, not earlier ones', async () => {
      const policy = new RetryPolicy(2, 1, logger);
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('error-1'))
        .mockRejectedValueOnce(new Error('error-2'))
        .mockRejectedValueOnce(new Error('error-3'));
      vi.spyOn(policy as any, 'sleep').mockResolvedValue(undefined);

      await expect(policy.execute(fn)).rejects.toThrow('error-3');
    });
  });
});
