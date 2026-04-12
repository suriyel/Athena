import { eq, and, gte, asc, sql } from 'drizzle-orm';
import { starHistory } from '../db/schema.js';
import type { DrizzleInstance } from '../db/connection.js';

export interface TrendingItem {
  repoUrl: string;
  weeklyGrowth: number;
  latestStars: number;
}

/**
 * Compute a date string N days in the past from today.
 * Exported for testability — kills date arithmetic mutations.
 */
export function daysAgoDate(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().split('T')[0];
}

/**
 * Get today's date as YYYY-MM-DD string.
 * Exported for testability — kills date string mutations.
 */
export function todayDate(): string {
  return new Date().toISOString().split('T')[0];
}

export class TrendingRepository {
  private db: DrizzleInstance;

  constructor(db: DrizzleInstance) {
    this.db = db;
  }

  async recordStarCount(repoUrl: string, stars: number): Promise<void> {
    const todayStr = todayDate();

    await this.db
      .insert(starHistory)
      .values({
        repoUrl,
        starsCount: stars,
        recordedAt: todayStr,
      })
      .onConflictDoUpdate({
        target: [starHistory.repoUrl, starHistory.recordedAt],
        set: { starsCount: stars },
      });
  }

  async getGrowth(repoUrl: string, days: number): Promise<number | null> {
    const startDateStr = daysAgoDate(days);

    const rows = await this.db
      .select({
        starsCount: starHistory.starsCount,
        recordedAt: starHistory.recordedAt,
      })
      .from(starHistory)
      .where(
        and(
          eq(starHistory.repoUrl, repoUrl),
          gte(starHistory.recordedAt, startDateStr)
        )
      )
      .orderBy(asc(starHistory.recordedAt));

    if (rows.length === 0) {
      return null;
    }

    if (rows.length === 1) {
      return 0;
    }

    const earliest = rows[0].starsCount;
    const latest = rows[rows.length - 1].starsCount;
    return latest - earliest;
  }

  async findTrending(limit: number, offset: number): Promise<TrendingItem[]> {
    const startDateStr = daysAgoDate(7);

    const result = await this.db.execute(sql`
      WITH repo_window AS (
        SELECT
          repo_url,
          stars_count,
          recorded_at,
          ROW_NUMBER() OVER (PARTITION BY repo_url ORDER BY recorded_at ASC) AS rn_asc,
          ROW_NUMBER() OVER (PARTITION BY repo_url ORDER BY recorded_at DESC) AS rn_desc
        FROM star_history
        WHERE recorded_at >= ${startDateStr}
      ),
      growth_calc AS (
        SELECT
          e.repo_url,
          l.stars_count AS latest_stars,
          l.stars_count - e.stars_count AS weekly_growth
        FROM repo_window e
        JOIN repo_window l ON e.repo_url = l.repo_url
        WHERE e.rn_asc = 1 AND l.rn_desc = 1
      )
      SELECT repo_url, weekly_growth, latest_stars
      FROM growth_calc
      ORDER BY weekly_growth DESC
      LIMIT ${limit} OFFSET ${offset}
    `);

    return result.rows.map((row: any) => ({
      repoUrl: row.repo_url,
      weeklyGrowth: Number(row.weekly_growth),
      latestStars: Number(row.latest_stars),
    }));
  }

  async countTrending(): Promise<number> {
    const startDateStr = daysAgoDate(7);

    const result = await this.db.execute(sql`
      SELECT COUNT(DISTINCT repo_url) AS total
      FROM star_history
      WHERE recorded_at >= ${startDateStr}
    `);

    return Number(result.rows[0].total);
  }
}
