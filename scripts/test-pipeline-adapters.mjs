import 'dotenv/config';
import { getDb } from '../src/db/connection.js';
import { sourceConfigs } from '../src/db/schema.js';
import { SourceConfigRepository } from '../src/repositories/source-config-repository.js';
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

// Simulate what the pipeline does: use SourceConfigRepository
const sourceConfigRepo = new SourceConfigRepository(db);

console.log('=== Simulating Pipeline Adapter Registry ===');
const enabledAdapters = await sourceConfigRepo.findEnabled();
console.log('Enabled configs count:', enabledAdapters.length);

for (const config of enabledAdapters) {
  const adapter = adapters[config.name];
  if (!adapter) {
    console.log(`[${config.name}] NO ADAPTER — skipping`);
    continue;
  }
  
  // This is EXACTLY what processSource calls
  try {
    console.log(`[${config.name}] fetch(${config.name})...`);
    const items = await adapter.fetch({
      id: config.id,
      name: config.name,
      type: config.type,
      enabled: config.enabled,
      config: config.config,  // <-- this is the key: config.config, not config
      createdAt: config.createdAt,
    });
    console.log(`[${config.name}] OK — ${items.length} items`);
  } catch (err) {
    console.log(`[${config.name}] FAILED: ${err.message}`);
  }
}

process.exit(0);
