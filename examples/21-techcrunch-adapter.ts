/**
 * Example: TechCrunchAdapter (Feature #21)
 *
 * Demonstrates the TechCrunchAdapter which scrapes blog pages using
 * CSS selectors from config. Follows the GenericBlogAdapter pattern
 * per system design §4.3.3.
 *
 * Run: npx tsx examples/21-techcrunch-adapter.ts
 */

import { TechCrunchAdapter } from '../src/adapters/techcrunch-adapter.js';
import type { SourceConfig } from '../src/adapters/types.js';

const SAMPLE_HTML = `
<html><body>
  <article class="post-card">
    <h2 class="post-title"><a href="https://techcrunch.com/2026/03/ai-agents">AI Agents Are Coming for Your Workflow</a></h2>
    <div class="post-excerpt">A deep dive into how AI agents are transforming enterprise productivity.</div>
    <span class="post-author">Sarah Chen</span>
    <time class="post-date">March 22, 2026</time>
  </article>
  <article class="post-card">
    <h2 class="post-title"><a href="https://techcrunch.com/2026/03/startup-raises">Startup Raises $50M for AI Infrastructure</a></h2>
    <div class="post-excerpt">Series B funding round led by Sequoia.</div>
    <span class="post-author">Mike Johnson</span>
    <time class="post-date">March 21, 2026</time>
  </article>
</body></html>`;

const fakeFetch = async (url: string) => {
  console.log(`[fetch] GET ${url}`);
  return { ok: true, status: 200, statusText: 'OK', text: async () => SAMPLE_HTML };
};

async function main() {
  const adapter = new TechCrunchAdapter(fakeFetch as any);

  console.log('=== TechCrunchAdapter Demo ===\n');
  console.log(`Adapter name: ${adapter.name}, type: ${adapter.type}\n`);

  const config: SourceConfig = {
    id: 1, name: 'techcrunch', type: 'news', enabled: true,
    config: {
      url: 'https://techcrunch.com/category/artificial-intelligence/',
      selectors: {
        article: 'article.post-card',
        title: 'h2.post-title',
        content: '.post-excerpt',
        author: '.post-author',
        date: '.post-date',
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
