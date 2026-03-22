/**
 * Example: AlmostHumanAdapter (Feature #25)
 *
 * Demonstrates the AlmostHumanAdapter which scrapes almosthuman.cn (Chinese AI
 * news) using CSS selectors from config. Follows the GenericBlogAdapter
 * pattern per system design §4.3.3.
 *
 * Run: npx tsx examples/25-almosthuman-adapter.ts
 */

import { AlmostHumanAdapter } from '../src/adapters/almosthuman-adapter.js';
import type { SourceConfig } from '../src/adapters/types.js';

const SAMPLE_HTML = `
<html><body>
  <div class="news-item">
    <h3 class="news-title"><a href="https://almosthuman.cn/2026/03/ai-breakthrough">机器之心深度报道：AI Agent 技术全景解析</a></h3>
    <div class="news-summary">从基础架构到应用落地，全面解读AI Agent技术的最新进展与未来趋势。</div>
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
  const adapter = new AlmostHumanAdapter(fakeFetch as any);

  console.log('=== AlmostHumanAdapter Demo ===\n');
  console.log(`Adapter name: ${adapter.name}, type: ${adapter.type}\n`);

  const config: SourceConfig = {
    id: 1, name: 'almosthuman', type: 'news', enabled: true,
    config: {
      url: 'https://almosthuman.cn/',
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
