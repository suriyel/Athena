/**
 * Example: AnthropicBlogAdapter (Feature #28)
 *
 * Demonstrates the AnthropicBlogAdapter which scrapes the Anthropic blog for
 * model release announcements using CSS selectors. Enriches metadata with
 * model_name and release_type detection. Type is 'model_vendor' per system design §4.3.
 *
 * Run: npx tsx examples/28-anthropic-blog-adapter.ts
 */

import { AnthropicBlogAdapter } from '../src/adapters/anthropic-blog-adapter.js';
import type { SourceConfig } from '../src/adapters/types.js';

const SAMPLE_HTML = `
<html><body>
  <div class="post-card">
    <h3 class="post-title"><a href="https://www.anthropic.com/blog/claude-3-5-sonnet">Introducing Claude 3.5 Sonnet</a></h3>
    <div class="post-summary">We are launching Claude 3.5 Sonnet, our most capable model yet.</div>
    <span class="post-author">Anthropic</span>
    <time class="post-date">2026-03-22</time>
  </div>
  <div class="post-card">
    <h3 class="post-title"><a href="/blog/claude-3-opus-deprecation">Claude 3 Opus deprecation notice</a></h3>
    <div class="post-summary">We are retiring Claude 3 Opus from our API.</div>
    <span class="post-author">Anthropic</span>
    <time class="post-date">2026-03-21</time>
  </div>
  <div class="post-card">
    <h3 class="post-title"><a href="https://www.anthropic.com/blog/safety">Our approach to AI safety</a></h3>
    <div class="post-summary">We believe in safe and responsible AI development.</div>
    <span class="post-author">Anthropic</span>
    <time class="post-date">2026-03-20</time>
  </div>
</body></html>`;

const fakeFetch = async (url: string) => {
  console.log(`[fetch] GET ${url}`);
  return { ok: true, status: 200, statusText: 'OK', text: async () => SAMPLE_HTML };
};

async function main() {
  const adapter = new AnthropicBlogAdapter(fakeFetch as any);

  console.log('=== AnthropicBlogAdapter Demo ===\n');
  console.log(`Adapter name: ${adapter.name}, type: ${adapter.type}\n`);

  const config: SourceConfig = {
    id: 1, name: 'anthropic-blog', type: 'model_vendor', enabled: true,
    config: {
      url: 'https://www.anthropic.com/blog',
      selectors: {
        article: '.post-card',
        title: '.post-title',
        content: '.post-summary',
        author: '.post-author',
        date: '.post-date',
      },
    },
    createdAt: new Date(),
  };

  const items = await adapter.fetch(config);
  console.log(`Extracted ${items.length} articles:\n`);
  for (const item of items) {
    console.log(`  Title:        ${item.title}`);
    console.log(`  URL:          ${item.url}`);
    console.log(`  Content:      ${item.content}`);
    console.log(`  Author:       ${item.metadata.author}`);
    console.log(`  Date:         ${item.metadata.date}`);
    console.log(`  Model Name:   ${item.metadata.model_name}`);
    console.log(`  Release Type: ${item.metadata.release_type}`);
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
