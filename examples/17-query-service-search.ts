/**
 * Example: QueryService semantic search (Feature #17)
 *
 * Demonstrates QueryService.searchContext() which generates a query embedding
 * via EmbeddingService, performs cosine similarity search via ContentRepository,
 * and returns ranked results with a total count.
 *
 * Run: npx tsx examples/17-query-service-search.ts
 */

import { QueryService } from '../src/services/query-service.js';
import type { ContentRepository, ContentItemWithSimilarity } from '../src/repositories/content-repository.js';
import type { EmbeddingService } from '../src/services/embedding-service.js';

// --- Simulated dependencies ---

const fakeEmbeddingService = {
  generateEmbedding: async (text: string): Promise<number[]> => {
    console.log(`[EmbeddingService] Generating embedding for: "${text}"`);
    return [0.12, 0.85, 0.33, 0.67]; // simulated vector
  },
  generateBatchEmbeddings: async () => [],
  isAvailable: async () => true,
} as unknown as EmbeddingService;

const fakeContentItems: ContentItemWithSimilarity[] = [
  {
    id: '1', title: 'Claude Code: AI-powered CLI', url: 'https://example.com/claude',
    source: 'github', content: 'Full text...', date: new Date('2026-03-20'),
    category: 'ai-tools', tags: ['cli', 'ai'], author: 'Anthropic',
    language: 'en', summary: 'AI-powered coding assistant for the terminal',
    sourceSpecific: null, embedding: [0.1, 0.8, 0.3, 0.6],
    embeddingStatus: 'completed', createdAt: new Date(), updatedAt: new Date(),
    similarity: 0.95,
  },
  {
    id: '2', title: 'Cursor: AI Code Editor', url: 'https://example.com/cursor',
    source: 'github', content: 'Full text...', date: new Date('2026-03-18'),
    category: 'ai-tools', tags: ['editor', 'ai'], author: 'Cursor Inc',
    language: 'en', summary: 'AI-first code editor with inline completions',
    sourceSpecific: null, embedding: [0.15, 0.7, 0.35, 0.55],
    embeddingStatus: 'completed', createdAt: new Date(), updatedAt: new Date(),
    similarity: 0.88,
  },
  {
    id: '3', title: 'Copilot Workspace', url: 'https://example.com/copilot',
    source: 'github', content: 'Full text...', date: new Date('2026-03-15'),
    category: 'ai-tools', tags: ['github', 'ai'], author: 'GitHub',
    language: 'en', summary: 'GitHub Copilot cloud development environment',
    sourceSpecific: null, embedding: [0.2, 0.65, 0.4, 0.5],
    embeddingStatus: 'completed', createdAt: new Date(), updatedAt: new Date(),
    similarity: 0.72,
  },
];

const fakeContentRepo = {
  semanticSearch: async (_embedding: number[], limit: number, offset: number) => {
    console.log(`[ContentRepository] Semantic search: limit=${limit}, offset=${offset}`);
    return fakeContentItems.slice(offset, offset + limit);
  },
  countByQuery: async () => {
    return fakeContentItems.length;
  },
  insert: async () => {},
  findByUrl: async () => null,
  findBySource: async () => [],
  findNews: async () => [],
} as unknown as ContentRepository;

// --- Main ---

async function main() {
  const queryService = new QueryService(fakeContentRepo, fakeEmbeddingService);

  console.log('=== QueryService.searchContext Demo ===\n');

  // Example 1: Normal search
  console.log('--- Search: "AI coding tools" (limit=3, offset=0) ---');
  const result = await queryService.searchContext('AI coding tools', 3, 0);
  console.log(`Results: ${result.results.length}, Total: ${result.total}`);
  for (const item of result.results) {
    console.log(`  [${item.similarity.toFixed(2)}] ${item.title} — ${item.summary}`);
  }

  // Example 2: Pagination
  console.log('\n--- Search: "AI tools" (limit=2, offset=2) ---');
  const page2 = await queryService.searchContext('AI tools', 2, 2);
  console.log(`Results: ${page2.results.length}, Total: ${page2.total}`);
  for (const item of page2.results) {
    console.log(`  [${item.similarity.toFixed(2)}] ${item.title}`);
  }

  // Example 3: No results
  console.log('\n--- Search: "xyznonexistent" (limit=10, offset=0) ---');
  const fakeEmptyRepo = {
    ...fakeContentRepo,
    semanticSearch: async () => [],
    countByQuery: async () => 0,
  } as unknown as ContentRepository;
  const emptyService = new QueryService(fakeEmptyRepo, fakeEmbeddingService);
  const empty = await emptyService.searchContext('xyznonexistent', 10, 0);
  console.log(`Results: ${empty.results.length}, Total: ${empty.total}`);

  console.log('\nDone.');
}

main().catch(console.error);
