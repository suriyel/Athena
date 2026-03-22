import { eq } from 'drizzle-orm';
import { sourceConfigs } from '../db/schema.js';
import type { DrizzleInstance } from '../db/connection.js';

export interface SourceConfigRow {
  id: number;
  name: string;
  type: string;
  enabled: boolean;
  config: unknown;
  createdAt: Date;
}

export class SourceConfigRepository {
  constructor(private readonly db: DrizzleInstance) {}

  async findEnabled(): Promise<SourceConfigRow[]> {
    const rows = await this.db
      .select()
      .from(sourceConfigs)
      .where(eq(sourceConfigs.enabled, true));
    return rows as SourceConfigRow[];
  }

  async findAll(): Promise<SourceConfigRow[]> {
    const rows = await this.db.select().from(sourceConfigs);
    return rows as SourceConfigRow[];
  }
}
