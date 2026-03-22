/**
 * Example: HackerNewsAdapter (Feature #20)
 *
 * Demonstrates the HackerNewsAdapter which scrapes the HN front page
 * to extract top stories as RawItem[]. Uses injectable fetch for
 * testability and cheerio for HTML parsing.
 *
 * Run: npx tsx examples/20-hackernews-adapter.ts
 */

import { HackerNewsAdapter } from '../src/adapters/hackernews-adapter.js';
import type { SourceConfig } from '../src/adapters/types.js';

// --- Simulated fetch returning sample HN HTML ---

const SAMPLE_HN_HTML = `
<html><body><table class="itemlist">
  <tr class="athing" id="42001">
    <td class="title"><span class="titleline"><a href="https://example.com/ai-tools">AI Tools Are Changing Development</a><span class="sitebit comhead"> (<a href="from?site=example.com"><span class="sitestr">example.com</span></a>)</span></span></td>
  </tr>
  <tr>
    <td class="subtext"><span class="subline">
      <span class="score" id="score_42001">342 points</span> by <a href="user?id=dev123" class="hnuser">dev123</a>
      <a href="item?id=42001">187\u00a0comments</a>
    </span></td>
  </tr>
  <tr class="athing" id="42002">
    <td class="title"><span class="titleline"><a href="item?id=42002">Ask HN: Best practices for TypeScript monorepos?</a></span></td>
  </tr>
  <tr>
    <td class="subtext"><span class="subline">
      <span class="score" id="score_42002">89 points</span> by <a href="user?id=tsdev" class="hnuser">tsdev</a>
      <a href="item?id=42002">45\u00a0comments</a>
    </span></td>
  </tr>
  <tr class="athing" id="42003">
    <td class="title"><span class="titleline"><a href="https://blog.rust-lang.org/2026/03/22/new-release.html">Rust 2.0 Released</a><span class="sitebit comhead"> (<a href="from?site=blog.rust-lang.org"><span class="sitestr">blog.rust-lang.org</span></a>)</span></span></td>
  </tr>
  <tr>
    <td class="subtext"><span class="subline">
      <span class="score" id="score_42003">567 points</span> by <a href="user?id=rustacean" class="hnuser">rustacean</a>
      <a href="item?id=42003">312\u00a0comments</a>
    </span></td>
  </tr>
</table></body></html>`;

const fakeFetch = async (url: string, _options?: Record<string, unknown>) => {
  console.log(`[fetch] GET ${url}`);
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    text: async () => SAMPLE_HN_HTML,
  };
};

// --- Main ---

async function main() {
  const adapter = new HackerNewsAdapter(fakeFetch as any);

  console.log('=== HackerNewsAdapter Demo ===\n');
  console.log(`Adapter name: ${adapter.name}`);
  console.log(`Adapter type: ${adapter.type}\n`);

  const config: SourceConfig = {
    id: 1,
    name: 'hackernews',
    type: 'news',
    enabled: true,
    config: null,
    createdAt: new Date(),
  };

  // Example 1: Fetch stories
  console.log('--- Fetching HN front page ---');
  const items = await adapter.fetch(config);
  console.log(`Extracted ${items.length} stories:\n`);

  for (const item of items) {
    console.log(`  Title: ${item.title}`);
    console.log(`  URL:   ${item.url}`);
    console.log(`  Site:  ${item.content || '(self-post)'}`);
    console.log(`  Score: ${item.metadata.score} points, ${item.metadata.commentCount} comments`);
    console.log();
  }

  // Example 2: Error handling
  console.log('--- Error handling (503) ---');
  const errorFetch = async () => ({
    ok: false,
    status: 503,
    statusText: 'Service Unavailable',
    text: async () => '',
  });
  const errorAdapter = new HackerNewsAdapter(errorFetch as any);
  try {
    await errorAdapter.fetch(config);
  } catch (err: any) {
    console.log(`Error: ${err.message}`);
  }

  console.log('\nDone.');
}

main().catch(console.error);
