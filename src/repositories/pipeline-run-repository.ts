import { desc, sql } from 'drizzle-orm';
import { pipelineRuns } from '../db/schema.js';
import type { DrizzleInstance } from '../db/connection.js';

export interface PipelineRunRow {
  id: number;
  startedAt: Date | null;
  completedAt: Date | null;
  status: string | null;
  sourcesSuccess: number | null;
  sourcesFailed: number | null;
  itemsAdded: number | null;
  itemsSkipped: number | null;
}

export class PipelineRunRepository {
  constructor(private readonly db: DrizzleInstance) {}

  async findRecent(limit: number, offset: number): Promise<PipelineRunRow[]> {
    const rows = await this.db
      .select()
      .from(pipelineRuns)
      .orderBy(desc(pipelineRuns.startedAt))
      .limit(limit)
      .offset(offset);
    return rows as PipelineRunRow[];
  }

  async count(): Promise<number> {
    const [row] = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(pipelineRuns);
    return row.count;
  }
}
