/**
 * Example: ArsAdapter (Feature #23)
 *
 * Demonstrates the ArsAdapter which scrapes Ars Technica AI/tech
 * section using CSS selectors from config. Follows the GenericBlogAdapter
 * pattern per system design §4.3.3.
 *
 * Run: npx tsx examples/23-ars-adapter.ts
 */

import { ArsAdapter } from '../src/adapters/ars-adapter.js';
import type { SourceConfig } from '../src/adapters/types.js';

const SAMPLE_HTML = `
<html><body>
  <article class="card">
    <h2 class="card-title"><a href="https://arstechnica.com/ai/2026/03/chip-wars">AI Chip Wars Intensify</a></h2>
    <div class="card-excerpt">NVIDIA, AMD, and Intel compete for AI training dominance.</div>
    <span class="card-author">Dan Goodin</span>
    <time class="card-date">March 22, 2026</time>
  </article>
  <article class="card">
    <h2 class="card-title"><a href="/ai/2026/03/open-source-llm">Open Source LLMs Hit a New Milestone</a></h2>
    <div class="card-excerpt">Community-driven models now rival proprietary offerings.</div>
    <span class="card-author">Sam Axon</span>
    <time class="card-date">March 21, 2026</time>
  </article>
</body></html>`;

const fakeFetch = async (url: string) => {
  console.log(`[fetch] GET ${url}`);
  return { ok: true, status: 200, statusText: 'OK', text: async () => SAMPLE_HTML };
};

async function main() {
  const adapter = new ArsAdapter(fakeFetch as any);

  console.log('=== ArsAdapter Demo ===\n');
  console.log(`Adapter name: ${adapter.name}, type: ${adapter.type}\n`);

  const config: SourceConfig = {
    id: 1, name: 'arstechnica', type: 'news', enabled: true,
    config: {
      url: 'https://arstechnica.com/ai/',
      selectors: {
        article: 'article.card',
        title: '.card-title',
        content: '.card-excerpt',
        author: '.card-author',
        date: '.card-date',
      },
    },
    createdAt: new Date(),
  };

  const items = await adapter.fetch(config);
  console.log(`Extracted ${items.length} articles:\n`);
  for (const item of items) {
    console.log(`  Title:  ${item.title}`);
    console.log(`  URL:    ${item.url}`);
    console.log(`  Excerpt: ${item.content}`);
    console.log(`  Author: ${item.metadata.author}, Date: ${item.metadata.date}`);
    console.log();
  }

  // Error: missing selectors
  console.log('--- Error: missing selectors ---');
  try {
    await adapter.fetch({ ...config, config: {} });
  } catch (err: any) {
    console.log(`Error: ${err.message}`);
  }

  console.log('\nDone.');
}

main().catch(console.error);
