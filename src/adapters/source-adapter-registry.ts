import type { SourceAdapter, AdapterWithConfig } from './types.js';
import type { SourceConfigRepository } from '../repositories/source-config-repository.js';
import type pino from 'pino';
import { logger as defaultLogger } from '../logger/index.js';

export class SourceAdapterRegistry {
  private readonly adapters: Map<string, SourceAdapter> = new Map();
  private readonly configRepo: SourceConfigRepository;
  private readonly logger: pino.Logger;

  constructor(configRepo: SourceConfigRepository, logger?: pino.Logger) {
    this.configRepo = configRepo;
    this.logger = logger ?? defaultLogger;
  }

  register(adapter: SourceAdapter): void {
    this.adapters.set(adapter.name, adapter);
  }

  async getEnabledAdapters(): Promise<AdapterWithConfig[]> {
    const configs = await this.configRepo.findEnabled();
    const results: AdapterWithConfig[] = [];

    for (const config of configs) {
      const adapter = this.adapters.get(config.name);
      if (adapter) {
        results.push({ adapter, config });
      } else {
        this.logger.warn(
          { name: config.name },
          'No registered adapter for enabled config'
        );
      }
    }

    return results;
  }

  /**
   * Returns all valid source names from registered adapters.
   */
  getValidSources(): string[] {
    return Array.from(this.adapters.values()).map((a) => a.name);
  }

  /**
   * Returns all unique valid type names from registered adapters.
   */
  getValidTypes(): string[] {
    const types = Array.from(this.adapters.values()).map((a) => a.type);
    return [...new Set(types)];
  }
}
