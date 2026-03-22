/**
 * Example: GitHubTrendingAdapter (Feature #13)
 *
 * Demonstrates scraping GitHub Trending page to extract
 * trending repositories as RawItem[].
 * Run: npx tsx examples/13-github-trending-adapter.ts
 */
import { GitHubTrendingAdapter } from '../src/adapters/github-trending-adapter.js';
import type { SourceConfig } from '../src/adapters/types.js';
import { fetch } from 'undici';

async function main() {
  console.log('=== GitHub Trending Adapter Demo ===\n');

  const adapter = new GitHubTrendingAdapter(fetch as any);

  const config: SourceConfig = {
    id: 1,
    name: 'github-trending',
    type: 'github',
    enabled: true,
    config: {},
    createdAt: new Date(),
  };

  console.log('Fetching github.com/trending...\n');
  const items = await adapter.fetch(config);

  console.log(`Found ${items.length} trending repositories:\n`);
  items.slice(0, 5).forEach((item, i) => {
    console.log(`${i + 1}. ${item.title}`);
    console.log(`   URL: ${item.url}`);
    console.log(`   Description: ${item.content.substring(0, 80)}${item.content.length > 80 ? '...' : ''}`);
    console.log(`   Stars: ${(item.metadata.stars as number).toLocaleString()}`);
    console.log(`   Language: ${item.metadata.language ?? 'N/A'}`);
    console.log(`   Today: +${item.metadata.todayStars} stars\n`);
  });

  console.log('=== Demo Complete ===');
}

main().catch(console.error);
