/**
 * Example: Config Module (Feature #3)
 *
 * Demonstrates loading configuration with defaults and validation.
 * Run: npx tsx examples/03-config-module.ts
 */
import { loadConfig, getConfig, resetConfig } from '../src/config/index.js';

// Example 1: Load with all defaults (only DATABASE_URL required)
console.log('=== Example 1: Minimal config (defaults) ===');
const config = loadConfig({
  DATABASE_URL: 'postgresql://user:pass@localhost:5432/athena',
});

console.log(`  databaseUrl: ${config.databaseUrl}`);
console.log(`  dashscopeApiKey: "${config.dashscopeApiKey}" (empty = not set)`);
console.log(`  cronSchedule: ${config.cronSchedule}`);
console.log(`  port: ${config.port}`);
console.log(`  logLevel: ${config.logLevel}`);
console.log(`  dedupThreshold: ${config.dedupThreshold}`);

// Example 2: Singleton access
console.log('\n=== Example 2: Singleton access ===');
const same = getConfig();
console.log(`  Same instance: ${same === config}`);

// Example 3: Custom values
resetConfig();
console.log('\n=== Example 3: Custom values ===');
const custom = loadConfig({
  DATABASE_URL: 'postgresql://prod:secret@db.example.com:5432/athena_prod',
  DASHSCOPE_API_KEY: 'sk-prod-key',
  CRON_SCHEDULE: '0 4 * * *',
  PORT: '8080',
  LOG_LEVEL: 'warn',
  DEDUP_THRESHOLD: '0.92',
});

console.log(`  port: ${custom.port}`);
console.log(`  cronSchedule: ${custom.cronSchedule}`);
console.log(`  logLevel: ${custom.logLevel}`);
console.log(`  dedupThreshold: ${custom.dedupThreshold}`);

// Example 4: Error handling
resetConfig();
console.log('\n=== Example 4: Missing DATABASE_URL ===');
try {
  loadConfig({});
} catch (err) {
  console.log(`  Error: ${(err as Error).message}`);
}

console.log('\nConfig module working correctly.');
