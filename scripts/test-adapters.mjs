import 'dotenv/config';
import { getDb } from '../src/db/connection.js';
import { sourceConfigs } from '../src/db/schema.js';
import { createProxyFetch } from '../src/utils/proxy-fetch.js';
import { HackerNewsAdapter } from '../src/adapters/hackernews-adapter.js';
import { ArsAdapter } from '../src/adapters/ars-adapter.js';
import { AieraAdapter } from '../src/adapters/aiera-adapter.js';
import { AlmostHumanAdapter } from '../src/adapters/almosthuman-adapter.js';
import { QbitaiAdapter } from '../src/adapters/qbitai-adapter.js';
import { GitHubTrendingAdapter } from '../src/adapters/github-trending-adapter.js';

const db = getDb();
const proxyFetch = createProxyFetch();

const adapters = {
  hackernews: new HackerNewsAdapter(proxyFetch),
  arstechnica: new ArsAdapter(proxyFetch),
  aiera: new AieraAdapter(proxyFetch),
  almosthuman: new AlmostHumanAdapter(proxyFetch),
  qbitai: new QbitaiAdapter(proxyFetch),
  'github-trending': new GitHubTrendingAdapter(proxyFetch),
};

const configs = await db.select().from(sourceConfigs);
console.log('=== DB Source Configs ===');
for (const c of configs) {
  console.log(`[${c.name}] enabled=${c.enabled} config=${JSON.stringify(c.config).slice(0,80)}`);
}

console.log('\n=== Testing Each Adapter ===');
for (const config of configs) {
  const adapter = adapters[config.name];
  if (!adapter) {
    console.log(`[${config.name}] NO ADAPTER REGISTERED — skipping`);
    continue;
  }
  try {
    console.log(`[${config.name}] fetching...`);
    const items = await adapter.fetch({ ...config, config: config.config });
    console.log(`[${config.name}] OK — ${items.length} items`);
    if (items.length > 0) console.log(`  first: ${items[0].title?.slice(0,60)}`);
  } catch (err) {
    console.log(`[${config.name}] FAILED: ${err.message}`);
  }
}

process.exit(0);
