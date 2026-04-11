import { describe, it, expect, vi, beforeEach } from 'vitest';
import { QueryService } from './query-service.js';
import type { ContentRepository, ContentItemWithSimilarity } from '../repositories/content-repository.js';
import type { EmbeddingService } from './embedding-service.js';
import { EmbeddingUnavailableError } from '../errors/index.js';

// Security: N/A — internal service with no user-facing input (validation in MCP layer)

function createMockEmbeddingService(overrides?: Partial<EmbeddingService>): EmbeddingService {
  return {
    generateEmbedding: vi.fn().mockResolvedValue([0.1, 0.2, 0.3]),
    generateBatchEmbeddings: vi.fn().mockResolvedValue([]),
    isAvailable: vi.fn().mockResolvedValue(true),
    ...overrides,
  } as unknown as EmbeddingService;
}

function createMockContentRepo(overrides?: Partial<ContentRepository>): ContentRepository {
  return {
    semanticSearch: vi.fn().mockResolvedValue([]),
    countByQuery: vi.fn().mockResolvedValue(0),
    insert: vi.fn(),
    findByUrl: vi.fn(),
    findBySource: vi.fn(),
    findNews: vi.fn(),
    ...overrides,
  } as unknown as ContentRepository;
}

function makeFakeContentItem(index: number, similarity: number): ContentItemWithSimilarity {
  return {
    id: `id-${index}`,
    title: `Title ${index}`,
    url: `https://example.com/${index}`,
    source: 'github',
    content: `Full content for item ${index}`,
    date: new Date('2026-01-15'),
    category: 'ai',
    tags: ['tool', 'ai'],
    author: `Author ${index}`,
    language: 'en',
    summary: `Summary for item ${index}`,
    sourceSpecific: { stars: 100 + index },
    embedding: [0.1, 0.2, 0.3],
    embeddingStatus: 'completed',
    createdAt: new Date('2026-01-01'),
    updatedAt: new Date('2026-01-10'),
    similarity,
  };
}

describe('QueryService', () => {
  describe('searchContext', () => {
    // Test A: happy path — returns ranked results with correct fields (VS-1, FR-001 AC-1)
    it('should return results sorted by cosine similarity with correct fields', async () => {
      const items: ContentItemWithSimilarity[] = [
        makeFakeContentItem(1, 0.95),
        makeFakeContentItem(2, 0.88),
        makeFakeContentItem(3, 0.75),
        makeFakeContentItem(4, 0.60),
        makeFakeContentItem(5, 0.50),
      ];
      const embeddingService = createMockEmbeddingService();
      const contentRepo = createMockContentRepo({
        semanticSearch: vi.fn().mockResolvedValue(items),
        countByQuery: vi.fn().mockResolvedValue(10),
      });

      const queryService = new QueryService(contentRepo, embeddingService);
      const result = await queryService.searchContext('AI tools', 5, 0);

      expect(result.results).toHaveLength(5);
      expect(result.total).toBe(10);
      // Verify sort order preserved (similarity descending)
      for (let i = 1; i < result.results.length; i++) {
        expect(result.results[i - 1].similarity).toBeGreaterThanOrEqual(
          result.results[i].similarity
        );
      }
      // Verify first result has all required fields
      const first = result.results[0];
      expect(first.title).toBe('Title 1');
      expect(first.url).toBe('https://example.com/1');
      expect(first.source).toBe('github');
      expect(first.summary).toBe('Summary for item 1');
      expect(first.date).toEqual(new Date('2026-01-15'));
      expect(first.category).toBe('ai');
      expect(first.tags).toEqual(['tool', 'ai']);
      expect(first.similarity).toBe(0.95);
    });

    // Test B: happy path — results.length respects limit (VS-1, FR-001 AC-2)
    it('should return exactly limit number of results', async () => {
      const items = [
        makeFakeContentItem(1, 0.95),
        makeFakeContentItem(2, 0.88),
        makeFakeContentItem(3, 0.75),
        makeFakeContentItem(4, 0.60),
        makeFakeContentItem(5, 0.50),
      ];
      const embeddingService = createMockEmbeddingService();
      const contentRepo = createMockContentRepo({
        semanticSearch: vi.fn().mockResolvedValue(items),
        countByQuery: vi.fn().mockResolvedValue(10),
      });

      const queryService = new QueryService(contentRepo, embeddingService);
      const result = await queryService.searchContext('AI tools', 5, 0);

      expect(result.results).toHaveLength(5);
      expect(result.total).toBe(10);
    });

    // Test C: happy path — empty results for no match (VS-2, FR-001 AC-3)
    it('should return empty results when no content matches', async () => {
      const embeddingService = createMockEmbeddingService();
      const contentRepo = createMockContentRepo({
        semanticSearch: vi.fn().mockResolvedValue([]),
        countByQuery: vi.fn().mockResolvedValue(0),
      });

      const queryService = new QueryService(contentRepo, embeddingService);
      const result = await queryService.searchContext('xyznonexistent12345', 10, 0);

      expect(result.results).toEqual([]);
      expect(result.total).toBe(0);
    });

    // Test D: error — EmbeddingUnavailableError propagates (VS-3, FR-010 AC-3)
    it('should throw EmbeddingUnavailableError when embedding service fails', async () => {
      const embeddingService = createMockEmbeddingService({
        generateEmbedding: vi.fn().mockRejectedValue(
          new EmbeddingUnavailableError('embedding service unavailable')
        ),
      });
      const contentRepo = createMockContentRepo();

      const queryService = new QueryService(contentRepo, embeddingService);

      await expect(
        queryService.searchContext('AI tools', 10, 0)
      ).rejects.toThrow(EmbeddingUnavailableError);
      await expect(
        queryService.searchContext('AI tools', 10, 0)
      ).rejects.toThrow(/embedding service unavailable/);

      // ContentRepository should NOT be called when embedding fails
      expect(contentRepo.semanticSearch).not.toHaveBeenCalled();
    });

    // Test E: happy path — offset passed through (FR-001 AC-4)
    it('should pass offset through to content repository', async () => {
      const embeddingService = createMockEmbeddingService();
      const semanticSearchMock = vi.fn().mockResolvedValue([]);
      const contentRepo = createMockContentRepo({
        semanticSearch: semanticSearchMock,
        countByQuery: vi.fn().mockResolvedValue(20),
      });

      const queryService = new QueryService(contentRepo, embeddingService);
      await queryService.searchContext('AI', 10, 10);

      expect(semanticSearchMock).toHaveBeenCalledWith(
        expect.any(Array), // embedding vector
        10,                // limit
        10                 // offset
      );
    });

    // Test F: boundary — offset beyond total returns empty (§Algorithm boundary)
    it('should return empty results when offset exceeds total', async () => {
      const embeddingService = createMockEmbeddingService();
      const contentRepo = createMockContentRepo({
        semanticSearch: vi.fn().mockResolvedValue([]),
        countByQuery: vi.fn().mockResolvedValue(5),
      });

      const queryService = new QueryService(contentRepo, embeddingService);
      const result = await queryService.searchContext('AI', 10, 100);

      expect(result.results).toEqual([]);
      expect(result.total).toBe(5);
    });

    // Test G: happy path — generateEmbedding called with query text (FR-010 AC-1)
    it('should call generateEmbedding with the exact query text', async () => {
      const generateEmbeddingMock = vi.fn().mockResolvedValue([0.1, 0.2, 0.3]);
      const embeddingService = createMockEmbeddingService({
        generateEmbedding: generateEmbeddingMock,
      });
      const contentRepo = createMockContentRepo();

      const queryService = new QueryService(contentRepo, embeddingService);
      await queryService.searchContext('AI tools', 5, 0);

      expect(generateEmbeddingMock).toHaveBeenCalledTimes(1);
      expect(generateEmbeddingMock).toHaveBeenCalledWith('AI tools');
    });

    // Test H: boundary — limit=1 returns exactly 1 result (§Interface Contract)
    it('should return exactly 1 result when limit is 1', async () => {
      const items = [makeFakeContentItem(1, 0.99)];
      const embeddingService = createMockEmbeddingService();
      const contentRepo = createMockContentRepo({
        semanticSearch: vi.fn().mockResolvedValue(items),
        countByQuery: vi.fn().mockResolvedValue(1),
      });

      const queryService = new QueryService(contentRepo, embeddingService);
      const result = await queryService.searchContext('x', 1, 0);

      expect(result.results).toHaveLength(1);
      expect(result.total).toBe(1);
      expect(result.results[0].title).toBe('Title 1');
      expect(result.results[0].similarity).toBe(0.99);
    });

    // Test I: error — DB error propagates (§Error handling)
    it('should propagate database errors from content repository', async () => {
      const embeddingService = createMockEmbeddingService();
      const contentRepo = createMockContentRepo({
        semanticSearch: vi.fn().mockRejectedValue(new Error('DB connection failed')),
      });

      const queryService = new QueryService(contentRepo, embeddingService);

      await expect(
        queryService.searchContext('AI', 10, 0)
      ).rejects.toThrow('DB connection failed');
    });

    // Test J: happy path — result items exclude internal fields (§Interface Contract mapping)
    it('should map results to SearchResultItem excluding internal fields', async () => {
      const items = [makeFakeContentItem(1, 0.95)];
      const embeddingService = createMockEmbeddingService();
      const contentRepo = createMockContentRepo({
        semanticSearch: vi.fn().mockResolvedValue(items),
        countByQuery: vi.fn().mockResolvedValue(1),
      });

      const queryService = new QueryService(contentRepo, embeddingService);
      const result = await queryService.searchContext('AI', 5, 0);

      const item = result.results[0];
      // Should have these fields
      expect(item).toHaveProperty('title');
      expect(item).toHaveProperty('url');
      expect(item).toHaveProperty('source');
      expect(item).toHaveProperty('summary');
      expect(item).toHaveProperty('date');
      expect(item).toHaveProperty('category');
      expect(item).toHaveProperty('tags');
      expect(item).toHaveProperty('similarity');

      // Should NOT have internal/repository fields
      expect(item).not.toHaveProperty('id');
      expect(item).not.toHaveProperty('content');
      expect(item).not.toHaveProperty('embedding');
      expect(item).not.toHaveProperty('embeddingStatus');
      expect(item).not.toHaveProperty('createdAt');
      expect(item).not.toHaveProperty('updatedAt');
      expect(item).not.toHaveProperty('author');
      expect(item).not.toHaveProperty('sourceSpecific');
    });
  });
});

// [integration] feature#17 — uses real PostgreSQL with pgvector for semantic search
describe('QueryService real DB integration', () => {
  it('[integration] should perform searchContext against real PostgreSQL with pgvector', async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      console.log('[integration] skipped — DATABASE_URL not set');
      return;
    }

    const { sql } = await import('drizzle-orm');
    const { getDb, closeDb, resetDb } = await import('../db/connection.js');
    const { ContentRepository } = await import('../repositories/content-repository.js');

    resetDb();
    const db = getDb(dbUrl);
    const contentRepo = new ContentRepository(db);

    // 1024-dimensional embeddings (pgvector schema requires 1024 dims)
    // embedding1 and embedding2 are similar (high values at start), embedding3 is different
    const makeEmbedding = (seed: number[]): number[] => {
      const emb = new Array(1024).fill(0);
      for (let i = 0; i < seed.length; i++) emb[i] = seed[i];
      return emb;
    };
    const embedding1 = makeEmbedding([0.9, 0.1]);
    const embedding2 = makeEmbedding([0.8, 0.2]);
    const embedding3 = makeEmbedding([0.0, 0.0, 0.9, 0.1]);
    const queryEmbedding = makeEmbedding([0.85, 0.15]); // close to embedding1 and embedding2

    const testUrls = [
      'https://test.example.com/real-search-17-a',
      'https://test.example.com/real-search-17-b',
      'https://test.example.com/real-search-17-c',
    ];

    try {
      // Clean up any leftover test data
      for (const url of testUrls) {
        await db.execute(sql`DELETE FROM contents WHERE url = ${url}`);
      }

      // Insert test content with embeddings
      await contentRepo.insert({
        title: 'AI Coding Tool Alpha', url: testUrls[0], source: 'github',
        content: 'Content A', date: new Date('2026-03-01'), category: 'ai',
        tags: ['typescript'], summary: 'Summary A',
        embedding: embedding1, embeddingStatus: 'completed',
      });
      await contentRepo.insert({
        title: 'AI Coding Tool Beta', url: testUrls[1], source: 'github',
        content: 'Content B', date: new Date('2026-03-02'), category: 'ai',
        tags: ['python'], summary: 'Summary B',
        embedding: embedding2, embeddingStatus: 'completed',
      });
      await contentRepo.insert({
        title: 'Unrelated Content', url: testUrls[2], source: 'news',
        content: 'Content C', date: new Date('2026-03-03'), category: 'other',
        tags: ['java'], summary: 'Summary C',
        embedding: embedding3, embeddingStatus: 'completed',
      });

      // Mock EmbeddingService to return our query embedding (external HTTP API boundary)
      const embeddingService = createMockEmbeddingService({
        generateEmbedding: vi.fn().mockResolvedValue(queryEmbedding),
      });

      const queryService = new QueryService(contentRepo, embeddingService);
      const result = await queryService.searchContext('AI coding tools', 2, 0);

      // Should return 2 results (limit=2), sorted by similarity to queryEmbedding
      expect(result.results).toHaveLength(2);
      expect(result.total).toBeGreaterThanOrEqual(3); // at least 3 items with embeddings

      // Top results should be the AI tools (close to queryEmbedding), not the unrelated content
      expect(result.results[0].title).toBe('AI Coding Tool Alpha');
      expect(result.results[1].title).toBe('AI Coding Tool Beta');

      // Verify similarity scores are descending
      expect(result.results[0].similarity).toBeGreaterThan(result.results[1].similarity);

      // Verify result shape excludes internal fields
      expect(result.results[0]).not.toHaveProperty('id');
      expect(result.results[0]).not.toHaveProperty('embedding');
      expect(result.results[0]).toHaveProperty('title');
      expect(result.results[0]).toHaveProperty('url');
      expect(result.results[0]).toHaveProperty('similarity');
    } finally {
      // Clean up
      for (const url of testUrls) {
        await db.execute(sql`DELETE FROM contents WHERE url = ${url}`);
      }
      await closeDb();
    }
  });
});
