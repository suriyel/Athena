import { describe, it, expect, beforeEach } from 'vitest';

describe('Config module', () => {
  beforeEach(async () => {
    // Reset module state between tests
    const mod = await import('./index.js');
    mod.resetConfig();
  });

  // A1: happy path — loads DATABASE_URL and DASHSCOPE_API_KEY from env
  it('should load DATABASE_URL and DASHSCOPE_API_KEY from env', async () => {
    const { loadConfig } = await import('./index.js');
    const config = loadConfig({
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/athena',
      DASHSCOPE_API_KEY: 'sk-test-key-123',
    });

    expect(config.databaseUrl).toBe('postgresql://user:pass@localhost:5432/athena');
    expect(config.dashscopeApiKey).toBe('sk-test-key-123');
  });

  // A2: happy path — CRON_SCHEDULE defaults to '0 2 * * *'
  it('should default cronSchedule to "0 2 * * *" when not set', async () => {
    const { loadConfig } = await import('./index.js');
    const config = loadConfig({
      DATABASE_URL: 'postgresql://localhost/test',
    });

    expect(config.cronSchedule).toBe('0 2 * * *');
  });

  // A3: happy path — PORT defaults to 3000
  it('should default port to 3000 when not set', async () => {
    const { loadConfig } = await import('./index.js');
    const config = loadConfig({
      DATABASE_URL: 'postgresql://localhost/test',
    });

    expect(config.port).toBe(3000);
  });

  // A4: happy path — DEDUP_THRESHOLD parsed as float
  it('should parse DEDUP_THRESHOLD as float', async () => {
    const { loadConfig } = await import('./index.js');
    const config = loadConfig({
      DATABASE_URL: 'postgresql://localhost/test',
      DEDUP_THRESHOLD: '0.90',
    });

    expect(config.dedupThreshold).toBe(0.90);
  });

  // B1: error — missing DATABASE_URL throws
  it('should throw Error when DATABASE_URL is missing', async () => {
    const { loadConfig } = await import('./index.js');

    expect(() => loadConfig({})).toThrow('DATABASE_URL is required');
  });

  // B2: boundary — PORT='abc' falls back to 3000
  it('should default port to 3000 when PORT is NaN', async () => {
    const { loadConfig } = await import('./index.js');
    const config = loadConfig({
      DATABASE_URL: 'postgresql://localhost/test',
      PORT: 'abc',
    });

    expect(config.port).toBe(3000);
  });

  // B3: boundary — DEDUP_THRESHOLD='abc' falls back to 0.85
  it('should default dedupThreshold to 0.85 when DEDUP_THRESHOLD is NaN', async () => {
    const { loadConfig } = await import('./index.js');
    const config = loadConfig({
      DATABASE_URL: 'postgresql://localhost/test',
      DEDUP_THRESHOLD: 'abc',
    });

    expect(config.dedupThreshold).toBe(0.85);
  });

  // B4: boundary — LOG_LEVEL=debug
  it('should use LOG_LEVEL from env', async () => {
    const { loadConfig } = await import('./index.js');
    const config = loadConfig({
      DATABASE_URL: 'postgresql://localhost/test',
      LOG_LEVEL: 'debug',
    });

    expect(config.logLevel).toBe('debug');
  });

  // B5: boundary — all optional missing, defaults applied
  it('should apply all defaults when optional vars are missing', async () => {
    const { loadConfig } = await import('./index.js');
    const config = loadConfig({
      DATABASE_URL: 'postgresql://localhost/test',
    });

    expect(config.dashscopeApiKey).toBe('');
    expect(config.githubToken).toBe('');
    expect(config.cronSchedule).toBe('0 2 * * *');
    expect(config.port).toBe(3000);
    expect(config.logLevel).toBe('info');
    expect(config.dedupThreshold).toBe(0.85);
  });

  // C1: singleton — getConfig returns cached config
  it('should return cached config from getConfig after loadConfig', async () => {
    const { loadConfig, getConfig } = await import('./index.js');
    const config1 = loadConfig({
      DATABASE_URL: 'postgresql://localhost/test',
    });
    const config2 = getConfig();

    expect(config2).toBe(config1);
  });

  // C2: error — getConfig before loadConfig throws
  it('should throw when getConfig called before loadConfig', async () => {
    const { getConfig } = await import('./index.js');

    expect(() => getConfig()).toThrow('Config not loaded');
  });

  // [integration] feature #3 — verify config loads from real .env
  it('should load config from real process.env when DATABASE_URL is set', async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      console.log('[integration] skipped — DATABASE_URL not set');
      return;
    }

    const { loadConfig, resetConfig } = await import('./index.js');
    resetConfig();
    const config = loadConfig();

    expect(config.databaseUrl).toBe(dbUrl);
    expect(config.port).toBeTypeOf('number');
    expect(config.dedupThreshold).toBeTypeOf('number');
  });
});
