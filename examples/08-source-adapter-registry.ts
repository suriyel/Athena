/**
 * Example: SourceAdapter interface + Registry (Feature #8)
 *
 * Demonstrates adapter registration and config-driven adapter retrieval.
 * Note: Requires a running PostgreSQL with source_configs table.
 * Run: npx tsx examples/08-source-adapter-registry.ts
 */
import { getDb, closeDb } from '../src/db/index.js';
import { sourceConfigs } from '../src/db/schema.js';
import { SourceConfigRepository } from '../src/repositories/source-config-repository.js';
import { SourceAdapterRegistry } from '../src/adapters/source-adapter-registry.js';
import type { SourceAdapter, SourceConfig, RawItem } from '../src/adapters/types.js';
import { eq } from 'drizzle-orm';
import 'dotenv/config';

// A sample adapter implementing the SourceAdapter interface
const demoAdapter: SourceAdapter = {
  name: 'demo-news',
  type: 'news',
  async fetch(_config: SourceConfig): Promise<RawItem[]> {
    return [
      {
        title: 'AI breakthrough announced',
        url: 'https://example.com/ai-news-1',
        content: 'Researchers have achieved a new milestone in AI...',
        metadata: { author: 'Jane Doe', category: 'tech' },
      },
    ];
  },
};

async function main() {
  console.log('=== SourceAdapter Registry Demo ===\n');

  const db = getDb();
  const configRepo = new SourceConfigRepository(db);
  const registry = new SourceAdapterRegistry(configRepo);

  // Clean up any previous demo data
  await db.delete(sourceConfigs).where(eq(sourceConfigs.name, 'demo-news'));

  // 1. Insert a source config into the database
  console.log('1. Inserting source config for "demo-news"...');
  await db.insert(sourceConfigs).values({
    name: 'demo-news',
    type: 'news',
    enabled: true,
    config: { url: 'https://example.com/feed', selectors: { title: '.headline' } },
  });
  console.log('   ✓ Config inserted\n');

  // 2. Register the adapter
  console.log('2. Registering demo-news adapter...');
  registry.register(demoAdapter);
  console.log('   ✓ Adapter registered\n');

  // 3. Get enabled adapters
  console.log('3. Calling getEnabledAdapters()...');
  const enabled = await registry.getEnabledAdapters();
  console.log(`   ✓ Found ${enabled.length} enabled adapter(s):`);
  for (const { adapter, config } of enabled) {
    console.log(`     - ${adapter.name} (type: ${adapter.type}, config: ${JSON.stringify(config.config)})`);
  }
  console.log();

  // 4. Call fetch on the adapter
  console.log('4. Calling adapter.fetch(config)...');
  const items = await enabled[0].adapter.fetch(enabled[0].config);
  console.log(`   ✓ Fetched ${items.length} item(s):`);
  for (const item of items) {
    console.log(`     - title: "${item.title}"`);
    console.log(`       url: ${item.url}`);
    console.log(`       metadata: ${JSON.stringify(item.metadata)}`);
  }
  console.log();

  // Cleanup
  await db.delete(sourceConfigs).where(eq(sourceConfigs.name, 'demo-news'));
  await closeDb();
  console.log('=== Demo Complete ===');
}

main().catch((err) => {
  console.error('Demo failed:', err);
  process.exit(1);
});
