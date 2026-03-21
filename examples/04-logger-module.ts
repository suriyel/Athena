/**
 * Example: Logger Module (Feature #4)
 *
 * Demonstrates pino-based JSON structured logging.
 * Run: npx tsx examples/04-logger-module.ts
 */
import { createLogger } from '../src/logger/index.js';

console.log('=== Logger Module Demo ===\n');

// Create logger at info level
const log = createLogger({ level: 'info' });

console.log('--- Info level (default) ---');
log.info('Server started');
log.info({ port: 3000, env: 'development' }, 'Listening');
log.debug('This debug message will NOT appear at info level');

console.log('\n--- Debug level ---');
const debugLog = createLogger({ level: 'debug' });
debugLog.debug('This debug message WILL appear');
debugLog.info({ key: 'value' }, 'Info also appears at debug level');

console.log('\n--- Warn level ---');
const warnLog = createLogger({ level: 'warn' });
warnLog.info('This info message will NOT appear at warn level');
warnLog.warn('This warning WILL appear');
warnLog.error({ err: 'something failed' }, 'Error also appears');

console.log('\nLogger module working correctly.');
