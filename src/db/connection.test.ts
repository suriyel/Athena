import { describe, it, expect, beforeEach, afterEach } from 'vitest';

describe('DB Connection', () => {
  const originalEnv = process.env.DATABASE_URL;

  beforeEach(async () => {
    // Reset singleton state between tests by importing fresh module
    // We'll use dynamic imports with cache busting via resetDb
  });

  afterEach(async () => {
    // Restore original env
    if (originalEnv !== undefined) {
      process.env.DATABASE_URL = originalEnv;
    } else {
      delete process.env.DATABASE_URL;
    }
  });

  // Test B1: getDb() throws when no DATABASE_URL
  it('should throw Error when no DATABASE_URL and no connectionString', async () => {
    const { getDb, resetDb } = await import('./connection.js');
    resetDb(); // ensure clean state
    delete process.env.DATABASE_URL;

    expect(() => getDb()).toThrow('DATABASE_URL is not configured');
  });

  // Test B2: closeDb() without prior getDb() is a no-op
  it('should not throw when closeDb() called without prior getDb()', async () => {
    const { closeDb, resetDb } = await import('./connection.js');
    resetDb();

    await expect(closeDb()).resolves.toBeUndefined();
  });

  // Test C1: getDb(explicit) uses provided string
  it('should accept explicit connectionString parameter', async () => {
    const { getDb, resetDb } = await import('./connection.js');
    resetDb();
    delete process.env.DATABASE_URL;

    // Should NOT throw because explicit string is provided
    const db = getDb('postgresql://test:test@localhost:5432/test_athena');
    expect(db).toBeDefined();

    // Clean up
    const { closeDb } = await import('./connection.js');
    await closeDb();
  });

  // Verify schema is bound to drizzle instance
  it('should bind schema to drizzle instance for typed queries', async () => {
    const { getDb, closeDb, resetDb } = await import('./connection.js');
    resetDb();
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test_athena';

    const db = getDb();
    // The 'query' property exists only when schema is passed to drizzle()
    expect(db.query).toBeDefined();
    expect(db.query.contents).toBeDefined();
    expect(db.query.starHistory).toBeDefined();
    expect(db.query.sourceConfigs).toBeDefined();
    expect(db.query.pipelineRuns).toBeDefined();

    await closeDb();
  });

  // Test C2: getDb() returns singleton (same instance)
  it('should return the same instance on repeated calls (singleton)', async () => {
    const { getDb, resetDb } = await import('./connection.js');
    resetDb();
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test_athena';

    const db1 = getDb();
    const db2 = getDb();

    expect(db1).toBe(db2); // referential equality

    const { closeDb } = await import('./connection.js');
    await closeDb();
  });

  // Test C3: closeDb() then getDb() creates new instance
  it('should create new instance after closeDb() resets singleton', async () => {
    const { getDb, closeDb, resetDb } = await import('./connection.js');
    resetDb();
    process.env.DATABASE_URL = 'postgresql://test:test@localhost:5432/test_athena';

    const db1 = getDb();
    await closeDb();
    const db2 = getDb();

    expect(db1).not.toBe(db2); // different instances

    await closeDb();
  });

  // [integration] feature #2 — uses real test database
  describe('real database connectivity', () => {
    it('should connect to real PostgreSQL and verify pgvector extension', async () => {
      const dbUrl = process.env.DATABASE_URL;
      if (!dbUrl) {
        console.log('[integration] skipped — DATABASE_URL not set');
        return;
      }

      const { getDb, closeDb, resetDb } = await import('./connection.js');
      resetDb();

      const db = getDb(dbUrl);
      expect(db).toBeDefined();

      // Verify we can execute a query
      const { sql } = await import('drizzle-orm');
      const result = await db.execute(sql`SELECT 1 as test_val`);
      expect(result.rows).toBeDefined();
      expect(result.rows.length).toBe(1);
      expect(result.rows[0].test_val).toBe(1);

      // Verify pgvector extension is available
      const pgvResult = await db.execute(
        sql`SELECT extname FROM pg_extension WHERE extname = 'vector'`
      );
      expect(pgvResult.rows.length).toBe(1);
      expect(pgvResult.rows[0].extname).toBe('vector');

      await closeDb();
    });
  });
});
