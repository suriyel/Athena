/**
 * Example: Default Source Config Seeding (Feature #39)
 *
 * Demonstrates the SeedRunner which inserts default enabled configurations
 * for all 11 built-in adapters into the source_configs table. Adapters that
 * require API keys are disabled with a warning log when the key is missing.
 * The seeding is idempotent (upsert behavior).
 *
 * Prerequisites:
 * - PostgreSQL database with pgvector extension running
 * - DATABASE_URL environment variable configured
 * - Optional: GITHUB_TOKEN, MINIMAX_API_KEY for enabling protected adapters
 *
 * Run: npx tsx examples/39-default-source-config-seeding.ts
 *
 * Alternatively, use the CLI shortcut:
 *   npm run db:seed
 */

import 'dotenv/config';
import { getDb, closeDb } from '../src/db/connection.js';
import { SeedRunner } from '../src/db/seed.js';
import { logger } from '../src/logger/index.js';

async function main() {
  console.log('=== Default Source Config Seeding Demo ===\n');

  // Step 1: Initialize database connection
  const db = getDb();
  const runner = new SeedRunner(db, logger);

  // Step 2: Inspect the 11 built-in adapter defaults
  const defaults = runner.getAdapterDefaults();
  console.log(`Built-in adapters (${defaults.length}):\n`);
  for (const adapter of defaults) {
    const enabled = runner.resolveEnabled(adapter);
    const requiresKey = adapter.requiredEnvVars.length > 0;
    const status = enabled ? 'ENABLED' : 'DISABLED';
    const keyInfo = requiresKey
      ? `(requires: ${adapter.requiredEnvVars.join(', ')})`
      : '(no keys required)';
    console.log(`  ${adapter.name.padEnd(14)} type=${adapter.type.padEnd(12)} ${status.padEnd(8)} ${keyInfo}`);
  }
  console.log();

  // Step 3: Run the seed (idempotent upsert)
  console.log('Running seed...\n');
  await runner.run();
  console.log('Seed complete.\n');

  // Step 4: Run seed again to demonstrate idempotency
  console.log('Running seed again (idempotency check)...\n');
  await runner.run();
  console.log('Second seed complete (no duplicates created).\n');

  // Step 5: Show how environment variables affect enabled status
  console.log('--- Environment variable behavior ---');
  const githubApiAdapter = defaults.find(a => a.name === 'github-api')!;
  const aiBrowserAdapter = defaults.find(a => a.name === 'ai-browser')!;
  console.log(`  github-api:  GITHUB_TOKEN=${process.env.GITHUB_TOKEN ? 'SET' : 'NOT SET'} => ${runner.resolveEnabled(githubApiAdapter) ? 'ENABLED' : 'DISABLED'}`);
  console.log(`  ai-browser:  MINIMAX_API_KEY=${process.env.MINIMAX_API_KEY ? 'SET' : 'NOT SET'} => ${runner.resolveEnabled(aiBrowserAdapter) ? 'ENABLED' : 'DISABLED'}`);
  console.log();

  // Cleanup
  await closeDb();
  console.log('Database connection closed.');
  console.log('\n=== Demo Complete ===');
}

main().catch((err) => {
  console.error('Error:', err.message);
  console.error('\nTroubleshooting:');
  console.error('  1. Ensure PostgreSQL is running with pgvector extension');
  console.error('  2. Set DATABASE_URL in .env (e.g., postgresql://user:pass@localhost:5432/athena)');
  process.exit(1);
});
