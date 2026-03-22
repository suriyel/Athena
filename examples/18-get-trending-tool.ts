/**
 * Example: get_trending MCP tool (Feature #18)
 *
 * Demonstrates the get_trending tool handler which applies defaults,
 * validates params, and delegates to QueryService.getTrending().
 * QueryService enriches trending data from TrendingRepository with
 * content details from ContentRepository.
 *
 * Run: npx tsx examples/18-get-trending-tool.ts
 */

import { QueryService, extractNameFromUrl } from '../src/services/query-service.js';
import { createGetTrendingHandler } from '../src/server/mcp-tools.js';
import type { ContentRepository, ContentItem } from '../src/repositories/content-repository.js';
import type { EmbeddingService } from '../src/services/embedding-service.js';
import type { TrendingRepository, TrendingItem } from '../src/repositories/trending-repository.js';

// --- Simulated dependencies ---

const fakeTrendingRepo = {
  findTrending: async (limit: number, offset: number): Promise<TrendingItem[]> => {
    console.log(`[TrendingRepository] findTrending(limit=${limit}, offset=${offset})`);
    const items: TrendingItem[] = [
      { repoUrl: 'https://github.com/anthropics/claude-code', weeklyGrowth: 500, latestStars: 12000 },
      { repoUrl: 'https://github.com/cursor-ai/cursor', weeklyGrowth: 350, latestStars: 8500 },
      { repoUrl: 'https://github.com/unknown/new-project', weeklyGrowth: 200, latestStars: 1200 },
    ];
    return items.slice(offset, offset + limit);
  },
  recordStarCount: async () => {},
  getGrowth: async () => null,
} as unknown as TrendingRepository;

const fakeContentRepo = {
  findByUrl: async (url: string): Promise<ContentItem | null> => {
    const db: Record<string, Partial<ContentItem>> = {
      'https://github.com/anthropics/claude-code': {
        title: 'anthropics/claude-code',
        summary: 'AI-powered CLI for coding with Claude',
        tags: ['ai', 'cli', 'typescript'],
      },
      'https://github.com/cursor-ai/cursor': {
        title: 'cursor-ai/cursor',
        summary: 'AI-first code editor',
        tags: ['ai', 'editor'],
      },
    };
    return (db[url] as ContentItem) ?? null;
  },
  semanticSearch: async () => [],
  countByQuery: async () => 0,
  insert: async () => {},
  findBySource: async () => [],
  findNews: async () => [],
} as unknown as ContentRepository;

const fakeEmbeddingService = {
  generateEmbedding: async () => [0.1],
  generateBatchEmbeddings: async () => [],
  isAvailable: async () => true,
} as unknown as EmbeddingService;

// --- Main ---

async function main() {
  const queryService = new QueryService(fakeContentRepo, fakeEmbeddingService, fakeTrendingRepo);
  const handler = createGetTrendingHandler(queryService);

  console.log('=== get_trending MCP Tool Demo ===\n');

  // Example 1: Default params (limit=10, offset=0)
  console.log('--- get_trending() with defaults ---');
  const result1 = await handler({});
  const parsed1 = JSON.parse(result1.content[0].text);
  console.log(`Results: ${parsed1.results.length}, Total: ${parsed1.total}`);
  for (const item of parsed1.results) {
    console.log(`  [+${item.weeklyGrowth}] ${item.name} (${item.stars} stars) — ${item.description ?? 'no description'}`);
    console.log(`    Topics: ${item.topics.length > 0 ? item.topics.join(', ') : '(none)'}`);
  }

  // Example 2: Custom limit
  console.log('\n--- get_trending({limit: 2}) ---');
  const result2 = await handler({ limit: 2 });
  const parsed2 = JSON.parse(result2.content[0].text);
  console.log(`Results: ${parsed2.results.length}`);

  // Example 3: Validation error
  console.log('\n--- get_trending({limit: -1}) → validation error ---');
  try {
    await handler({ limit: -1 });
  } catch (err: any) {
    console.log(`Error: ${err.message}`);
  }

  // Example 4: extractNameFromUrl
  console.log('\n--- extractNameFromUrl examples ---');
  console.log(`  "https://github.com/owner/repo" → "${extractNameFromUrl('https://github.com/owner/repo')}"`);
  console.log(`  "malformed-url" → "${extractNameFromUrl('malformed-url')}"`);

  console.log('\nDone.');
}

main().catch(console.error);
