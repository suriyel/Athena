import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { CronScheduler } from './cron-scheduler.js';
import { createLogger } from '../logger/index.js';
import pino from 'pino';
import cron from 'node-cron';

vi.mock('node-cron', () => ({
  default: {
    validate: vi.fn(),
    schedule: vi.fn(),
  },
}));

describe('CronScheduler', () => {
  let logger: pino.Logger;

  beforeEach(() => {
    logger = createLogger({ level: 'silent' });
    vi.clearAllMocks();
  });

  // Happy path: A3 — registers cron job with correct expression
  describe('start', () => {
    it('should register a cron job with the given schedule expression', () => {
      const mockJob = { stop: vi.fn() };
      vi.mocked(cron.validate).mockReturnValue(true);
      vi.mocked(cron.schedule).mockReturnValue(mockJob as any);

      const callback = vi.fn();
      const scheduler = new CronScheduler('0 2 * * *', callback, logger);
      scheduler.start();

      expect(cron.validate).toHaveBeenCalledWith('0 2 * * *');
      expect(cron.schedule).toHaveBeenCalledWith('0 2 * * *', expect.any(Function));
    });

    it('should invoke callback when cron job fires', async () => {
      const mockJob = { stop: vi.fn() };
      vi.mocked(cron.validate).mockReturnValue(true);
      vi.mocked(cron.schedule).mockImplementation((_expr, cb) => {
        // Immediately invoke the callback to simulate cron trigger
        (cb as () => void)();
        return mockJob as any;
      });

      const callback = vi.fn().mockResolvedValue(undefined);
      const scheduler = new CronScheduler('0 2 * * *', callback, logger);
      scheduler.start();

      // Wait for async callback
      await vi.waitFor(() => {
        expect(callback).toHaveBeenCalledTimes(1);
      });
    });

    it('should log cron triggered message when job fires', async () => {
      const logSpy = vi.spyOn(logger, 'info');
      const mockJob = { stop: vi.fn() };
      vi.mocked(cron.validate).mockReturnValue(true);
      vi.mocked(cron.schedule).mockImplementation((_expr, cb) => {
        (cb as () => void)();
        return mockJob as any;
      });

      const callback = vi.fn().mockResolvedValue(undefined);
      const scheduler = new CronScheduler('0 2 * * *', callback, logger);
      scheduler.start();

      await vi.waitFor(() => {
        expect(logSpy).toHaveBeenCalledWith('Pipeline cron triggered');
      });
    });

    it('should log cron scheduled with schedule expression', () => {
      const logSpy = vi.spyOn(logger, 'info');
      const mockJob = { stop: vi.fn() };
      vi.mocked(cron.validate).mockReturnValue(true);
      vi.mocked(cron.schedule).mockReturnValue(mockJob as any);

      const scheduler = new CronScheduler('0 2 * * *', vi.fn(), logger);
      scheduler.start();

      expect(logSpy).toHaveBeenCalledWith(
        expect.objectContaining({ schedule: '0 2 * * *' }),
        'Cron scheduled'
      );
    });

    // Error: E3 — invalid cron expression
    it('should throw Error for invalid cron expression', () => {
      vi.mocked(cron.validate).mockReturnValue(false);

      const scheduler = new CronScheduler('invalid', vi.fn(), logger);

      expect(() => scheduler.start()).toThrow('Invalid cron expression');
    });
  });

  describe('stop', () => {
    it('should stop the cron job when called', () => {
      const mockJob = { stop: vi.fn() };
      vi.mocked(cron.validate).mockReturnValue(true);
      vi.mocked(cron.schedule).mockReturnValue(mockJob as any);

      const scheduler = new CronScheduler('0 2 * * *', vi.fn(), logger);
      scheduler.start();
      scheduler.stop();

      expect(mockJob.stop).toHaveBeenCalledTimes(1);
    });

    it('should be safe to call stop without start', () => {
      const scheduler = new CronScheduler('0 2 * * *', vi.fn(), logger);
      expect(() => scheduler.stop()).not.toThrow();
    });
  });
});
