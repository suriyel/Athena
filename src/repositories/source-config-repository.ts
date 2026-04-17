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

  async findByName(name: string): Promise<SourceConfigRow | null> {
    const rows = await this.db
      .select()
      .from(sourceConfigs)
      .where(eq(sourceConfigs.name, name));
    return (rows as SourceConfigRow[])[0] ?? null;
  }

  async create(data: { name: string; type: string; config?: unknown; enabled?: boolean }): Promise<SourceConfigRow> {
    const rows = await this.db
      .insert(sourceConfigs)
      .values({
        name: data.name,
        type: data.type,
        config: data.config ?? {},
        enabled: data.enabled ?? true,
      })
      .returning();
    return rows[0] as SourceConfigRow;
  }

  async updateByName(
    name: string,
    data: { type?: string; config?: unknown; enabled?: boolean },
  ): Promise<SourceConfigRow | null> {
    const set: Record<string, unknown> = {};
    if (data.type !== undefined) set.type = data.type;
    if (data.config !== undefined) set.config = data.config;
    if (data.enabled !== undefined) set.enabled = data.enabled;

    if (Object.keys(set).length === 0) return this.findByName(name);

    const rows = await this.db
      .update(sourceConfigs)
      .set(set)
      .where(eq(sourceConfigs.name, name))
      .returning();
    return (rows as SourceConfigRow[])[0] ?? null;
  }

  async deleteByName(name: string): Promise<boolean> {
    const rows = await this.db
      .delete(sourceConfigs)
      .where(eq(sourceConfigs.name, name))
      .returning();
    return rows.length > 0;
  }
}
