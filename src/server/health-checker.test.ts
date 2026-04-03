import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import pg from 'pg';
import { HealthChecker } from './health-checker.js';
import { logger } from '../logger/index.js';

// SEC: N/A — internal health probe with no user-facing input (CON-001, single-user system)

describe('HealthChecker', () => {
  let originalKey: string | undefined;

  beforeEach(() => {
    originalKey = process.env.DASHSCOPE_API_KEY;
  });

  afterEach(() => {
    if (originalKey !== undefined) {
      process.env.DASHSCOPE_API_KEY = originalKey;
    } else {
      delete process.env.DASHSCOPE_API_KEY;
    }
  });

  // T01: both components healthy → status: 'ok'
  // [unit]
  it('should return status ok when DB probe resolves and embedding key is set', async () => {
    const pool = { query: vi.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] }) } as unknown as pg.Pool;
    process.env.DASHSCOPE_API_KEY = 'test-key';

    const checker = new HealthChecker(pool, logger);
    const result = await checker.check();

    expect(result.status).toBe('ok');
    expect(result.components.db).toBe('ok');
    expect(result.components.embedding).toBe('ok');
    expect(typeof result.uptime).toBe('number');
    expect(result.uptime).toBeGreaterThanOrEqual(0);
    // Verify the pool was actually queried (not hardcoded)
    expect(pool.query).toHaveBeenCalledWith('SELECT 1');
  });

  // T02: DB probe rejects → status: 'degraded', db: 'error'
  // [unit]
  it('should return degraded with db error when DB query fails with ECONNREFUSED', async () => {
    const pool = { query: vi.fn().mockRejectedValue(new Error('ECONNREFUSED')) } as unknown as pg.Pool;
    process.env.DASHSCOPE_API_KEY = 'test-key';

    const checker = new HealthChecker(pool, logger);
    const result = await checker.check();

    expect(result.status).toBe('degraded');
    expect(result.components.db).toBe('error');
    expect(result.components.embedding).toBe('ok');
    expect(typeof result.uptime).toBe('number');
    expect(result.uptime).toBeGreaterThanOrEqual(0);
  });

  // T03: DASHSCOPE_API_KEY missing → status: 'degraded', embedding: 'error'
  // [unit]
  it('should return degraded with embedding error when API key is undefined', async () => {
    const pool = { query: vi.fn().mockResolvedValue({ rows: [] }) } as unknown as pg.Pool;
    delete process.env.DASHSCOPE_API_KEY;

    const checker = new HealthChecker(pool, logger);
    const result = await checker.check();

    expect(result.status).toBe('degraded');
    expect(result.components.db).toBe('ok');
    expect(result.components.embedding).toBe('error');
    expect(typeof result.uptime).toBe('number');
  });

  // T04: both DB and embedding fail → status: 'degraded', both 'error'
  // [unit]
  it('should return degraded with both errors when DB fails and key is missing', async () => {
    const pool = { query: vi.fn().mockRejectedValue(new Error('connection refused')) } as unknown as pg.Pool;
    delete process.env.DASHSCOPE_API_KEY;

    const checker = new HealthChecker(pool, logger);
    const result = await checker.check();

    expect(result.status).toBe('degraded');
    expect(result.components.db).toBe('error');
    expect(result.components.embedding).toBe('error');
    expect(typeof result.uptime).toBe('number');
  });

  // T05: DASHSCOPE_API_KEY is empty string → embedding 'error' (empty string is falsy)
  // [unit]
  it('should return embedding error when API key is an empty string', async () => {
    const pool = { query: vi.fn().mockResolvedValue({ rows: [] }) } as unknown as pg.Pool;
    process.env.DASHSCOPE_API_KEY = '';

    const checker = new HealthChecker(pool, logger);
    const result = await checker.check();

    expect(result.components.embedding).toBe('error');
    expect(result.status).toBe('degraded');
  });

  // T06: DASHSCOPE_API_KEY single char → embedding 'ok' (truthy, not length > 1)
  // [unit]
  it('should return embedding ok when API key is a single character', async () => {
    const pool = { query: vi.fn().mockResolvedValue({ rows: [] }) } as unknown as pg.Pool;
    process.env.DASHSCOPE_API_KEY = 'x';

    const checker = new HealthChecker(pool, logger);
    const result = await checker.check();

    expect(result.components.embedding).toBe('ok');
  });

  // T10: uptime field is always present as non-negative number even when both fail
  // [unit]
  it('should always include a non-negative numeric uptime field regardless of probe outcome', async () => {
    const pool = { query: vi.fn().mockRejectedValue(new Error('fail')) } as unknown as pg.Pool;
    delete process.env.DASHSCOPE_API_KEY;

    const checker = new HealthChecker(pool, logger);
    const result = await checker.check();

    expect(result).toHaveProperty('uptime');
    expect(typeof result.uptime).toBe('number');
    expect(result.uptime).toBeGreaterThanOrEqual(0);
  });

  // T12: Real DB probe with real pg.Pool → returns 'ok'
  // [integration] [real] feature #33
  it('should return db ok with real PostgreSQL connection via SELECT 1', async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      throw new Error('DATABASE_URL must be set for this integration test');
    }

    const pool = new pg.Pool({ connectionString: dbUrl });
    process.env.DASHSCOPE_API_KEY = 'test-key';

    try {
      const checker = new HealthChecker(pool, logger);
      const result = await checker.check();

      expect(result.components.db).toBe('ok');
      expect(result.status).toBe('ok'); // both probes pass
      expect(result.uptime).toBeGreaterThanOrEqual(0);
    } finally {
      await pool.end();
    }
  });

  // T13: DB probe with bad connection → returns 'error', never throws
  // [integration] [real] feature #33
  it('should return db error without throwing when pool targets a non-existent server', async () => {
    // Port 9999 is not listening → ECONNREFUSED immediately (no long timeout)
    const pool = new pg.Pool({
      connectionString: 'postgresql://invalid:invalid@localhost:9999/nonexistent',
      connectionTimeoutMillis: 2000,
    });
    process.env.DASHSCOPE_API_KEY = 'test-key';

    try {
      const checker = new HealthChecker(pool, logger);
      // Must not throw — check() catches the error internally
      const result = await checker.check();

      expect(result.components.db).toBe('error');
      expect(result.status).toBe('degraded'); // embedding is ok since key is set
      expect(result.components.embedding).toBe('ok');
    } finally {
      await pool.end();
    }
  });
});
