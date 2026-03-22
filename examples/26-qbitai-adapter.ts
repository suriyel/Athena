/**
 * Example: QbitaiAdapter (Feature #26)
 *
 * Demonstrates the QbitaiAdapter which scrapes qbitai.com (量子位, Chinese AI
 * news) using CSS selectors from config. Follows the GenericBlogAdapter
 * pattern per system design §4.3.3.
 *
 * Run: npx tsx examples/26-qbitai-adapter.ts
 */

import { QbitaiAdapter } from '../src/adapters/qbitai-adapter.js';
import type { SourceConfig } from '../src/adapters/types.js';

const SAMPLE_HTML = `
<html><body>
  <div class="news-item">
    <h3 class="news-title"><a href="https://qbitai.com/2026/03/ai-report">量子位发布2026年AI行业报告</a></h3>
    <div class="news-summary">深度解读AI行业年度发展趋势，涵盖大模型、具身智能与自动驾驶三大赛道。</div>
    <span class="news-author">张伟</span>
    <time class="news-date">2026年3月22日</time>
  </div>
  <div class="news-item">
    <h3 class="news-title"><a href="/2026/03/llm-benchmark">大模型评测新标准发布</a></h3>
    <div class="news-summary">业界联合发布新一代大模型评测基准，涵盖推理、编码和多模态能力。</div>
    <span class="news-author">李明</span>
    <time class="news-date">2026年3月21日</time>
  </div>
</body></html>`;

const fakeFetch = async (url: string) => {
  console.log(`[fetch] GET ${url}`);
  return { ok: true, status: 200, statusText: 'OK', text: async () => SAMPLE_HTML };
};

async function main() {
  const adapter = new QbitaiAdapter(fakeFetch as any);

  console.log('=== QbitaiAdapter Demo ===\n');
  console.log(`Adapter name: ${adapter.name}, type: ${adapter.type}\n`);

  const config: SourceConfig = {
    id: 1, name: 'qbitai', type: 'news', enabled: true,
    config: {
      url: 'https://qbitai.com/',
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
