import 'dotenv/config';
import { getDb } from './connection.js';
import { sourceConfigs } from './schema.js';

const DEFAULT_SOURCES = [
  // github uses github-trending adapter (github-api needs repos config)
  { name: 'github-trending', type: 'github', enabled: true, config: {} },
  // hackernews works with default URL but may need proxy in China
  { name: 'hackernews', type: 'hackernews', enabled: true, config: {} },
  // techcrunch — JS-rendered SPA, disabled (cheerio can't parse)
  // { name: 'techcrunch', type: 'techcrunch', enabled: false, config: {} },
  // theverge — JS-rendered SPA, disabled (cheerio can't parse)
  // { name: 'theverge', type: 'theverge', enabled: false, config: {} },
  // ars → arstechnica adapter name
  {
    name: 'arstechnica',
    type: 'ars',
    enabled: true,
    config: {
      url: 'https://arstechnica.com/ai/',
      selectors: {
        article: 'article',
        title: 'h2 a',
        link: 'h2 a',
      },
    },
  },
  // aiera — Chinese AI news aggregator
  {
    name: 'aiera',
    type: 'aiera',
    enabled: true,
    config: {
      url: 'https://aiera.com.cn/',
      selectors: {
        article: 'article.entry-card',
        title: 'h2.entry-title a',
        link: 'h2.entry-title a',
        content: '.card-content',
      },
    },
  },
  // almosthuman — Chinese AI insights (pro.almosthuman.cn)
  {
    name: 'almosthuman',
    type: 'almosthuman',
    enabled: true,
    config: {
      url: 'https://www.almosthuman.cn/',
      selectors: {
        article: 'div.body-item',
        title: 'a',
        link: 'a',
      },
    },
  },
  // qbitai needs selectors (Chinese site)
  {
    name: 'qbitai',
    type: 'qbitai',
    enabled: true,
    config: {
      url: 'https://qbitai.com/',
      selectors: {
        article: 'article',
        title: 'h2 a',
        link: 'h2 a',
        content: '.article-excerpt',
      },
    },
  },
  // openai → openai-blog — disabled (Cloudflare JS challenge blocks cheerio)
  // { name: 'openai-blog', type: 'openai', enabled: false, config: {} },
];

async function main() {
  const db = getDb();

  console.log('Seeding source_configs table...');

  // Delete existing records for idempotency
  await db.delete(sourceConfigs);
  console.log('Cleared existing records.');

  // Insert all default sources
  for (const source of DEFAULT_SOURCES) {
    await db.insert(sourceConfigs).values(source);
    console.log(`Inserted: ${source.name}`);
  }

  console.log(`\nSeeded ${DEFAULT_SOURCES.length} source configs.`);
  process.exit(0);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
