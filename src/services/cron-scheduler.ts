import cron from 'node-cron';
import type pino from 'pino';

export class CronScheduler {
  private schedule: string;
  private callback: () => Promise<void>;
  private logger: pino.Logger;
  private job: cron.ScheduledTask | null = null;

  constructor(schedule: string, callback: () => Promise<void>, logger: pino.Logger) {
    this.schedule = schedule;
    this.callback = callback;
    this.logger = logger;
  }

  start(): void {
    if (!cron.validate(this.schedule)) {
      throw new Error(`Invalid cron expression: ${this.schedule}`);
    }

    this.job = cron.schedule(this.schedule, async () => {
      this.logger.info('Pipeline cron triggered');
      try {
        await this.callback();
      } catch (error) {
        this.logger.error({ error }, 'Pipeline run failed');
      }
    });

    this.logger.info({ schedule: this.schedule }, 'Cron scheduled');
  }

  stop(): void {
    if (this.job) {
      this.job.stop();
      this.job = null;
    }
  }

  getSchedule(): string {
    return this.schedule;
  }

  updateSchedule(newSchedule: string): void {
    if (!cron.validate(newSchedule)) {
      throw new Error(`Invalid cron expression: ${newSchedule}`);
    }
    this.stop();
    this.schedule = newSchedule;
    this.start();
    this.logger.info({ schedule: newSchedule }, 'Cron schedule updated');
  }

  isRunning(): boolean {
    return this.job !== null;
  }
}
