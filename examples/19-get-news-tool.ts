/**
 * Example: get_news MCP tool (Feature #19)
 *
 * Demonstrates the get_news tool handler which accepts optional type,
 * source, limit, and offset params, validates them, and delegates to
 * QueryService.getNews(). Supports filtering by news type (e.g.,
 * 'model_updates') and source (e.g., 'openai').
 *
 * Run: npx tsx examples/19-get-news-tool.ts
 */

import { QueryService } from '../src/services/query-service.js';
import { createGetNewsHandler } from '../src/server/mcp-tools.js';
import type { ContentRepository, ContentItem } from '../src/repositories/content-repository.js';
import type { EmbeddingService } from '../src/services/embedding-service.js';

// --- Simulated dependencies ---

const fakeNewsData: ContentItem[] = [
  {
    id: '1', title: 'GPT-5 Released', url: 'https://openai.com/blog/gpt-5',
    source: 'openai', content: 'OpenAI releases GPT-5...', date: new Date('2026-03-22'),
    category: 'model_updates', tags: ['gpt', 'openai'], author: null, language: 'en',
    summary: 'OpenAI announces GPT-5 with improved reasoning', sourceSpecific: null,
    embedding: null, embeddingStatus: 'pending', createdAt: new Date(), updatedAt: new Date(),
  },
  {
    id: '2', title: 'Claude 5 Launched', url: 'https://anthropic.com/news/claude-5',
    source: 'anthropic', content: 'Anthropic launches Claude 5...', date: new Date('2026-03-21'),
    category: 'model_updates', tags: ['claude', 'anthropic'], author: null, language: 'en',
    summary: 'Anthropic releases Claude 5 with extended context', sourceSpecific: null,
    embedding: null, embeddingStatus: 'pending', createdAt: new Date(), updatedAt: new Date(),
  },
  {
    id: '3', title: 'AI Coding Tools Surge on HN', url: 'https://news.ycombinator.com/item?id=99999',
    source: 'hackernews', content: 'Discussion about AI coding tools...', date: new Date('2026-03-20'),
    category: 'news', tags: ['ai', 'coding'], author: null, language: 'en',
    summary: 'Trending discussion on AI-powered development tools', sourceSpecific: null,
    embedding: null, embeddingStatus: 'pending', createdAt: new Date(), updatedAt: new Date(),
  },
] as ContentItem[];

const MODEL_VENDOR_SOURCES = ['openai', 'anthropic', 'google', 'meta'];

const fakeContentRepo = {
  findNews: async (type: string | undefined, source: string | undefined, limit: number, offset: number) => {
    let filtered = [...fakeNewsData];
    if (type === 'model_updates') {
      filtered = filtered.filter(i => MODEL_VENDOR_SOURCES.includes(i.source));
    }
    if (source) {
      filtered = filtered.filter(i => i.source === source);
    }
    return filtered.slice(offset, offset + limit);
  },
  countNews: async (type: string | undefined, source: string | undefined) => {
    let filtered = [...fakeNewsData];
    if (type === 'model_updates') {
      filtered = filtered.filter(i => MODEL_VENDOR_SOURCES.includes(i.source));
    }
    if (source) {
      filtered = filtered.filter(i => i.source === source);
    }
    return filtered.length;
  },
  semanticSearch: async () => [],
  countByQuery: async () => 0,
  insert: async () => {},
  findByUrl: async () => null,
  findBySource: async () => [],
} as unknown as ContentRepository;

const fakeEmbeddingService = {
  generateEmbedding: async () => [0.1],
  generateBatchEmbeddings: async () => [],
  isAvailable: async () => true,
} as unknown as EmbeddingService;

// --- Main ---

async function main() {
  const queryService = new QueryService(fakeContentRepo, fakeEmbeddingService);
  const validSources = ['hackernews', 'openai', 'anthropic', 'google', 'meta'];
  const validTypes = ['news', 'model_updates'];
  const handler = createGetNewsHandler(queryService, validSources, validTypes);

  console.log('=== get_news MCP Tool Demo ===\n');

  // Example 1: Default params — all news
  console.log('--- get_news() with defaults ---');
  const result1 = await handler({});
  const parsed1 = JSON.parse(result1.content[0].text);
  console.log(`Items: ${parsed1.items.length}, Total: ${parsed1.total}`);
  for (const item of parsed1.items) {
    console.log(`  [${item.source}] ${item.title} (${item.date})`);
    console.log(`    Summary: ${item.summary}`);
    console.log(`    Tags: ${item.tags.join(', ')}`);
  }

  // Example 2: Filter by type=model_updates
  console.log('\n--- get_news({type: "model_updates"}) ---');
  const result2 = await handler({ type: 'model_updates' });
  const parsed2 = JSON.parse(result2.content[0].text);
  console.log(`Items: ${parsed2.items.length}, Total: ${parsed2.total}`);
  for (const item of parsed2.items) {
    console.log(`  [${item.source}] ${item.title}`);
  }

  // Example 3: Filter by type + source
  console.log('\n--- get_news({type: "model_updates", source: "openai"}) ---');
  const result3 = await handler({ type: 'model_updates', source: 'openai' });
  const parsed3 = JSON.parse(result3.content[0].text);
  console.log(`Items: ${parsed3.items.length}, Total: ${parsed3.total}`);
  for (const item of parsed3.items) {
    console.log(`  [${item.source}] ${item.title}`);
  }

  // Example 4: Validation errors
  console.log('\n--- Validation error examples ---');
  try {
    await handler({ source: 'nonexistent_source' });
  } catch (err: any) {
    console.log(`Error (bad source): ${err.message}`);
  }
  try {
    await handler({ type: 'invalid_type' });
  } catch (err: any) {
    console.log(`Error (bad type): ${err.message}`);
  }
  try {
    await handler({ limit: -1 });
  } catch (err: any) {
    console.log(`Error (bad limit): ${err.message}`);
  }

  console.log('\nDone.');
}

main().catch(console.error);
