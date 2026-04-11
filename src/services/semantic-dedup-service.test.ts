import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sql } from 'drizzle-orm';
import { SemanticDeduplicationService } from './semantic-dedup-service.js';
import type { SemanticCheckResult } from './semantic-dedup-service.js';
import type { ContentRepository, ContentItemWithSimilarity } from '../repositories/content-repository.js';

// Security: N/A — internal service with no user-facing input

// --- Test helpers ---

function makeMockLogger() {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  } as any;
}

function makeMockContentRepo(overrides: Partial<ContentRepository> = {}): ContentRepository {
  return {
    findByUrl: vi.fn(),
    insert: vi.fn(),
    semanticSearch: vi.fn().mockResolvedValue([]),
    findBySource: vi.fn(),
    findNews: vi.fn(),
    countByQuery: vi.fn(),
    ...overrides,
  } as unknown as ContentRepository;
}

function makeMatchItem(similarity: number, url: string = 'https://example.com/existing'): ContentItemWithSimilarity {
  return {
    id: 'match-uuid-001',
    title: 'Existing Article',
    url,
    source: 'test',
    content: 'Existing content',
    date: new Date('2026-03-20'),
    category: 'news',
    tags: ['ai'],
    author: 'Author',
    language: 'en',
    summary: 'Existing summary',
    sourceSpecific: null,
    embedding: null,
    embeddingStatus: 'completed',
    createdAt: new Date(),
    updatedAt: new Date(),
    similarity,
  };
}

const testEmbedding = new Array(10).fill(0.1);

describe('SemanticDeduplicationService', () => {
  let service: SemanticDeduplicationService;
  let mockRepo: ContentRepository;
  let mockLogger: ReturnType<typeof makeMockLogger>;

  beforeEach(() => {
    mockLogger = makeMockLogger();
    mockRepo = makeMockContentRepo();
    service = new SemanticDeduplicationService(mockRepo, 0.85, mockLogger);
  });

  // === checkSemantic tests ===

  // Test A: happy path — similarity 0.92 > threshold 0.85 → isDuplicate: true (VS-1, FR-007 AC-1)
  it('should return isDuplicate true when top match similarity exceeds threshold', async () => {
    const match = makeMatchItem(0.92, 'https://example.com/similar-article');
    (mockRepo.semanticSearch as ReturnType<typeof vi.fn>).mockResolvedValue([match]);

    const result: SemanticCheckResult = await service.checkSemantic(testEmbedding);

    expect(result.isDuplicate).toBe(true);
    expect(result.similarity).toBe(0.92);
    expect(result.matchUrl).toBe('https://example.com/similar-article');
    expect(mockRepo.semanticSearch).toHaveBeenCalledWith(testEmbedding, 1, 0);
  });

  // Test B: happy path — logs "semantic duplicate detected" with context (VS-1, FR-007 AC-1)
  it('should log "semantic duplicate detected" with similarity, matchUrl, and threshold', async () => {
    const match = makeMatchItem(0.92, 'https://example.com/similar-article');
    (mockRepo.semanticSearch as ReturnType<typeof vi.fn>).mockResolvedValue([match]);

    await service.checkSemantic(testEmbedding);

    expect(mockLogger.info).toHaveBeenCalledWith(
      expect.objectContaining({
        similarity: 0.92,
        matchUrl: 'https://example.com/similar-article',
        threshold: 0.85,
      }),
      'semantic duplicate detected'
    );
  });

  // Test C: happy path — similarity 0.70 < threshold 0.85 → isDuplicate: false (VS-2, FR-007 AC-2)
  it('should return isDuplicate false when similarity is below threshold', async () => {
    const match = makeMatchItem(0.70);
    (mockRepo.semanticSearch as ReturnType<typeof vi.fn>).mockResolvedValue([match]);

    const result: SemanticCheckResult = await service.checkSemantic(testEmbedding);

    expect(result.isDuplicate).toBe(false);
    expect(result.similarity).toBeUndefined();
    expect(result.matchUrl).toBeUndefined();
    expect(mockLogger.info).not.toHaveBeenCalled();
  });

  // Test D: happy path — custom threshold 0.90, similarity 0.87 → NOT duplicate (VS-3, FR-007 AC-3)
  it('should respect custom threshold from config', async () => {
    const customService = new SemanticDeduplicationService(mockRepo, 0.90, mockLogger);
    const match = makeMatchItem(0.87);
    (mockRepo.semanticSearch as ReturnType<typeof vi.fn>).mockResolvedValue([match]);

    const result: SemanticCheckResult = await customService.checkSemantic(testEmbedding);

    expect(result.isDuplicate).toBe(false);
    // 0.87 < 0.90 threshold — stored, not discarded
  });

  // Test E: boundary — empty embedding array → isDuplicate: false, no DB call
  it('should return isDuplicate false for empty embedding without querying DB', async () => {
    const result: SemanticCheckResult = await service.checkSemantic([]);

    expect(result.isDuplicate).toBe(false);
    expect(mockRepo.semanticSearch).not.toHaveBeenCalled();
  });

  // Test F: boundary — no embeddings in DB (empty result) → isDuplicate: false
  it('should return isDuplicate false when no existing embeddings found', async () => {
    (mockRepo.semanticSearch as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const result: SemanticCheckResult = await service.checkSemantic(testEmbedding);

    expect(result.isDuplicate).toBe(false);
  });

  // Test G: boundary — similarity exactly at threshold → NOT duplicate (strict >)
  it('should return isDuplicate false when similarity equals threshold exactly', async () => {
    const match = makeMatchItem(0.85);
    (mockRepo.semanticSearch as ReturnType<typeof vi.fn>).mockResolvedValue([match]);

    const result: SemanticCheckResult = await service.checkSemantic(testEmbedding);

    expect(result.isDuplicate).toBe(false);
    // Strict > not >= : 0.85 is NOT > 0.85
    expect(mockLogger.info).not.toHaveBeenCalled();
  });

  // Test H: error — DB error propagates to caller
  it('should propagate database errors from semanticSearch to caller', async () => {
    const dbError = new Error('Connection timeout');
    (mockRepo.semanticSearch as ReturnType<typeof vi.fn>).mockRejectedValue(dbError);

    await expect(service.checkSemantic(testEmbedding)).rejects.toThrow('Connection timeout');
  });

  // Test I: boundary — threshold 0.0 → everything is duplicate
  it('should treat everything as duplicate when threshold is 0.0', async () => {
    const zeroThresholdService = new SemanticDeduplicationService(mockRepo, 0.0, mockLogger);
    const match = makeMatchItem(0.01);
    (mockRepo.semanticSearch as ReturnType<typeof vi.fn>).mockResolvedValue([match]);

    const result: SemanticCheckResult = await zeroThresholdService.checkSemantic(testEmbedding);

    expect(result.isDuplicate).toBe(true);
    expect(result.similarity).toBe(0.01);
  });

  // Test J: boundary — threshold 1.0 → nothing is duplicate
  it('should treat nothing as duplicate when threshold is 1.0', async () => {
    const maxThresholdService = new SemanticDeduplicationService(mockRepo, 1.0, mockLogger);
    const match = makeMatchItem(0.99);
    (mockRepo.semanticSearch as ReturnType<typeof vi.fn>).mockResolvedValue([match]);

    const result: SemanticCheckResult = await maxThresholdService.checkSemantic(testEmbedding);

    expect(result.isDuplicate).toBe(false);
    // 0.99 is NOT > 1.0
  });

  // [integration] feature #11 — uses real test database
  describe('real database integration', () => {
    it('should check semantic similarity against real PostgreSQL with pgvector', async () => {
      const dbUrl = process.env.DATABASE_URL;
      if (!dbUrl) {
        console.log('[integration] skipped — DATABASE_URL not set');
        return;
      }

      const { getDb, closeDb, resetDb } = await import('../db/connection.js');
      const { ContentRepository: RealContentRepository } = await import('../repositories/content-repository.js');
      const { logger } = await import('../logger/index.js');

      resetDb();
      const db = getDb(dbUrl);
      const realRepo = new RealContentRepository(db);

      const testUrl = 'https://test.example.com/semantic-dedup-integration-11';

      // Clean up any previous test data
      await db.execute(sql`DELETE FROM contents WHERE url = ${testUrl}`);

      // Insert a content item with a known embedding
      const baseEmbedding = new Array(1024).fill(0);
      baseEmbedding[0] = 1.0; // unit vector in first dimension
      await realRepo.insert({
        title: 'Semantic Dedup Test',
        url: testUrl,
        source: 'test',
        content: 'Test content for semantic dedup',
        date: new Date('2026-03-22'),
        embedding: baseEmbedding,
        embeddingStatus: 'completed',
      });

      const realService = new SemanticDeduplicationService(realRepo, 0.85, logger);

      // Check with the same embedding — should be very similar (similarity ~1.0)
      const sameResult = await realService.checkSemantic(baseEmbedding);
      expect(sameResult.isDuplicate).toBe(true);
      expect(sameResult.similarity).toBeGreaterThan(0.85);

      // Check with a very different embedding — should not be duplicate
      const diffEmbedding = new Array(1024).fill(0);
      diffEmbedding[1023] = 1.0; // unit vector in last dimension (orthogonal)
      const diffResult = await realService.checkSemantic(diffEmbedding);
      expect(diffResult.isDuplicate).toBe(false);

      // Clean up
      await db.execute(sql`DELETE FROM contents WHERE url = ${testUrl}`);
      await closeDb();
    });
  });
});
