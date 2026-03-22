import type { DrizzleInstance } from '../db/connection.js';

/** Source types supported by the system */
export type SourceType = 'github' | 'news' | 'model_vendor';

/** Raw item returned by a source adapter before normalization */
export interface RawItem {
  title: string;
  url: string;
  content: string;
  metadata: Record<string, unknown>;
}

/** Configuration row from the source_configs table */
export interface SourceConfig {
  id: number;
  name: string;
  type: string;
  enabled: boolean;
  config: unknown;
  createdAt: Date;
}

/** Interface that all source adapters must implement */
export interface SourceAdapter {
  readonly name: string;
  readonly type: SourceType;
  fetch(config: SourceConfig): Promise<RawItem[]>;
}

/** An adapter paired with its database configuration */
export interface AdapterWithConfig {
  adapter: SourceAdapter;
  config: SourceConfig;
}
