import 'dotenv/config';
import type { DrizzleInstance } from './connection.js';
import { sourceConfigs } from './schema.js';
import { logger } from '../logger/index.js';

export interface AdapterDefault {
  name: string;
  type: string;
  config: Record<string, unknown>;
  requiredEnvVars: string[];
}

export class SeedRunner {
  constructor(
    private db: DrizzleInstance,
    private log: typeof logger,
  ) {}

  getAdapterDefaults(): AdapterDefault[] {
    return [
      { name: 'github', type: 'github', config: {}, requiredEnvVars: [] },
      { name: 'github-api', type: 'github', config: {}, requiredEnvVars: ['GITHUB_TOKEN'] },
      { name: 'hackernews', type: 'hackernews', config: {}, requiredEnvVars: [] },
      { name: 'techcrunch', type: 'techcrunch', config: {}, requiredEnvVars: [] },
      { name: 'theverge', type: 'theverge', config: {}, requiredEnvVars: [] },
      { name: 'ars', type: 'ars', config: {}, requiredEnvVars: [] },
      { name: 'aiera', type: 'aiera', config: {}, requiredEnvVars: [] },
      { name: 'almosthuman', type: 'almosthuman', config: {}, requiredEnvVars: [] },
      { name: 'qbitai', type: 'qbitai', config: {}, requiredEnvVars: [] },
      { name: 'openai', type: 'openai', config: {}, requiredEnvVars: [] },
      { name: 'ai-browser', type: 'ai-browser', config: {}, requiredEnvVars: ['MINIMAX_API_KEY'] },
    ];
  }

  resolveEnabled(adapter: AdapterDefault): boolean {
    if (adapter.requiredEnvVars.length === 0) {
      return true;
    }
    for (const varName of adapter.requiredEnvVars) {
      const value = process.env[varName];
      if (value === undefined || value === '') {
        return false;
      }
    }
    return true;
  }

  async upsertConfig(adapter: AdapterDefault, enabled: boolean): Promise<void> {
    await this.db
      .insert(sourceConfigs)
      .values({
        name: adapter.name,
        type: adapter.type,
        config: adapter.config,
        enabled,
      })
      .onConflictDoUpdate({
        target: sourceConfigs.name,
        set: {
          type: adapter.type,
          config: adapter.config,
          enabled,
        },
      });
  }

  async run(): Promise<void> {
    const defaults = this.getAdapterDefaults();

    let enabledCount = 0;
    let disabledCount = 0;

    for (const adapter of defaults) {
      const enabled = this.resolveEnabled(adapter);
      if (enabled) {
        enabledCount++;
      } else {
        disabledCount++;
        const missing = adapter.requiredEnvVars.filter((v) => !process.env[v] || process.env[v] === '');
        this.log.warn(
          { adapter: adapter.name, missing },
          'adapter disabled, missing environment variables',
        );
      }
      await this.upsertConfig(adapter, enabled);
    }

    this.log.info(
      { total: defaults.length, enabled: enabledCount, disabled: disabledCount },
      'Seeded source configurations',
    );
  }
}
