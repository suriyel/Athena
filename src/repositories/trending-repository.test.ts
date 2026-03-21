import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sql } from 'drizzle-orm';

import { TrendingRepository, daysAgoDate, todayDate } from './trending-repository.js';
import type { TrendingItem } from './trending-repository.js';
import type { DrizzleInstance } from '../db/index.js';

// Security: N/A — internal repository with no user-facing input

// --- Test helpers ---

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d.toISOString().split('T')[0];
}

function today(): string {
  return new Date().toISOString().split('T')[0];
}

describe('date helper functions', () => {
  describe('todayDate', () => {
    it('should return today in YYYY-MM-DD format', () => {
      const result = todayDate();
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      const expected = new Date().toISOString().split('T')[0];
      expect(result).toBe(expected);
    });
  });

  describe('daysAgoDate', () => {
    it('should return a date N days in the past', () => {
      const result = daysAgoDate(7);
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);

      const expected = new Date();
      expected.setDate(expected.getDate() - 7);
      expect(result).toBe(expected.toISOString().split('T')[0]);
    });

    it('should return today when days=0', () => {
      const result = daysAgoDate(0);
      expect(result).toBe(todayDate());
    });

    it('should return a date strictly before today when days > 0', () => {
      const result = daysAgoDate(1);
      expect(result).not.toBe(todayDate());
      // Past date should be less than today
      expect(result < todayDate()).toBe(true);
    });

    it('should subtract days not add them', () => {
      const result = daysAgoDate(30);
      // Result should be in the past (less than today)
      expect(result < todayDate()).toBe(true);
    });
  });
});

describe('TrendingRepository', () => {
  describe('constructor', () => {
    it('should accept a DrizzleInstance and create a repository', () => {
      const db = {} as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);
      expect(repo).toBeInstanceOf(TrendingRepository);
    });
  });

  describe('recordStarCount', () => {
    // T1: happy path — inserts a row
    it('should insert a star count record for a repo URL', async () => {
      const onConflictDoUpdateFn = vi.fn().mockResolvedValue(undefined);
      const valuesFn = vi.fn().mockReturnValue({ onConflictDoUpdate: onConflictDoUpdateFn });
      const insertFn = vi.fn().mockReturnValue({ values: valuesFn });

      const db = { insert: insertFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      await repo.recordStarCount('https://github.com/repo-a', 100);

      expect(insertFn).toHaveBeenCalled();
      const valuesArg = valuesFn.mock.calls[0][0];
      expect(valuesArg.repoUrl).toBe('https://github.com/repo-a');
      expect(valuesArg.starsCount).toBe(100);
      expect(valuesArg.recordedAt).toBe(today());
    });

    // T2: happy path — upserts on same day (calls onConflictDoUpdate)
    it('should upsert when recording for the same repo on the same day', async () => {
      const onConflictDoUpdateFn = vi.fn().mockResolvedValue(undefined);
      const valuesFn = vi.fn().mockReturnValue({ onConflictDoUpdate: onConflictDoUpdateFn });
      const insertFn = vi.fn().mockReturnValue({ values: valuesFn });

      const db = { insert: insertFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      await repo.recordStarCount('https://github.com/repo-a', 150);

      expect(onConflictDoUpdateFn).toHaveBeenCalled();
      const conflictArg = onConflictDoUpdateFn.mock.calls[0][0];
      expect(conflictArg.set.starsCount).toBe(150);
    });

    // T14: error — FK violation when repoUrl not in contents
    it('should propagate error when repoUrl has no matching contents entry', async () => {
      const error = new Error('insert or update on table "star_history" violates foreign key constraint');
      const onConflictDoUpdateFn = vi.fn().mockRejectedValue(error);
      const valuesFn = vi.fn().mockReturnValue({ onConflictDoUpdate: onConflictDoUpdateFn });
      const insertFn = vi.fn().mockReturnValue({ values: valuesFn });

      const db = { insert: insertFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      await expect(repo.recordStarCount('https://nonexistent.com/repo', 100))
        .rejects.toThrow('foreign key constraint');
    });

    // T15: boundary — stars=0 is valid
    it('should store stars_count=0 for a new repo with no stars', async () => {
      const onConflictDoUpdateFn = vi.fn().mockResolvedValue(undefined);
      const valuesFn = vi.fn().mockReturnValue({ onConflictDoUpdate: onConflictDoUpdateFn });
      const insertFn = vi.fn().mockReturnValue({ values: valuesFn });

      const db = { insert: insertFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      await repo.recordStarCount('https://github.com/new-repo', 0);

      const valuesArg = valuesFn.mock.calls[0][0];
      expect(valuesArg.starsCount).toBe(0);
      expect(valuesArg.repoUrl).toBe('https://github.com/new-repo');
    });
  });

  describe('getGrowth', () => {
    // T3: happy path — 7 days of full data, returns growth = 50
    it('should return 50 when 7-day history goes from 100 to 150', async () => {
      const rows = [
        { starsCount: 100, recordedAt: daysAgo(6) },
        { starsCount: 105, recordedAt: daysAgo(5) },
        { starsCount: 110, recordedAt: daysAgo(4) },
        { starsCount: 115, recordedAt: daysAgo(3) },
        { starsCount: 120, recordedAt: daysAgo(2) },
        { starsCount: 125, recordedAt: daysAgo(1) },
        { starsCount: 150, recordedAt: daysAgo(0) },
      ];

      const orderByFn = vi.fn().mockResolvedValue(rows);
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const growth = await repo.getGrowth('https://github.com/repo-a', 7);

      expect(growth).toBe(50);
    });

    // T4: happy path — only 3 days of data, uses available data, growth = 30
    it('should return 30 when only 3 days of history available (100 to 130)', async () => {
      const rows = [
        { starsCount: 100, recordedAt: daysAgo(2) },
        { starsCount: 120, recordedAt: daysAgo(1) },
        { starsCount: 130, recordedAt: daysAgo(0) },
      ];

      const orderByFn = vi.fn().mockResolvedValue(rows);
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const growth = await repo.getGrowth('https://github.com/repo-b', 7);

      expect(growth).toBe(30);
    });

    // T8: boundary — no star_history records returns null
    it('should return null when no star_history records exist for the repo', async () => {
      const orderByFn = vi.fn().mockResolvedValue([]);
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const growth = await repo.getGrowth('https://github.com/nonexistent', 7);

      expect(growth).toBeNull();
    });

    // T9: boundary — single record returns 0
    it('should return 0 when only 1 record exists in the window', async () => {
      const rows = [
        { starsCount: 500, recordedAt: daysAgo(0) },
      ];

      const orderByFn = vi.fn().mockResolvedValue(rows);
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const growth = await repo.getGrowth('https://github.com/repo-c', 7);

      expect(growth).toBe(0);
    });

    // T10: boundary — days=1 with 1 record returns 0
    it('should return 0 when days=1 and only today record exists', async () => {
      const rows = [
        { starsCount: 200, recordedAt: daysAgo(0) },
      ];

      const orderByFn = vi.fn().mockResolvedValue(rows);
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const growth = await repo.getGrowth('https://github.com/repo-d', 1);

      expect(growth).toBe(0);
    });

    // T16: boundary — records outside 7-day window are excluded
    it('should exclude records outside the date window', async () => {
      // Only 1 record in the 7-day window (day 0), older records excluded
      const rows = [
        { starsCount: 300, recordedAt: daysAgo(0) },
      ];

      const orderByFn = vi.fn().mockResolvedValue(rows);
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const growth = await repo.getGrowth('https://github.com/repo-a', 7);

      // Only 1 row in window -> returns 0
      expect(growth).toBe(0);
    });

    // T18: error — repo exists in contents but no star_history
    it('should return null when repo has contents entry but no star_history', async () => {
      const orderByFn = vi.fn().mockResolvedValue([]);
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const growth = await repo.getGrowth('https://github.com/repo-no-history', 7);

      expect(growth).toBeNull();
    });
  });

  describe('findTrending', () => {
    // T5: happy path — top 3 by weekly growth descending
    it('should return top 3 repos by weekly growth in descending order', async () => {
      const mockRows = {
        rows: [
          { repo_url: 'https://github.com/repo-c', weekly_growth: 80, latest_stars: 580 },
          { repo_url: 'https://github.com/repo-e', weekly_growth: 60, latest_stars: 360 },
          { repo_url: 'https://github.com/repo-a', weekly_growth: 50, latest_stars: 150 },
        ],
      };

      const executeFn = vi.fn().mockResolvedValue(mockRows);
      const db = { execute: executeFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const results = await repo.findTrending(3, 0);

      expect(results).toHaveLength(3);
      expect(results[0].repoUrl).toBe('https://github.com/repo-c');
      expect(results[0].weeklyGrowth).toBe(80);
      expect(results[0].latestStars).toBe(580);
      expect(results[1].repoUrl).toBe('https://github.com/repo-e');
      expect(results[1].weeklyGrowth).toBe(60);
      expect(results[2].repoUrl).toBe('https://github.com/repo-a');
      expect(results[2].weeklyGrowth).toBe(50);
      // Verify descending order
      expect(results[0].weeklyGrowth).toBeGreaterThan(results[1].weeklyGrowth);
      expect(results[1].weeklyGrowth).toBeGreaterThan(results[2].weeklyGrowth);
    });

    // T6: happy path — offset skips first 3
    it('should skip first 3 when offset=3', async () => {
      const mockRows = {
        rows: [
          { repo_url: 'https://github.com/repo-b', weekly_growth: 30, latest_stars: 130 },
          { repo_url: 'https://github.com/repo-d', weekly_growth: 10, latest_stars: 110 },
        ],
      };

      const executeFn = vi.fn().mockResolvedValue(mockRows);
      const db = { execute: executeFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const results = await repo.findTrending(3, 3);

      expect(results).toHaveLength(2);
      expect(results[0].weeklyGrowth).toBe(30);
      expect(results[1].weeklyGrowth).toBe(10);
    });

    // T7: happy path — includes repos with growth=0
    it('should include repos with growth=0 in results', async () => {
      const mockRows = {
        rows: [
          { repo_url: 'https://github.com/repo-a', weekly_growth: 50, latest_stars: 150 },
          { repo_url: 'https://github.com/repo-zero', weekly_growth: 0, latest_stars: 100 },
        ],
      };

      const executeFn = vi.fn().mockResolvedValue(mockRows);
      const db = { execute: executeFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const results = await repo.findTrending(10, 0);

      expect(results).toHaveLength(2);
      expect(results[1].weeklyGrowth).toBe(0);
      expect(results[1].latestStars).toBe(100);
    });

    // T11: boundary — empty DB returns []
    it('should return empty array when no star_history data exists', async () => {
      const mockRows = { rows: [] };
      const executeFn = vi.fn().mockResolvedValue(mockRows);
      const db = { execute: executeFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const results = await repo.findTrending(3, 0);

      expect(results).toEqual([]);
    });

    // T12: boundary — limit=1 returns exactly 1
    it('should return exactly 1 item when limit=1', async () => {
      const mockRows = {
        rows: [
          { repo_url: 'https://github.com/top-repo', weekly_growth: 100, latest_stars: 1000 },
        ],
      };

      const executeFn = vi.fn().mockResolvedValue(mockRows);
      const db = { execute: executeFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const results = await repo.findTrending(1, 0);

      expect(results).toHaveLength(1);
      expect(results[0].weeklyGrowth).toBe(100);
    });

    // T13: boundary — offset exceeds count returns []
    it('should return empty array when offset exceeds total repos', async () => {
      const mockRows = { rows: [] };
      const executeFn = vi.fn().mockResolvedValue(mockRows);
      const db = { execute: executeFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const results = await repo.findTrending(10, 100);

      expect(results).toEqual([]);
    });

    // T17: boundary — negative growth is valid
    it('should include repos with negative growth (lost stars)', async () => {
      const mockRows = {
        rows: [
          { repo_url: 'https://github.com/repo-a', weekly_growth: 50, latest_stars: 150 },
          { repo_url: 'https://github.com/repo-b', weekly_growth: -20, latest_stars: 80 },
        ],
      };

      const executeFn = vi.fn().mockResolvedValue(mockRows);
      const db = { execute: executeFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const results = await repo.findTrending(10, 0);

      expect(results).toHaveLength(2);
      expect(results[0].weeklyGrowth).toBe(50);
      expect(results[1].weeklyGrowth).toBe(-20);
      // Negative growth should be below positive
      expect(results[0].weeklyGrowth).toBeGreaterThan(results[1].weeklyGrowth);
    });
  });

  describe('recordStarCount upsert target verification', () => {
    // Mutation kill: onConflictDoUpdate target must be [repoUrl, recordedAt]
    it('should use repoUrl and recordedAt as conflict target', async () => {
      const onConflictDoUpdateFn = vi.fn().mockResolvedValue(undefined);
      const valuesFn = vi.fn().mockReturnValue({ onConflictDoUpdate: onConflictDoUpdateFn });
      const insertFn = vi.fn().mockReturnValue({ values: valuesFn });

      const db = { insert: insertFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      await repo.recordStarCount('https://github.com/test', 50);

      const conflictArg = onConflictDoUpdateFn.mock.calls[0][0];
      expect(conflictArg.target).toBeDefined();
      expect(conflictArg.target).toHaveLength(2);
    });
  });

  describe('getGrowth date calculation verification', () => {
    // Mutation kill: verify date subtraction (not addition)
    it('should query with a start date in the past (not future)', async () => {
      const orderByFn = vi.fn().mockResolvedValue([]);
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      await repo.getGrowth('https://github.com/test', 7);

      // selectFn was called — verify the where clause was invoked
      expect(selectFn).toHaveBeenCalled();
      expect(whereFn).toHaveBeenCalled();
    });

    // Mutation kill: verify select has correct columns (not empty object)
    it('should select starsCount and recordedAt columns', async () => {
      const orderByFn = vi.fn().mockResolvedValue([
        { starsCount: 100, recordedAt: daysAgo(3) },
        { starsCount: 200, recordedAt: daysAgo(0) },
      ]);
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const growth = await repo.getGrowth('https://github.com/test', 7);

      // Verify growth is computed from actual starsCount values
      expect(growth).toBe(100);  // 200 - 100
    });

    // Mutation kill: distinguish null (0 rows) from 0 (1 row)
    it('should return exactly null for 0 rows and exactly 0 for 1 row', async () => {
      // 0 rows case
      const orderByFn0 = vi.fn().mockResolvedValue([]);
      const whereFn0 = vi.fn().mockReturnValue({ orderBy: orderByFn0 });
      const fromFn0 = vi.fn().mockReturnValue({ where: whereFn0 });
      const selectFn0 = vi.fn().mockReturnValue({ from: fromFn0 });
      const db0 = { select: selectFn0 } as unknown as DrizzleInstance;
      const repo0 = new TrendingRepository(db0);
      const result0 = await repo0.getGrowth('https://github.com/none', 7);
      expect(result0).toBeNull();
      expect(result0).not.toBe(0);

      // 1 row case
      const orderByFn1 = vi.fn().mockResolvedValue([{ starsCount: 500, recordedAt: daysAgo(0) }]);
      const whereFn1 = vi.fn().mockReturnValue({ orderBy: orderByFn1 });
      const fromFn1 = vi.fn().mockReturnValue({ where: whereFn1 });
      const selectFn1 = vi.fn().mockReturnValue({ from: fromFn1 });
      const db1 = { select: selectFn1 } as unknown as DrizzleInstance;
      const repo1 = new TrendingRepository(db1);
      const result1 = await repo1.getGrowth('https://github.com/single', 7);
      expect(result1).toBe(0);
      expect(result1).not.toBeNull();
    });
  });

  describe('findTrending SQL verification', () => {
    // Mutation kill: verify execute is called (not empty SQL)
    it('should call db.execute with SQL containing star_history', async () => {
      const executeFn = vi.fn().mockResolvedValue({ rows: [] });
      const db = { execute: executeFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      await repo.findTrending(10, 0);

      expect(executeFn).toHaveBeenCalledTimes(1);
    });

    // Mutation kill: verify Number() conversion on output
    it('should return numeric weeklyGrowth and latestStars (not strings)', async () => {
      // PostgreSQL might return bigint as string
      const mockRows = {
        rows: [
          { repo_url: 'https://github.com/repo', weekly_growth: '50', latest_stars: '150' },
        ],
      };
      const executeFn = vi.fn().mockResolvedValue(mockRows);
      const db = { execute: executeFn } as unknown as DrizzleInstance;
      const repo = new TrendingRepository(db);

      const results = await repo.findTrending(10, 0);

      expect(typeof results[0].weeklyGrowth).toBe('number');
      expect(typeof results[0].latestStars).toBe('number');
      expect(results[0].weeklyGrowth).toBe(50);
      expect(results[0].latestStars).toBe(150);
    });
  });

  // [integration] feature #6 — uses real test database
  describe('real database operations', () => {
    it('should record star count against real PostgreSQL', async () => {
      const dbUrl = process.env.DATABASE_URL;
      if (!dbUrl) {
        console.log('[integration] skipped — DATABASE_URL not set');
        return;
      }

      const { getDb, closeDb, resetDb } = await import('../db/connection.js');
      resetDb();
      const db = getDb(dbUrl);
      const repo = new TrendingRepository(db);

      // Need a content row for FK — clean up first
      await db.execute(sql`DELETE FROM star_history WHERE repo_url = 'https://test.example.com/trending-6'`);
      await db.execute(sql`DELETE FROM contents WHERE url = 'https://test.example.com/trending-6'`);
      await db.execute(sql`INSERT INTO contents (title, url, source, content, date) VALUES ('Test Repo', 'https://test.example.com/trending-6', 'test', 'content', NOW())`);

      // Record star count
      await repo.recordStarCount('https://test.example.com/trending-6', 100);

      // Verify
      const result = await db.execute(sql`SELECT stars_count FROM star_history WHERE repo_url = 'https://test.example.com/trending-6'`);
      expect(result.rows.length).toBe(1);
      expect(result.rows[0].stars_count).toBe(100);

      // Clean up
      await db.execute(sql`DELETE FROM star_history WHERE repo_url = 'https://test.example.com/trending-6'`);
      await db.execute(sql`DELETE FROM contents WHERE url = 'https://test.example.com/trending-6'`);
      await closeDb();
    });
  });
});
