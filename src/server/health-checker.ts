import pg from 'pg';
import type { Logger } from 'pino';

export type ComponentStatus = 'ok' | 'error';

export interface HealthComponents {
  db: ComponentStatus;
  embedding: ComponentStatus;
}

export interface HealthResult {
  status: 'ok' | 'degraded';
  components: HealthComponents;
  uptime: number;
}

export class HealthChecker {
  constructor(
    private pool: pg.Pool,
    private logger: Logger,
  ) {}

  async check(): Promise<HealthResult> {
    const db = await this.checkDb();
    const embedding = this.checkEmbedding();
    return {
      status: db === 'ok' && embedding === 'ok' ? 'ok' : 'degraded',
      components: { db, embedding },
      uptime: process.uptime(),
    };
  }

  private async checkDb(): Promise<ComponentStatus> {
    try {
      await this.pool.query('SELECT 1');
      return 'ok';
    } catch (err) {
      this.logger.warn({ err }, 'DB health probe failed');
      return 'error';
    }
  }

  private checkEmbedding(): ComponentStatus {
    return process.env.DASHSCOPE_API_KEY ? 'ok' : 'error';
  }
}
