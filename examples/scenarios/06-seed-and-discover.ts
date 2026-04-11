/**
 * Scenario 06: Seed and Discover — Bootstrap to Search
 *
 * Demonstrates the full bootstrap workflow for a fresh Athena deployment:
 * 1. Seed the database with default source configurations (SeedRunner)
 * 2. Verify which adapters are enabled based on environment variables
 * 3. Connect to Athena via MCP and perform semantic search
 *
 * This is the recommended onboarding flow for new deployments:
 *   npm run db:seed  →  npm run dev  →  search via MCP
 *
 * Prerequisites:
 * 1. Fresh PostgreSQL database with pgvector extension
 * 2. DATABASE_URL, DASHSCOPE_API_KEY configured
 * 3. Optional: GITHUB_TOKEN, MINIMAX_API_KEY for additional adapters
 * 4. Athena server NOT running yet (seed first, then start)
 *
 * Use case: DevOps engineer setting up Athena for the first time
 *
 * Run: npx tsx examples/scenarios/06-seed-and-discover.ts
 */

import 'dotenv/config';
import { getDb, closeDb } from '../../src/db/connection.js';
import { SeedRunner } from '../../src/db/seed.js';
import { logger } from '../../src/logger/index.js';
import { sourceConfigs } from '../../src/db/schema.js';
import { eq } from 'drizzle-orm';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const ATHENA_URL = process.env.ATHENA_URL || 'http://localhost:3000/mcp';

async function seedPhase() {
  console.log('=== Phase 1: Database Seeding ===\n');

  const db = getDb();
  const runner = new SeedRunner(db, logger);

  // Step 1: Check adapter defaults before seeding
  const defaults = runner.getAdapterDefaults();
  console.log(`[Step 1] Reviewing ${defaults.length} built-in adapters...\n`);

  const summary = defaults.map(adapter => {
    const enabled = runner.resolveEnabled(adapter);
    return { name: adapter.name, enabled, requiresKeys: adapter.requiredEnvVars };
  });

  const enabledAdapters = summary.filter(a => a.enabled);
  const disabledAdapters = summary.filter(a => !a.enabled);

  console.log(`  Enabled (${enabledAdapters.length}):`);
  for (const a of enabledAdapters) {
    console.log(`    - ${a.name}`);
  }

  if (disabledAdapters.length > 0) {
    console.log(`  Disabled (${disabledAdapters.length}):`);
    for (const a of disabledAdapters) {
      console.log(`    - ${a.name} (missing: ${a.requiresKeys.join(', ')})`);
    }
  }
  console.log();

  // Step 2: Run the seed
  console.log('[Step 2] Running database seed...\n');
  await runner.run();
  console.log('Seed complete.\n');

  // Step 3: Verify seeded records
  console.log('[Step 3] Verifying seeded records...\n');
  const allConfigs = await db.select().from(sourceConfigs);
  console.log(`  source_configs table has ${allConfigs.length} rows:`);
  for (const row of allConfigs) {
    console.log(`    - ${row.name.padEnd(14)} enabled=${row.enabled}`);
  }
  console.log();

  await closeDb();
  return enabledAdapters.length;
}

async function discoverPhase(enabledCount: number) {
  console.log('=== Phase 2: MCP Discovery ===\n');

  // Step 4: Connect to running Athena server
  console.log(`[Step 4] Connecting to Athena at ${ATHENA_URL}...`);
  console.log('  (Ensure Athena server is running: npm run dev)\n');

  const client = new Client(
    { name: 'seed-discover-client', version: '1.0.0' },
    { capabilities: {} }
  );

  const transport = new StreamableHTTPClientTransport(new URL(ATHENA_URL));
  await client.connect(transport);
  console.log('Connected!\n');

  try {
    // Step 5: List tools
    console.log('[Step 5] Available MCP tools:');
    const toolsResponse = await client.listTools();
    for (const tool of toolsResponse.tools) {
      console.log(`  - ${tool.name}: ${tool.description}`);
    }
    console.log();

    // Step 6: Search for AI-related content
    console.log('[Step 6] Searching for "large language model"...');
    const searchResult = await client.callTool({
      name: 'search_context',
      arguments: { query: 'large language model', limit: 5, offset: 0 },
    });
    const searchData = JSON.parse(searchResult.content[0].text);
    console.log(`  Found ${searchData.total} results`);
    for (const item of searchData.results.slice(0, 3)) {
      console.log(`    - [${item.similarity.toFixed(2)}] ${item.title}`);
    }
    console.log();

    console.log('=== Bootstrap Complete ===');
    console.log(`\nSummary:`);
    console.log(`  - Seeded ${enabledCount} enabled adapters into source_configs`);
    console.log(`  - Connected to Athena MCP server successfully`);
    console.log(`  - Semantic search returned ${searchData.total} results`);
    console.log(`\nNext steps:`);
    console.log(`  - Schedule daily pipeline runs for data collection`);
    console.log(`  - Set GITHUB_TOKEN and MINIMAX_API_KEY to enable more adapters`);
    console.log(`  - Re-run 'npm run db:seed' after adding env vars (idempotent)`);

  } finally {
    await client.close();
    console.log('\nConnection closed.');
  }
}

async function main() {
  console.log('=== Athena Seed and Discover Scenario ===\n');

  // Phase 1: Seed the database
  const enabledCount = await seedPhase();

  // Phase 2: Connect and discover via MCP
  await discoverPhase(enabledCount);
}

main().catch((err) => {
  console.error('Error:', err.message);
  console.error('\nTroubleshooting:');
  console.error('  1. Ensure PostgreSQL is running with pgvector extension');
  console.error('  2. Set DATABASE_URL in .env');
  console.error('  3. Start Athena server: npm run dev');
  process.exit(1);
});
