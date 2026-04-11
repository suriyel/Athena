import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { SeedRunner } from './seed.js';
import type { AdapterDefault } from './seed.js';
import { sourceConfigs } from './schema.js';
import { eq, sql } from 'drizzle-orm';
import { getDb, closeDb } from './connection.js';
import { execFile } from 'child_process';
import { resolve } from 'path';

// Helper: create a mock logger that records calls
function createMockLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

// Helper: create a mock db that records inserts
function createMockDb() {
  const inserted: Array<{ name: string; type: string; config: Record<string, unknown>; enabled: boolean }> = [];
  const mockDb = {
    insert: vi.fn().mockReturnValue({
      values: vi.fn().mockReturnValue({
        onConflictDoUpdate: vi.fn().mockReturnValue({
          execute: vi.fn().mockResolvedValue(undefined),
        }),
      }),
    }),
    select: vi.fn().mockReturnValue({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({
          execute: vi.fn().mockResolvedValue([]),
        }),
      }),
    }),
    _inserted: inserted,
  };
  return mockDb;
}

// ---------------------------------------------------------------------------
// Test K: getAdapterDefaults returns array of 11 with correct fields
// ---------------------------------------------------------------------------
describe('SeedRunner.getAdapterDefaults', () => {
  it('[K] returns array of exactly 11 adapter defaults', () => {
    const logger = createMockLogger();
    const mockDb = createMockDb();
    const runner = new SeedRunner(mockDb as unknown as ReturnType<typeof getDb>, logger as never);
    const defaults = runner.getAdapterDefaults();

    expect(defaults).toHaveLength(11);
    for (const adapter of defaults) {
      expect(adapter).toHaveProperty('name');
      expect(adapter).toHaveProperty('type');
      expect(adapter).toHaveProperty('config');
      expect(adapter).toHaveProperty('requiredEnvVars');
      expect(typeof adapter.name).toBe('string');
      expect(typeof adapter.type).toBe('string');
      expect(Array.isArray(adapter.requiredEnvVars)).toBe(true);
    }
  });

  // Test R: all adapter names are unique
  it('[R] all 11 adapter names are unique', () => {
    const logger = createMockLogger();
    const mockDb = createMockDb();
    const runner = new SeedRunner(mockDb as unknown as ReturnType<typeof getDb>, logger as never);
    const defaults = runner.getAdapterDefaults();
    const names = defaults.map((d) => d.name);
    const uniqueNames = new Set(names);
    expect(uniqueNames.size).toBe(11);
  });

  // Verify exact adapter names match §4.6.4 table
  it('contains exact adapter names from §4.6.4', () => {
    const logger = createMockLogger();
    const mockDb = createMockDb();
    const runner = new SeedRunner(mockDb as unknown as ReturnType<typeof getDb>, logger as never);
    const defaults = runner.getAdapterDefaults();
    const expectedNames = [
      'github', 'github-api', 'hackernews', 'techcrunch', 'theverge',
      'ars', 'aiera', 'almosthuman', 'qbitai', 'openai', 'ai-browser',
    ];
    const names = defaults.map((d) => d.name);
    expect(names.sort()).toEqual(expectedNames.sort());
  });

  // Verify adapter type field is a non-empty string for each adapter
  it('sets type field to a non-empty string for each adapter', () => {
    const logger = createMockLogger();
    const mockDb = createMockDb();
    const runner = new SeedRunner(mockDb as unknown as ReturnType<typeof getDb>, logger as never);
    const defaults = runner.getAdapterDefaults();
    const expectedTypes: Record<string, string> = {
      'github': 'github',
      'github-api': 'github',
      'hackernews': 'hackernews',
      'techcrunch': 'techcrunch',
      'theverge': 'theverge',
      'ars': 'ars',
      'aiera': 'aiera',
      'almosthuman': 'almosthuman',
      'qbitai': 'qbitai',
      'openai': 'openai',
      'ai-browser': 'ai-browser',
    };
    for (const adapter of defaults) {
      expect(adapter.type).toBe(expectedTypes[adapter.name]);
      expect(adapter.type.length).toBeGreaterThan(0);
    }
  });

  // Verify requiredEnvVars per adapter
  it('sets requiredEnvVars correctly per §4.6.4', () => {
    const logger = createMockLogger();
    const mockDb = createMockDb();
    const runner = new SeedRunner(mockDb as unknown as ReturnType<typeof getDb>, logger as never);
    const defaults = runner.getAdapterDefaults();
    const byName = Object.fromEntries(defaults.map((d) => [d.name, d]));

    // Adapters with no env requirements
    for (const name of ['github', 'hackernews', 'techcrunch', 'theverge', 'ars', 'aiera', 'almosthuman', 'qbitai', 'openai']) {
      expect(byName[name].requiredEnvVars).toEqual([]);
    }
    // Adapters with env requirements
    expect(byName['github-api'].requiredEnvVars).toEqual(['GITHUB_TOKEN']);
    expect(byName['ai-browser'].requiredEnvVars).toEqual(['MINIMAX_API_KEY']);
  });
});

// ---------------------------------------------------------------------------
// Test L, N, C, D, E, P, S: resolveEnabled
// ---------------------------------------------------------------------------
describe('SeedRunner.resolveEnabled', () => {
  let runner: SeedRunner;
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    const logger = createMockLogger();
    const mockDb = createMockDb();
    runner = new SeedRunner(mockDb as unknown as ReturnType<typeof getDb>, logger as never);
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  // Test L: empty requiredEnvVars → always enabled
  it('[L] returns true for adapter with empty requiredEnvVars', () => {
    const adapter: AdapterDefault = { name: 'hackernews', type: 'hackernews', config: {}, requiredEnvVars: [] };
    expect(runner.resolveEnabled(adapter)).toBe(true);
  });

  // Test N: all env vars present → true for all adapters
  it('[N] returns true when all required env vars are present and non-empty', () => {
    process.env.GITHUB_TOKEN = 'ghp_test123';
    process.env.MINIMAX_API_KEY = 'mmx_test456';
    const defaults = runner.getAdapterDefaults();
    for (const adapter of defaults) {
      expect(runner.resolveEnabled(adapter)).toBe(true);
    }
  });

  // Test C: GITHUB_TOKEN set, MINIMAX_API_KEY missing
  it('[C] returns true for github-api when GITHUB_TOKEN set, false for ai-browser when MINIMAX_API_KEY missing', () => {
    process.env.GITHUB_TOKEN = 'ghp_test123';
    delete process.env.MINIMAX_API_KEY;

    const defaults = runner.getAdapterDefaults();
    const byName = Object.fromEntries(defaults.map((d) => [d.name, d]));

    expect(runner.resolveEnabled(byName['github-api'])).toBe(true);
    expect(runner.resolveEnabled(byName['ai-browser'])).toBe(false);
  });

  // Test D: GITHUB_TOKEN missing → github-api disabled
  it('[D] returns false for github-api when GITHUB_TOKEN is missing', () => {
    delete process.env.GITHUB_TOKEN;
    delete process.env.MINIMAX_API_KEY;

    const defaults = runner.getAdapterDefaults();
    const byName = Object.fromEntries(defaults.map((d) => [d.name, d]));
    expect(runner.resolveEnabled(byName['github-api'])).toBe(false);
  });

  // Test E: empty string env var treated as missing
  it('[E] returns false when env var is empty string', () => {
    process.env.GITHUB_TOKEN = '';
    const defaults = runner.getAdapterDefaults();
    const byName = Object.fromEntries(defaults.map((d) => [d.name, d]));
    expect(runner.resolveEnabled(byName['github-api'])).toBe(false);
  });

  // Test P: whitespace-only env var treated as present (non-empty string)
  it('[P] returns true when env var is whitespace-only', () => {
    process.env.GITHUB_TOKEN = ' ';
    const defaults = runner.getAdapterDefaults();
    const byName = Object.fromEntries(defaults.map((d) => [d.name, d]));
    expect(runner.resolveEnabled(byName['github-api'])).toBe(true);
  });

  // Test S: nonexistent env var name
  it('[S] returns false for nonexistent env var name', () => {
    const adapter: AdapterDefault = { name: 'test', type: 'test', config: {}, requiredEnvVars: ['NONEXISTENT_VAR_XYZ'] };
    expect(runner.resolveEnabled(adapter)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Tests A, B, I, J, H, M: run() with mocked DB
// ---------------------------------------------------------------------------
describe('SeedRunner.run', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  // Test A: run inserts 11 rows with all env vars set
  it('[A] inserts 11 rows with all env vars set', async () => {
    process.env.GITHUB_TOKEN = 'ghp_test';
    process.env.MINIMAX_API_KEY = 'mmx_test';

    const logger = createMockLogger();
    const insertedNames: string[] = [];
    const mockDb = {
      insert: vi.fn().mockImplementation((table: unknown) => ({
        values: vi.fn().mockImplementation((vals: { name: string }) => ({
          onConflictDoUpdate: vi.fn().mockImplementation((opts: unknown) => {
            insertedNames.push(vals.name);
            return { execute: vi.fn().mockResolvedValue(undefined) };
          }),
        })),
      })),
    };

    const runner = new SeedRunner(mockDb as unknown as ReturnType<typeof getDb>, logger as never);
    await runner.run();

    expect(insertedNames).toHaveLength(11);
    const expectedNames = [
      'github', 'github-api', 'hackernews', 'techcrunch', 'theverge',
      'ars', 'aiera', 'almosthuman', 'qbitai', 'openai', 'ai-browser',
    ];
    expect(insertedNames.sort()).toEqual(expectedNames.sort());
  });

  // Test B: all 11 enabled when all env vars present
  it('[B] all 11 adapters have enabled=true when all env vars present', async () => {
    process.env.GITHUB_TOKEN = 'ghp_test';
    process.env.MINIMAX_API_KEY = 'mmx_test';

    const logger = createMockLogger();
    const enabledValues: boolean[] = [];
    const mockDb = {
      insert: vi.fn().mockImplementation(() => ({
        values: vi.fn().mockImplementation((vals: { enabled: boolean }) => ({
          onConflictDoUpdate: vi.fn().mockImplementation(() => {
            enabledValues.push(vals.enabled);
            return { execute: vi.fn().mockResolvedValue(undefined) };
          }),
        })),
      })),
    };

    const runner = new SeedRunner(mockDb as unknown as ReturnType<typeof getDb>, logger as never);
    await runner.run();

    expect(enabledValues).toHaveLength(11);
    expect(enabledValues.every((e) => e === true)).toBe(true);
  });

  // Test I: summary log with all enabled
  it('[I] logs summary with total:11, enabled:11, disabled:0 when all env vars present', async () => {
    process.env.GITHUB_TOKEN = 'ghp_test';
    process.env.MINIMAX_API_KEY = 'mmx_test';

    const logger = createMockLogger();
    const mockDb = createMockDb();
    const runner = new SeedRunner(mockDb as unknown as ReturnType<typeof getDb>, logger as never);
    await runner.run();

    expect(logger.info).toHaveBeenCalledWith(
      { total: 11, enabled: 11, disabled: 0 },
      'Seeded source configurations',
    );
  });

  // Test J: summary log with correct disabled count
  it('[J] logs summary with total:11, enabled:9, disabled:2 when no API keys set', async () => {
    delete process.env.GITHUB_TOKEN;
    delete process.env.MINIMAX_API_KEY;

    const logger = createMockLogger();
    const mockDb = createMockDb();
    const runner = new SeedRunner(mockDb as unknown as ReturnType<typeof getDb>, logger as never);
    await runner.run();

    expect(logger.info).toHaveBeenCalledWith(
      { total: 11, enabled: 9, disabled: 2 },
      'Seeded source configurations',
    );
  });

  // Test H: warning log for disabled adapter
  it('[H] logs warning for ai-browser when MINIMAX_API_KEY missing', async () => {
    process.env.GITHUB_TOKEN = 'ghp_test';
    delete process.env.MINIMAX_API_KEY;

    const logger = createMockLogger();
    const mockDb = createMockDb();
    const runner = new SeedRunner(mockDb as unknown as ReturnType<typeof getDb>, logger as never);
    await runner.run();

    expect(logger.warn).toHaveBeenCalledWith(
      { adapter: 'ai-browser', missing: ['MINIMAX_API_KEY'] },
      'adapter disabled, missing environment variables',
    );
  });

  // Test empty-string env var in run() context covers line 79 || branch
  it('logs warning with missing env var name when env var is empty string', async () => {
    process.env.GITHUB_TOKEN = '';
    delete process.env.MINIMAX_API_KEY;

    const logger = createMockLogger();
    const mockDb = createMockDb();
    const runner = new SeedRunner(mockDb as unknown as ReturnType<typeof getDb>, logger as never);
    await runner.run();

    // github-api should be disabled and logged with missing GITHUB_TOKEN
    expect(logger.warn).toHaveBeenCalledWith(
      { adapter: 'github-api', missing: ['GITHUB_TOKEN'] },
      'adapter disabled, missing environment variables',
    );
  });

  // Test M: run() propagates database connection error
  it('[M] propagates error when database operation fails', async () => {
    process.env.GITHUB_TOKEN = 'ghp_test';
    process.env.MINIMAX_API_KEY = 'mmx_test';

    const logger = createMockLogger();
    const dbError = new Error('connection refused');
    // Drizzle's onConflictDoUpdate returns a thenable — mock it as a rejected promise
    const mockDb = {
      insert: vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          onConflictDoUpdate: vi.fn().mockRejectedValue(dbError),
        }),
      }),
    };

    const runner = new SeedRunner(mockDb as unknown as ReturnType<typeof getDb>, logger as never);
    await expect(runner.run()).rejects.toThrow('connection refused');
  });
});

// ---------------------------------------------------------------------------
// Tests F, G, O: Integration tests with real PostgreSQL
// ---------------------------------------------------------------------------
describe('SeedRunner integration [real] feature-39 seed', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(async () => {
    process.env = originalEnv;
  });

  // [integration] — requires real DATABASE_URL
  it('[O] upserts one adapter config and verifies row in real DB', async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      // Real test must fail, not skip, when dependency unavailable
      throw new Error('DATABASE_URL not set — real integration test cannot run');
    }

    const { resetDb, closeDb: closeConn } = await import('./connection.js');
    resetDb();
    const db = getDb();

    const logger = createMockLogger();
    const runner = new SeedRunner(db, logger as never);

    // Clean up test data
    await db.delete(sourceConfigs);

    // Upsert one adapter
    const adapter: AdapterDefault = {
      name: 'test-integration-adapter',
      type: 'test',
      config: { foo: 'bar' },
      requiredEnvVars: [],
    };
    await runner.upsertConfig(adapter, true);

    // Verify row exists with correct values
    const rows = await db.select().from(sourceConfigs).where(eq(sourceConfigs.name, 'test-integration-adapter'));
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('test-integration-adapter');
    expect(rows[0].type).toBe('test');
    expect(rows[0].enabled).toBe(true);
    expect(rows[0].config).toEqual({ foo: 'bar' });

    // Cleanup
    await db.delete(sourceConfigs).where(eq(sourceConfigs.name, 'test-integration-adapter'));
    await closeConn();
    resetDb();
  });

  // [integration] Test F: upsert updates existing row (no duplicate)
  it('[F] updates existing row on conflict (no duplicate)', async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      throw new Error('DATABASE_URL not set — real integration test cannot run');
    }

    const { resetDb, closeDb: closeConn } = await import('./connection.js');
    resetDb();
    const db = getDb();

    const logger = createMockLogger();
    const runner = new SeedRunner(db, logger as never);

    // Clean up
    await db.delete(sourceConfigs);

    // Insert initial row with enabled=false
    const adapter: AdapterDefault = {
      name: 'test-upsert-adapter',
      type: 'test',
      config: {},
      requiredEnvVars: ['TEST_TOKEN'],
    };
    await runner.upsertConfig(adapter, false);

    // Verify initial state
    let rows = await db.select().from(sourceConfigs).where(eq(sourceConfigs.name, 'test-upsert-adapter'));
    expect(rows).toHaveLength(1);
    expect(rows[0].enabled).toBe(false);

    // Upsert again with enabled=true
    await runner.upsertConfig(adapter, true);

    // Verify updated (not duplicated)
    rows = await db.select().from(sourceConfigs).where(eq(sourceConfigs.name, 'test-upsert-adapter'));
    expect(rows).toHaveLength(1);
    expect(rows[0].enabled).toBe(true);

    // Cleanup
    await db.delete(sourceConfigs).where(eq(sourceConfigs.name, 'test-upsert-adapter'));
    await closeConn();
    resetDb();
  });

  // [integration] Test G: run twice produces same 11 rows
  it('[G] running seed twice produces exactly 11 rows (idempotent)', async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      throw new Error('DATABASE_URL not set — real integration test cannot run');
    }

    const { resetDb, closeDb: closeConn } = await import('./connection.js');
    resetDb();
    const db = getDb();

    process.env.GITHUB_TOKEN = 'ghp_test';
    process.env.MINIMAX_API_KEY = 'mmx_test';

    const logger = createMockLogger();

    // Clean up
    await db.delete(sourceConfigs);

    // First run
    const runner1 = new SeedRunner(db, logger as never);
    await runner1.run();

    let rows = await db.select().from(sourceConfigs);
    expect(rows).toHaveLength(11);

    // Second run
    const runner2 = new SeedRunner(db, logger as never);
    await runner2.run();

    rows = await db.select().from(sourceConfigs);
    expect(rows).toHaveLength(11);

    // Cleanup
    await db.delete(sourceConfigs);
    await closeConn();
    resetDb();
  });
});

// ---------------------------------------------------------------------------
// Tests for CLI entry point (seed-cli.ts)
// ---------------------------------------------------------------------------
describe('SeedRunner CLI entry point', () => {
  it('executes seed-cli and exits with 0 when DB is available', async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      throw new Error('DATABASE_URL not set — real CLI test cannot run');
    }

    const cliPath = resolve(__dirname, 'seed-cli.ts');
    const result = await new Promise<{ stdout: string; stderr: string; code: number }>((resolvePromise) => {
      execFile(
        'npx',
        ['tsx', cliPath],
        {
          env: { ...process.env, DATABASE_URL: dbUrl, GITHUB_TOKEN: 'test', MINIMAX_API_KEY: 'test' },
          timeout: 30000,
        },
        (err, stdout, stderr) => {
          resolvePromise({
            stdout: stdout ?? '',
            stderr: stderr ?? '',
            code: err && 'code' in err ? (err as NodeJS.ErrnoException & { code?: number }).code ?? 1 : 0,
          });
        },
      );
    });

    // CLI should exit cleanly (code 0)
    expect(result.code).toBe(0);
  });
});
