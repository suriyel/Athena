/**
 * Example: TheVergeAdapter (Feature #22)
 *
 * Demonstrates the TheVergeAdapter which scrapes The Verge AI/tech
 * section using CSS selectors from config. Follows the GenericBlogAdapter
 * pattern per system design §4.3.3.
 *
 * Run: npx tsx examples/22-theverge-adapter.ts
 */

import { TheVergeAdapter } from '../src/adapters/theverge-adapter.js';
import type { SourceConfig } from '../src/adapters/types.js';

const SAMPLE_HTML = `
<html><body>
  <div class="article-card">
    <h2 class="article-title"><a href="https://www.theverge.com/2026/03/ai-revolution">The AI Revolution Is Here</a></h2>
    <div class="article-excerpt">A deep look at how artificial intelligence is reshaping every industry.</div>
    <span class="article-author">Alex Park</span>
    <time class="article-date">March 22, 2026</time>
  </div>
  <div class="article-card">
    <h2 class="article-title"><a href="/2026/03/robot-companions">Robot Companions Are Getting Smarter</a></h2>
    <div class="article-excerpt">New generation of home robots understands context.</div>
    <span class="article-author">Jordan Lee</span>
    <time class="article-date">March 21, 2026</time>
  </div>
</body></html>`;

const fakeFetch = async (url: string) => {
  console.log(`[fetch] GET ${url}`);
  return { ok: true, status: 200, statusText: 'OK', text: async () => SAMPLE_HTML };
};

async function main() {
  const adapter = new TheVergeAdapter(fakeFetch as any);

  console.log('=== TheVergeAdapter Demo ===\n');
  console.log(`Adapter name: ${adapter.name}, type: ${adapter.type}\n`);

  const config: SourceConfig = {
    id: 1, name: 'theverge', type: 'news', enabled: true,
    config: {
      url: 'https://www.theverge.com/ai-artificial-intelligence',
      selectors: {
        article: '.article-card',
        title: '.article-title',
        content: '.article-excerpt',
        author: '.article-author',
        date: '.article-date',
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
