import { describe, it, expect } from 'vitest';
import { Writable } from 'stream';
import pino from 'pino';
import { createLogger, logger, resolveLogLevel } from './index.js';

/**
 * Helper: capture pino log output to a string buffer.
 */
function captureOutput(
  level: string,
  fn: (logger: pino.Logger) => void
): string[] {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(chunk.toString().trim());
      callback();
    },
  });
  const log = createLogger({ level, destination: stream });
  fn(log);
  return lines;
}

function makeStream(): { stream: Writable; lines: string[] } {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(chunk.toString().trim());
      callback();
    },
  });
  return { stream, lines };
}

describe('Logger module', () => {
  // A1: happy path — info level produces JSON with msg, level, key, timestamp
  it('should output valid JSON with level, msg, context fields, and timestamp at info level', () => {
    const lines = captureOutput('info', (log) => {
      log.info({ key: 'value' }, 'test message');
    });

    expect(lines.length).toBe(1);
    const parsed = JSON.parse(lines[0]);
    expect(parsed.level).toBe(30); // pino level number for info
    expect(parsed.msg).toBe('test message');
    expect(parsed.key).toBe('value');
    expect(parsed.time).toBeDefined();
    expect(typeof parsed.time).toBe('number');
  });

  // A2: happy path — debug level output when LOG_LEVEL=debug
  it('should output debug messages when level is debug', () => {
    const lines = captureOutput('debug', (log) => {
      log.debug('detail');
    });

    expect(lines.length).toBe(1);
    const parsed = JSON.parse(lines[0]);
    expect(parsed.level).toBe(20); // pino level number for debug
    expect(parsed.msg).toBe('detail');
  });

  // B1: boundary — info message suppressed at warn level
  it('should suppress info messages when level is warn', () => {
    const lines = captureOutput('warn', (log) => {
      log.info('test');
    });

    expect(lines.length).toBe(0);
  });

  // B2: boundary — default level is info when no options provided
  it('should default to info level when createLogger called with no options', () => {
    const { stream, lines } = makeStream();
    // Call with no options at all — tests optional chaining path
    const log = createLogger({ destination: stream });
    log.info('default test');
    log.debug('should not appear');

    expect(lines.length).toBe(1);
    const parsed = JSON.parse(lines[0]);
    expect(parsed.msg).toBe('default test');
  });

  // Verify the logger level is actually respected (kills pino({}) mutation)
  it('should create logger with correct level property', () => {
    const { stream } = makeStream();
    const log = createLogger({ level: 'warn', destination: stream });
    expect(log.level).toBe('warn');

    const log2 = createLogger({ level: 'debug', destination: stream });
    expect(log2.level).toBe('debug');
  });

  // Verify createLogger without destination creates a logger (uses stdout)
  it('should create logger without destination (uses stdout)', () => {
    const log = createLogger({ level: 'error' });
    expect(log).toBeDefined();
    expect(log.level).toBe('error');
    expect(typeof log.info).toBe('function');
  });

  // Verify createLogger with no arguments at all (kills optional chaining mutations)
  it('should create logger with no arguments defaulting to info', () => {
    const log = createLogger();
    expect(log).toBeDefined();
    expect(log.level).toBe('info');
  });

  // Verify logger can be created without destination and writes to stdout
  it('should not throw when creating logger without destination', () => {
    expect(() => createLogger({ level: 'warn' })).not.toThrow();
    const log = createLogger({ level: 'warn' });
    // Should be a functional logger even without destination
    expect(log.level).toBe('warn');
    // Calling log methods should not throw
    expect(() => log.warn('test')).not.toThrow();
  });

  // B3: boundary — output is valid JSON
  it('should produce valid parseable JSON output', () => {
    const lines = captureOutput('info', (log) => {
      log.info('json test');
      log.warn({ extra: 123 }, 'warning test');
    });

    expect(lines.length).toBe(2);
    for (const line of lines) {
      expect(() => JSON.parse(line)).not.toThrow();
    }
  });

  // Verify resolveLogLevel returns correct value
  it('should resolve log level from LOG_LEVEL env or default to info', () => {
    const originalLevel = process.env.LOG_LEVEL;
    try {
      delete process.env.LOG_LEVEL;
      expect(resolveLogLevel()).toBe('info');

      process.env.LOG_LEVEL = 'warn';
      expect(resolveLogLevel()).toBe('warn');

      process.env.LOG_LEVEL = 'debug';
      expect(resolveLogLevel()).toBe('debug');
    } finally {
      if (originalLevel !== undefined) {
        process.env.LOG_LEVEL = originalLevel;
      } else {
        delete process.env.LOG_LEVEL;
      }
    }
  });

  // [integration] feature #4 — verify exported singleton logger works
  it('should export a working logger singleton with correct level', () => {
    expect(logger).toBeDefined();
    expect(typeof logger.info).toBe('function');
    expect(typeof logger.warn).toBe('function');
    expect(typeof logger.error).toBe('function');
    expect(typeof logger.debug).toBe('function');
    // Singleton should have a valid level string (info or whatever LOG_LEVEL is set to)
    expect(typeof logger.level).toBe('string');
    expect(logger.level.length).toBeGreaterThan(0);
    // Default level should be 'info' when LOG_LEVEL is not set
    if (!process.env.LOG_LEVEL) {
      expect(logger.level).toBe('info');
    }
  });
});
