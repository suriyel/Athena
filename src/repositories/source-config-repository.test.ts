import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { eq, sql } from 'drizzle-orm';
import { SourceConfigRepository } from './source-config-repository.js';
import type { DrizzleInstance } from '../db/index.js';

// Security: N/A — internal repository with no user-facing input

// --- Unit Tests (mocked DB) ---

function makeMockDb(resolveValue: any[] = []): DrizzleInstance {
  // Drizzle's query chain: select().from(table).where(cond) is thenable
  // We need to make the chain await-able (thenable)
  const thenable = {
    from: vi.fn(),
    where: vi.fn(),
    then: vi.fn((resolve: any) => resolve(resolveValue)),
  };
  thenable.from.mockReturnValue(thenable);
  thenable.where.mockReturnValue(thenable);
  const selectFn = vi.fn().mockReturnValue(thenable);
  return { select: selectFn } as any;
}

describe('SourceConfigRepository', () => {
  describe('findEnabled (unit)', () => {
    // Test E1: Returns only enabled configs
    it('should query source_configs with enabled=true filter', async () => {
      const enabledRows = [
        { id: 1, name: 'adapter-a', type: 'news', enabled: true, config: { url: 'https://a.com' }, createdAt: new Date() },
        { id: 2, name: 'adapter-b', type: 'github', enabled: true, config: { url: 'https://b.com' }, createdAt: new Date() },
      ];

      const mockDb = makeMockDb(enabledRows);
      const repo = new SourceConfigRepository(mockDb);
      const results = await repo.findEnabled();

      expect(results).toHaveLength(2);
      expect(results[0].name).toBe('adapter-a');
      expect(results[0].type).toBe('news');
      expect(results[0].enabled).toBe(true);
      expect(results[0].config).toEqual({ url: 'https://a.com' });
      expect(results[1].name).toBe('adapter-b');
      expect(results[1].type).toBe('github');
    });

    // Test E2: Empty table returns empty array
    it('should return empty array when no configs exist', async () => {
      const mockDb = makeMockDb([]);
      const repo = new SourceConfigRepository(mockDb);
      const results = await repo.findEnabled();

      expect(results).toHaveLength(0);
      expect(results).toEqual([]);
    });
  });

  describe('findAll (unit)', () => {
    // Test E3: Returns all rows including JSONB config
    it('should return all source config rows with parsed JSONB config', async () => {
      const allRows = [
        { id: 1, name: 'a', type: 'news', enabled: true, config: { url: 'https://a.com', selectors: { title: '.h1' } }, createdAt: new Date() },
        { id: 2, name: 'b', type: 'github', enabled: false, config: null, createdAt: new Date() },
        { id: 3, name: 'c', type: 'model_vendor', enabled: true, config: { url: 'https://c.com' }, createdAt: new Date() },
      ];

      const mockDb = makeMockDb(allRows);
      const repo = new SourceConfigRepository(mockDb);
      const results = await repo.findAll();

      expect(results).toHaveLength(3);
      expect(results[0].config).toEqual({ url: 'https://a.com', selectors: { title: '.h1' } });
      expect(results[1].config).toBeNull();
      expect(results[1].enabled).toBe(false);
      expect(results[2].name).toBe('c');
    });
  });
});

// --- Integration Tests (real DB) ---

describe('SourceConfigRepository [integration]', () => {
  if (!process.env.DATABASE_URL) {
    it.skip('DATABASE_URL not set — skipping integration tests', () => {});
    return;
  }

  let repo: SourceConfigRepository;
  let db: DrizzleInstance;

  beforeEach(async () => {
    const { getDb } = await import('../db/connection.js');
    const { sourceConfigs } = await import('../db/schema.js');
    db = getDb();
    repo = new SourceConfigRepository(db);
    // Clean test data
    await db.delete(sourceConfigs).execute();
  });

  afterEach(async () => {
    const { sourceConfigs } = await import('../db/schema.js');
    await db.delete(sourceConfigs).execute();
  });

  // [integration] feature #8 — uses real test database
  it('should return enabled configs from real database', async () => {
    const { sourceConfigs } = await import('../db/schema.js');
    await db.insert(sourceConfigs).values([
      { name: 'int-adapter-a', type: 'news', enabled: true, config: { url: 'https://a.com' } },
      { name: 'int-adapter-b', type: 'github', enabled: true, config: { url: 'https://b.com' } },
      { name: 'int-adapter-c', type: 'news', enabled: false, config: { url: 'https://c.com' } },
    ]);

    const results = await repo.findEnabled();

    expect(results).toHaveLength(2);
    const names = results.map((r) => r.name);
    expect(names).toContain('int-adapter-a');
    expect(names).toContain('int-adapter-b');
    expect(names).not.toContain('int-adapter-c');
    // Verify JSONB is parsed
    const adapterA = results.find((r) => r.name === 'int-adapter-a');
    expect(adapterA?.config).toEqual({ url: 'https://a.com' });
  });

  it('should return all configs including disabled from real database', async () => {
    const { sourceConfigs } = await import('../db/schema.js');
    await db.insert(sourceConfigs).values([
      { name: 'int-all-a', type: 'news', enabled: true, config: { url: 'https://a.com' } },
      { name: 'int-all-b', type: 'github', enabled: false, config: null },
    ]);

    const results = await repo.findAll();

    expect(results).toHaveLength(2);
    expect(results.find((r) => r.name === 'int-all-b')?.enabled).toBe(false);
  });
});
