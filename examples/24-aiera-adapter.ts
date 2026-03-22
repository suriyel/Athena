/**
 * Example: AieraAdapter (Feature #24)
 *
 * Demonstrates the AieraAdapter which scrapes aiera.com.cn (Chinese AI
 * news) using CSS selectors from config. Follows the GenericBlogAdapter
 * pattern per system design §4.3.3.
 *
 * Run: npx tsx examples/24-aiera-adapter.ts
 */

import { AieraAdapter } from '../src/adapters/aiera-adapter.js';
import type { SourceConfig } from '../src/adapters/types.js';

const SAMPLE_HTML = `
<html><body>
  <div class="news-item">
    <h3 class="news-title"><a href="https://aiera.com.cn/2026/03/ai-breakthrough">人工智能新突破：大模型推理能力大幅提升</a></h3>
    <div class="news-summary">最新研究表明，大语言模型在推理任务中取得了显著进展。</div>
    <span class="news-author">张明</span>
    <time class="news-date">2026年3月22日</time>
  </div>
  <div class="news-item">
    <h3 class="news-title"><a href="/2026/03/robot-industry">机器人产业迎来新机遇</a></h3>
    <div class="news-summary">工业机器人市场规模持续扩大，智能化水平不断提高。</div>
    <span class="news-author">李华</span>
    <time class="news-date">2026年3月21日</time>
  </div>
</body></html>`;

const fakeFetch = async (url: string) => {
  console.log(`[fetch] GET ${url}`);
  return { ok: true, status: 200, statusText: 'OK', text: async () => SAMPLE_HTML };
};

async function main() {
  const adapter = new AieraAdapter(fakeFetch as any);

  console.log('=== AieraAdapter Demo ===\n');
  console.log(`Adapter name: ${adapter.name}, type: ${adapter.type}\n`);

  const config: SourceConfig = {
    id: 1, name: 'aiera', type: 'news', enabled: true,
    config: {
      url: 'https://aiera.com.cn/',
      selectors: {
        article: '.news-item',
        title: '.news-title',
        content: '.news-summary',
        author: '.news-author',
        date: '.news-date',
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
