import { describe, it, expect, vi, beforeEach } from 'vitest';
import { sql } from 'drizzle-orm';
import { UrlDeduplicationService } from './url-dedup-service.js';
import type { DuplicateCheckResult, ProcessItemResult } from './url-dedup-service.js';
import type { ContentRepository, ContentItem, InsertContent } from '../repositories/content-repository.js';
import type { NormalizedItem } from './normalizer.js';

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
    findByUrl: vi.fn().mockResolvedValue(null),
    insert: vi.fn().mockResolvedValue({
      id: 'test-uuid-001',
      title: 'Test',
      url: 'https://example.com/new',
      source: 'test',
      content: 'content',
      date: new Date('2026-01-01'),
      category: null,
      tags: [],
      author: null,
      language: null,
      summary: null,
      sourceSpecific: null,
      embedding: null,
      embeddingStatus: 'pending',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as ContentItem),
    semanticSearch: vi.fn(),
    findBySource: vi.fn(),
    findNews: vi.fn(),
    countByQuery: vi.fn(),
    ...overrides,
  } as unknown as ContentRepository;
}

function makeNormalizedItem(overrides: Partial<NormalizedItem> = {}): NormalizedItem {
  return {
    title: 'Test Article',
    url: 'https://example.com/article-2',
    source: 'test',
    content: 'Article body content',
    date: new Date('2026-03-22'),
    category: 'news',
    tags: ['ai', 'test'],
    author: 'Test Author',
    language: 'en',
    summary: 'A test article',
    sourceSpecific: { publisher: 'Test Publisher' },
    ...overrides,
  };
}

const EXISTING_ITEM: ContentItem = {
  id: 'existing-uuid-001',
  title: 'Existing Article',
  url: 'https://example.com/article-1',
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
  embeddingStatus: 'pending',
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('UrlDeduplicationService', () => {
  let service: UrlDeduplicationService;
  let mockRepo: ContentRepository;
  let mockLogger: ReturnType<typeof makeMockLogger>;

  beforeEach(() => {
    mockLogger = makeMockLogger();
    mockRepo = makeMockContentRepo();
    service = new UrlDeduplicationService(mockRepo, mockLogger);
  });

  // === checkDuplicate tests ===

  describe('checkDuplicate', () => {
    // Test A: happy path — existing URL returns isDuplicate: true (VS-1, FR-006 AC-1)
    it('should return isDuplicate true when URL already exists in database', async () => {
      (mockRepo.findByUrl as ReturnType<typeof vi.fn>).mockResolvedValue(EXISTING_ITEM);

      const result: DuplicateCheckResult = await service.checkDuplicate('https://example.com/article-1');

      expect(result.isDuplicate).toBe(true);
      expect(result.existingUrl).toBe('https://example.com/article-1');
      // Wrong impl caught: always returning false; not calling findByUrl
      expect(mockRepo.findByUrl).toHaveBeenCalledWith('https://example.com/article-1');
    });

    // Test B: happy path — duplicate URL logs "duplicate URL skipped" (VS-1, FR-006 AC-1)
    it('should log "duplicate URL skipped" with url context when duplicate found', async () => {
      (mockRepo.findByUrl as ReturnType<typeof vi.fn>).mockResolvedValue(EXISTING_ITEM);

      await service.checkDuplicate('https://example.com/article-1');

      expect(mockLogger.info).toHaveBeenCalledWith(
        expect.objectContaining({ url: 'https://example.com/article-1' }),
        'duplicate URL skipped'
      );
      // Wrong impl caught: missing log statement or wrong log level
    });

    // Test C: happy path — non-existing URL returns isDuplicate: false (VS-2, FR-006 AC-2)
    it('should return isDuplicate false when URL does not exist in database', async () => {
      (mockRepo.findByUrl as ReturnType<typeof vi.fn>).mockResolvedValue(null);

      const result: DuplicateCheckResult = await service.checkDuplicate('https://example.com/article-2');

      expect(result.isDuplicate).toBe(false);
      expect(result.existingUrl).toBeUndefined();
      // Wrong impl caught: always returning true
      expect(mockLogger.info).not.toHaveBeenCalled();
    });

    // Test F: boundary — empty string URL returns isDuplicate: false
    it('should return isDuplicate false for empty string URL', async () => {
      const result: DuplicateCheckResult = await service.checkDuplicate('');

      expect(result.isDuplicate).toBe(false);
      // Should not even query the database for empty URL
      expect(mockRepo.findByUrl).not.toHaveBeenCalled();
    });

    // Test G: error — DB error propagates to caller
    it('should propagate database errors from findByUrl to caller', async () => {
      const dbError = new Error('Connection refused');
      (mockRepo.findByUrl as ReturnType<typeof vi.fn>).mockRejectedValue(dbError);

      await expect(service.checkDuplicate('https://example.com/test')).rejects.toThrow('Connection refused');
      // Wrong impl caught: swallowing exceptions silently
    });

    // Test I: boundary — URL with special characters (query params, fragments)
    it('should handle URLs with query params and fragments correctly', async () => {
      const specialUrl = 'https://example.com/page?q=hello%20world&lang=en#section-2';
      (mockRepo.findByUrl as ReturnType<typeof vi.fn>).mockResolvedValue(null);

      const result = await service.checkDuplicate(specialUrl);

      expect(result.isDuplicate).toBe(false);
      expect(mockRepo.findByUrl).toHaveBeenCalledWith(specialUrl);
      // Wrong impl caught: URL normalization/encoding bug stripping params
    });
  });

  // === processItem tests ===

  describe('processItem', () => {
    // Test D: happy path — new URL item is stored (VS-2, FR-006 AC-2)
    it('should store item and return stored true with id when URL is new', async () => {
      const item = makeNormalizedItem({ url: 'https://example.com/article-2' });
      (mockRepo.findByUrl as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      (mockRepo.insert as ReturnType<typeof vi.fn>).mockResolvedValue({
        ...EXISTING_ITEM,
        id: 'new-uuid-123',
        url: item.url,
        title: item.title,
      });

      const result: ProcessItemResult = await service.processItem(item);

      expect(result.stored).toBe(true);
      expect(result.id).toBe('new-uuid-123');
      // Verify insert was called with correct fields from NormalizedItem
      expect(mockRepo.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Test Article',
          url: 'https://example.com/article-2',
          source: 'test',
          content: 'Article body content',
          date: item.date,
          category: 'news',
          tags: ['ai', 'test'],
          author: 'Test Author',
          language: 'en',
          summary: 'A test article',
          sourceSpecific: { publisher: 'Test Publisher' },
        })
      );
      // Wrong impl caught: not calling insert, or not passing all fields
    });

    // Test E: happy path — existing URL item is NOT stored (VS-1, FR-006 AC-1)
    it('should return stored false with reason duplicate_url when URL already exists', async () => {
      const item = makeNormalizedItem({ url: 'https://example.com/article-1' });
      (mockRepo.findByUrl as ReturnType<typeof vi.fn>).mockResolvedValue(EXISTING_ITEM);

      const result: ProcessItemResult = await service.processItem(item);

      expect(result.stored).toBe(false);
      expect(result.reason).toBe('duplicate_url');
      // Must NOT call insert
      expect(mockRepo.insert).not.toHaveBeenCalled();
      // Wrong impl caught: inserting despite duplicate
    });

    // Test H: error — DB error on insert propagates to caller
    it('should propagate database errors from insert to caller', async () => {
      const item = makeNormalizedItem({ url: 'https://example.com/new-article' });
      (mockRepo.findByUrl as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      const insertError = new Error('disk full');
      (mockRepo.insert as ReturnType<typeof vi.fn>).mockRejectedValue(insertError);

      await expect(service.processItem(item)).rejects.toThrow('disk full');
      // Wrong impl caught: swallowing insert errors
    });

    // Test J: error — unique constraint violation (race condition) propagates
    it('should propagate unique constraint violation error on concurrent insert', async () => {
      const item = makeNormalizedItem({ url: 'https://example.com/race' });
      (mockRepo.findByUrl as ReturnType<typeof vi.fn>).mockResolvedValue(null);
      const constraintError = new Error('duplicate key value violates unique constraint "contents_url_unique"');
      (constraintError as any).code = '23505';
      (mockRepo.insert as ReturnType<typeof vi.fn>).mockRejectedValue(constraintError);

      await expect(service.processItem(item)).rejects.toThrow('duplicate key value violates unique constraint');
      // Wrong impl caught: silent data corruption on race condition
    });
  });

  // [integration] feature #10 — uses real test database
  describe('real database integration', () => {
    it('should detect duplicate URLs and store new URLs against real PostgreSQL', async () => {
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

      const testUrl = 'https://test.example.com/dedup-integration-10';

      // Clean up any previous test data
      await db.execute(sql`DELETE FROM contents WHERE url = ${testUrl}`);

      const realService = new UrlDeduplicationService(realRepo, logger);

      // First check: URL should NOT be a duplicate
      const firstCheck = await realService.checkDuplicate(testUrl);
      expect(firstCheck.isDuplicate).toBe(false);

      // Store an item via processItem
      const item = makeNormalizedItem({ url: testUrl, title: 'Integration Test Article' });
      const storeResult = await realService.processItem(item);
      expect(storeResult.stored).toBe(true);
      expect(storeResult.id).toBeDefined();
      expect(typeof storeResult.id).toBe('string');

      // Second check: same URL should now be a duplicate
      const secondCheck = await realService.checkDuplicate(testUrl);
      expect(secondCheck.isDuplicate).toBe(true);
      expect(secondCheck.existingUrl).toBe(testUrl);

      // processItem with same URL should return stored: false
      const dupResult = await realService.processItem(item);
      expect(dupResult.stored).toBe(false);
      expect(dupResult.reason).toBe('duplicate_url');

      // Clean up
      await db.execute(sql`DELETE FROM contents WHERE url = ${testUrl}`);
      await closeDb();
    });
  });
});
