/**
 * Example: OpenAIBlogAdapter (Feature #27)
 *
 * Demonstrates the OpenAIBlogAdapter which scrapes the OpenAI blog for model
 * release announcements using CSS selectors. Enriches metadata with model_name
 * and release_type detection. Type is 'model_vendor' per system design §4.3.
 *
 * Run: npx tsx examples/27-openai-blog-adapter.ts
 */

import { OpenAIBlogAdapter } from '../src/adapters/openai-blog-adapter.js';
import type { SourceConfig } from '../src/adapters/types.js';

const SAMPLE_HTML = `
<html><body>
  <div class="post-card">
    <h3 class="post-title"><a href="https://openai.com/blog/gpt-5">Introducing GPT-5</a></h3>
    <div class="post-summary">We are launching GPT-5, our most capable model yet with improved reasoning.</div>
    <span class="post-author">OpenAI</span>
    <time class="post-date">2026-03-22</time>
  </div>
  <div class="post-card">
    <h3 class="post-title"><a href="/blog/dall-e-4">DALL-E 4 is now available</a></h3>
    <div class="post-summary">Introducing DALL-E 4 with enhanced image generation quality.</div>
    <span class="post-author">OpenAI</span>
    <time class="post-date">2026-03-21</time>
  </div>
  <div class="post-card">
    <h3 class="post-title"><a href="https://openai.com/blog/safety">Our approach to AI safety</a></h3>
    <div class="post-summary">We believe in safe and responsible AI development across all our products.</div>
    <span class="post-author">OpenAI</span>
    <time class="post-date">2026-03-20</time>
  </div>
</body></html>`;

const fakeFetch = async (url: string) => {
  console.log(`[fetch] GET ${url}`);
  return { ok: true, status: 200, statusText: 'OK', text: async () => SAMPLE_HTML };
};

async function main() {
  const adapter = new OpenAIBlogAdapter(fakeFetch as any);

  console.log('=== OpenAIBlogAdapter Demo ===\n');
  console.log(`Adapter name: ${adapter.name}, type: ${adapter.type}\n`);

  const config: SourceConfig = {
    id: 1, name: 'openai-blog', type: 'model_vendor', enabled: true,
    config: {
      url: 'https://openai.com/blog',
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
    console.log(`  Title:       ${item.title}`);
    console.log(`  URL:         ${item.url}`);
    console.log(`  Content:     ${item.content}`);
    console.log(`  Author:      ${item.metadata.author}`);
    console.log(`  Date:        ${item.metadata.date}`);
    console.log(`  Model Name:  ${item.metadata.model_name}`);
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
