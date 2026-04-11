import { describe, it, expect, vi, beforeEach } from 'vitest';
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

describe('CronScheduler — new methods', () => {
  let logger: pino.Logger;

  beforeEach(() => {
    logger = createLogger({ level: 'silent' });
    vi.clearAllMocks();
  });

  describe('getSchedule', () => {
    it('should return the schedule expression passed to constructor', () => {
      const scheduler = new CronScheduler('0 2 * * *', vi.fn(), logger);
      expect(scheduler.getSchedule()).toBe('0 2 * * *');
    });

    it('should return updated schedule after updateSchedule is called', () => {
      const mockJob = { stop: vi.fn() };
      vi.mocked(cron.validate).mockReturnValue(true);
      vi.mocked(cron.schedule).mockReturnValue(mockJob as any);

      const scheduler = new CronScheduler('0 2 * * *', vi.fn(), logger);
      scheduler.start();
      scheduler.updateSchedule('*/30 * * * *');

      expect(scheduler.getSchedule()).toBe('*/30 * * * *');
    });
  });

  describe('isRunning', () => {
    it('should return false before start() is called', () => {
      const scheduler = new CronScheduler('0 2 * * *', vi.fn(), logger);
      expect(scheduler.isRunning()).toBe(false);
    });

    it('should return true after start() is called', () => {
      const mockJob = { stop: vi.fn() };
      vi.mocked(cron.validate).mockReturnValue(true);
      vi.mocked(cron.schedule).mockReturnValue(mockJob as any);

      const scheduler = new CronScheduler('0 2 * * *', vi.fn(), logger);
      scheduler.start();
      expect(scheduler.isRunning()).toBe(true);
    });

    it('should return false after stop() is called', () => {
      const mockJob = { stop: vi.fn() };
      vi.mocked(cron.validate).mockReturnValue(true);
      vi.mocked(cron.schedule).mockReturnValue(mockJob as any);

      const scheduler = new CronScheduler('0 2 * * *', vi.fn(), logger);
      scheduler.start();
      scheduler.stop();
      expect(scheduler.isRunning()).toBe(false);
    });
  });

  describe('updateSchedule', () => {
    it('should stop old job, update schedule, and start new job', () => {
      const mockJob1 = { stop: vi.fn() };
      const mockJob2 = { stop: vi.fn() };
      vi.mocked(cron.validate).mockReturnValue(true);
      vi.mocked(cron.schedule)
        .mockReturnValueOnce(mockJob1 as any)
        .mockReturnValueOnce(mockJob2 as any);

      const scheduler = new CronScheduler('0 2 * * *', vi.fn(), logger);
      scheduler.start();

      // Verify first job was scheduled
      expect(cron.schedule).toHaveBeenCalledWith('0 2 * * *', expect.any(Function));

      scheduler.updateSchedule('0 */4 * * *');

      // Old job should be stopped
      expect(mockJob1.stop).toHaveBeenCalledTimes(1);
      // New schedule should be validated
      expect(cron.validate).toHaveBeenCalledWith('0 */4 * * *');
      // New job should be scheduled with new expression
      expect(cron.schedule).toHaveBeenCalledWith('0 */4 * * *', expect.any(Function));
      expect(scheduler.getSchedule()).toBe('0 */4 * * *');
    });

    it('should throw Error for invalid cron expression', () => {
      const mockJob = { stop: vi.fn() };
      vi.mocked(cron.validate)
        .mockReturnValueOnce(true)  // for start()
        .mockReturnValueOnce(false); // for updateSchedule validation
      vi.mocked(cron.schedule).mockReturnValue(mockJob as any);

      const scheduler = new CronScheduler('0 2 * * *', vi.fn(), logger);
      scheduler.start();

      expect(() => scheduler.updateSchedule('not-a-cron')).toThrow('Invalid cron expression: not-a-cron');
      // Schedule should remain unchanged
      expect(scheduler.getSchedule()).toBe('0 2 * * *');
    });

    it('should not stop original job if new expression is invalid', () => {
      const mockJob = { stop: vi.fn() };
      vi.mocked(cron.validate)
        .mockReturnValueOnce(true)
        .mockReturnValueOnce(false);
      vi.mocked(cron.schedule).mockReturnValue(mockJob as any);

      const scheduler = new CronScheduler('0 2 * * *', vi.fn(), logger);
      scheduler.start();

      try {
        scheduler.updateSchedule('invalid');
      } catch {}

      // updateSchedule validates BEFORE stopping, so original job stays alive
      expect(scheduler.isRunning()).toBe(true);
    });

    it('should preserve the same callback after update', async () => {
      const mockJob = { stop: vi.fn() };
      let capturedCallback: Function | undefined;
      vi.mocked(cron.validate).mockReturnValue(true);
      vi.mocked(cron.schedule).mockImplementation((_expr, cb) => {
        capturedCallback = cb as Function;
        return mockJob as any;
      });

      const callback = vi.fn().mockResolvedValue(undefined);
      const scheduler = new CronScheduler('0 2 * * *', callback, logger);
      scheduler.start();
      scheduler.updateSchedule('0 */6 * * *');

      // Fire the new callback
      await capturedCallback!();
      expect(callback).toHaveBeenCalled();
    });

    it('should log schedule update with new expression', () => {
      const logSpy = vi.spyOn(logger, 'info');
      const mockJob = { stop: vi.fn() };
      vi.mocked(cron.validate).mockReturnValue(true);
      vi.mocked(cron.schedule).mockReturnValue(mockJob as any);

      const scheduler = new CronScheduler('0 2 * * *', vi.fn(), logger);
      scheduler.start();
      logSpy.mockClear();

      scheduler.updateSchedule('0 */4 * * *');

      expect(logSpy).toHaveBeenCalledWith(
        expect.objectContaining({ schedule: '0 */4 * * *' }),
        'Cron schedule updated'
      );
    });

    it('should work when called multiple times in sequence', () => {
      const mockJob = { stop: vi.fn() };
      vi.mocked(cron.validate).mockReturnValue(true);
      vi.mocked(cron.schedule).mockReturnValue(mockJob as any);

      const scheduler = new CronScheduler('0 2 * * *', vi.fn(), logger);
      scheduler.start();

      scheduler.updateSchedule('0 */4 * * *');
      expect(scheduler.getSchedule()).toBe('0 */4 * * *');

      scheduler.updateSchedule('*/30 * * * *');
      expect(scheduler.getSchedule()).toBe('*/30 * * * *');

      // stop should have been called for each update + the initial start
      expect(mockJob.stop).toHaveBeenCalledTimes(2); // 2 updates = 2 stops
    });
  });
});
