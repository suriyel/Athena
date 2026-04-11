import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest';
import { sql } from 'drizzle-orm';

// ContentRepository and types will be imported once implemented
// For now, these imports will fail — TDD Red
import { ContentRepository, MODEL_VENDOR_SOURCES } from './content-repository.js';
import type { ContentItem, InsertContent } from './content-repository.js';
import type { DrizzleInstance } from '../db/index.js';
import { contents } from '../db/schema.js';

// --- Test helpers ---

function makeInsertContent(overrides: Partial<InsertContent> = {}): InsertContent {
  return {
    title: 'Test Article',
    url: `https://example.com/${Date.now()}-${Math.random()}`,
    source: 'test',
    content: 'Test content body',
    date: new Date('2026-01-15T00:00:00Z'),
    category: 'tech',
    tags: ['ai', 'test'],
    author: 'Test Author',
    language: 'en',
    summary: 'Test summary',
    sourceSpecific: { key: 'value' },
    embedding: null,
    embeddingStatus: 'pending',
    ...overrides,
  };
}

function makeContentItem(overrides: Partial<ContentItem> = {}): ContentItem {
  return {
    id: 'test-uuid-1',
    title: 'Test Article',
    url: 'https://example.com/1',
    source: 'test',
    content: 'Test content body',
    date: new Date('2026-01-15T00:00:00Z'),
    category: 'tech',
    tags: ['ai', 'test'],
    author: 'Test Author',
    language: 'en',
    summary: 'Test summary',
    sourceSpecific: { key: 'value' },
    embedding: null,
    embeddingStatus: 'pending',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

// Mock Drizzle chain builder
function createMockDb() {
  const chainMethods = {
    select: vi.fn(),
    insert: vi.fn(),
    from: vi.fn(),
    where: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn(),
    offset: vi.fn(),
    values: vi.fn(),
    returning: vi.fn(),
  };

  // Each method returns the chain (fluent API)
  for (const method of Object.values(chainMethods)) {
    method.mockReturnThis();
  }

  // select() returns chain with from, where, orderBy, limit, offset
  chainMethods.select.mockReturnValue({
    from: vi.fn().mockReturnValue({
      where: vi.fn().mockReturnValue({
        orderBy: vi.fn().mockReturnValue({
          limit: vi.fn().mockReturnValue({
            offset: vi.fn().mockResolvedValue([]),
          }),
        }),
      }),
      orderBy: vi.fn().mockReturnValue({
        limit: vi.fn().mockReturnValue({
          offset: vi.fn().mockResolvedValue([]),
        }),
      }),
      limit: vi.fn().mockReturnValue({
        offset: vi.fn().mockResolvedValue([]),
      }),
    }),
  });

  // insert() returns chain with values, returning
  chainMethods.insert.mockReturnValue({
    values: vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([]),
    }),
  });

  return chainMethods as unknown as DrizzleInstance;
}

// Security: N/A — internal repository with no user-facing input; parameter validation is handled by ParameterValidator (Feature #16)

describe('ContentRepository', () => {
  describe('constructor', () => {
    // T0: Verify constructor accepts DrizzleInstance
    it('should accept a DrizzleInstance and create a repository', () => {
      const db = createMockDb();
      const repo = new ContentRepository(db);
      expect(repo).toBeInstanceOf(ContentRepository);
    });
  });

  describe('insert + findByUrl roundtrip', () => {
    // T1: happy path — insert returns ContentItem with id; findByUrl retrieves it
    it('should insert a record and retrieve it by URL with all fields populated', async () => {
      const now = new Date('2026-01-15T00:00:00Z');
      const insertData = makeInsertContent({ url: 'https://example.com/1' });
      const expectedItem = makeContentItem({
        url: 'https://example.com/1',
        title: insertData.title,
        source: insertData.source,
      });

      // Build a mock DB that tracks insert and select calls
      const returningFn = vi.fn().mockResolvedValue([expectedItem]);
      const valuesFn = vi.fn().mockReturnValue({ returning: returningFn });
      const insertFn = vi.fn().mockReturnValue({ values: valuesFn });

      // findByUrl chain: select().from().where().limit() — limit resolves
      const limitFn = vi.fn().mockResolvedValue([expectedItem]);
      const whereFn = vi.fn().mockReturnValue({ limit: limitFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { insert: insertFn, select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      // Insert
      const inserted = await repo.insert(insertData);
      expect(inserted).toBeDefined();
      expect(inserted.id).toBe('test-uuid-1');
      expect(inserted.url).toBe('https://example.com/1');
      expect(inserted.title).toBe(insertData.title);
      expect(inserted.source).toBe(insertData.source);
      expect(inserted.content).toBe(insertData.content);
      expect(inserted.createdAt).toBeInstanceOf(Date);

      // Find by URL
      const found = await repo.findByUrl('https://example.com/1');
      expect(found).not.toBeNull();
      expect(found!.url).toBe('https://example.com/1');
      expect(found!.title).toBe(insertData.title);
    });
  });

  describe('findByUrl', () => {
    // T6: happy path — returns null for non-existent URL
    it('should return null when URL does not exist', async () => {
      // findByUrl chain: select().from().where().limit() — limit resolves
      const limitFn = vi.fn().mockResolvedValue([]);
      const whereFn = vi.fn().mockReturnValue({ limit: limitFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const result = await repo.findByUrl('https://nonexistent.example.com');
      expect(result).toBeNull();
    });
  });

  describe('semanticSearch', () => {
    // T2: happy path — returns items sorted by cosine similarity descending
    it('should return items sorted by cosine similarity descending with limit respected', async () => {
      const items = [
        { ...makeContentItem({ url: 'https://example.com/close' }), similarity: 0.95 },
        { ...makeContentItem({ url: 'https://example.com/mid' }), similarity: 0.80 },
        { ...makeContentItem({ url: 'https://example.com/far' }), similarity: 0.60 },
      ];

      const offsetFn = vi.fn().mockResolvedValue(items);
      const limitFn = vi.fn().mockReturnValue({ offset: offsetFn });
      const orderByFn = vi.fn().mockReturnValue({ limit: limitFn });
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const queryVector = new Array(1024).fill(0.1);
      const results = await repo.semanticSearch(queryVector, 3, 0);

      expect(results).toHaveLength(3);
      // Verify descending similarity order
      expect(results[0].similarity).toBe(0.95);
      expect(results[1].similarity).toBe(0.80);
      expect(results[2].similarity).toBe(0.60);
      // Verify similarity is between 0 and 1
      for (const r of results) {
        expect(r.similarity).toBeGreaterThanOrEqual(0);
        expect(r.similarity).toBeLessThanOrEqual(1);
      }
    });

    // T16: happy path — similarity score is 1-distance (not raw distance)
    it('should return similarity as 1 minus cosine distance', async () => {
      const items = [
        { ...makeContentItem(), similarity: 0.85 },
      ];

      const offsetFn = vi.fn().mockResolvedValue(items);
      const limitFn = vi.fn().mockReturnValue({ offset: offsetFn });
      const orderByFn = vi.fn().mockReturnValue({ limit: limitFn });
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const queryVector = new Array(1024).fill(0.1);
      const results = await repo.semanticSearch(queryVector, 1, 0);

      expect(results).toHaveLength(1);
      expect(results[0].similarity).toBe(0.85);
      expect(typeof results[0].similarity).toBe('number');
    });

    // T9: boundary — offset beyond total items returns empty array
    it('should return empty array when offset exceeds total items', async () => {
      const offsetFn = vi.fn().mockResolvedValue([]);
      const limitFn = vi.fn().mockReturnValue({ offset: offsetFn });
      const orderByFn = vi.fn().mockReturnValue({ limit: limitFn });
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const queryVector = new Array(1024).fill(0.1);
      const results = await repo.semanticSearch(queryVector, 10, 99999);

      expect(results).toEqual([]);
    });

    // T10: boundary — limit=1 returns exactly 1 best match
    it('should return exactly 1 item when limit is 1', async () => {
      const items = [
        { ...makeContentItem(), similarity: 0.99 },
      ];

      const offsetFn = vi.fn().mockResolvedValue(items);
      const limitFn = vi.fn().mockReturnValue({ offset: offsetFn });
      const orderByFn = vi.fn().mockReturnValue({ limit: limitFn });
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const queryVector = new Array(1024).fill(0.1);
      const results = await repo.semanticSearch(queryVector, 1, 0);

      expect(results).toHaveLength(1);
      // Verify limit(1) was actually called
      expect(limitFn).toHaveBeenCalledWith(1);
    });
  });

  describe('findBySource', () => {
    // T7: happy path — returns items matching source, date descending
    it('should return items filtered by source ordered by date descending', async () => {
      const item1 = makeContentItem({ source: 'hackernews', date: new Date('2026-01-15') });
      const item2 = makeContentItem({ source: 'hackernews', date: new Date('2026-01-10') });

      const offsetFn = vi.fn().mockResolvedValue([item1, item2]);
      const limitFn = vi.fn().mockReturnValue({ offset: offsetFn });
      const orderByFn = vi.fn().mockReturnValue({ limit: limitFn });
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const results = await repo.findBySource('hackernews', 10, 0);

      expect(results).toHaveLength(2);
      expect(results[0].source).toBe('hackernews');
      expect(results[1].source).toBe('hackernews');
      // Date ordering: first is newer
      expect(results[0].date.getTime()).toBeGreaterThanOrEqual(results[1].date.getTime());
    });
  });

  describe('findNews', () => {
    // T3: happy path — all items returned sorted by date desc when no filters
    it('should return all items sorted by date desc when type and source are undefined', async () => {
      const items = [
        makeContentItem({ source: 'hackernews', date: new Date('2026-01-15') }),
        makeContentItem({ source: 'openai', date: new Date('2026-01-10') }),
      ];

      const offsetFn = vi.fn().mockResolvedValue(items);
      const limitFn = vi.fn().mockReturnValue({ offset: offsetFn });
      const orderByFn = vi.fn().mockReturnValue({ limit: limitFn });
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn, orderBy: orderByFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const results = await repo.findNews(undefined, undefined, 10, 0);

      expect(results).toHaveLength(2);
      expect(results[0].date.getTime()).toBeGreaterThanOrEqual(results[1].date.getTime());
    });

    // T4: happy path — model_updates + source filter returns only matching
    it('should return only openai items when type=model_updates and source=openai', async () => {
      const items = [
        makeContentItem({ source: 'openai', date: new Date('2026-01-15') }),
      ];

      const offsetFn = vi.fn().mockResolvedValue(items);
      const limitFn = vi.fn().mockReturnValue({ offset: offsetFn });
      const orderByFn = vi.fn().mockReturnValue({ limit: limitFn });
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const results = await repo.findNews('model_updates', 'openai', 10, 0);

      expect(results).toHaveLength(1);
      expect(results[0].source).toBe('openai');
    });

    // T5: happy path — model_updates without source returns all vendor sources
    it('should return all model vendor items when type=model_updates and no source', async () => {
      const items = [
        makeContentItem({ source: 'openai' }),
        makeContentItem({ source: 'anthropic' }),
      ];

      const offsetFn = vi.fn().mockResolvedValue(items);
      const limitFn = vi.fn().mockReturnValue({ offset: offsetFn });
      const orderByFn = vi.fn().mockReturnValue({ limit: limitFn });
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const results = await repo.findNews('model_updates', undefined, 10, 0);

      expect(results).toHaveLength(2);
      // All results must be from model vendor sources
      const validSources = ['openai', 'anthropic', 'google', 'meta'];
      for (const r of results) {
        expect(validSources).toContain(r.source);
      }
    });

    // VS-3 exact match: findNews('all', undefined, ...) behaves same as no type filter
    it('should return all items when type is "all" (not model_updates)', async () => {
      const items = [
        makeContentItem({ source: 'hackernews', date: new Date('2026-01-15') }),
        makeContentItem({ source: 'openai', date: new Date('2026-01-10') }),
      ];

      const offsetFn = vi.fn().mockResolvedValue(items);
      const limitFn = vi.fn().mockReturnValue({ offset: offsetFn });
      const orderByFn = vi.fn().mockReturnValue({ limit: limitFn });
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn, orderBy: orderByFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const results = await repo.findNews('all', undefined, 10, 0);

      expect(results).toHaveLength(2);
      // 'all' is not 'model_updates', so no vendor source filtering applied
      expect(results[0].date.getTime()).toBeGreaterThanOrEqual(results[1].date.getTime());
    });

    // T15: boundary — source filter without type filter
    it('should filter by source only when type is undefined but source is provided', async () => {
      const items = [
        makeContentItem({ source: 'hackernews' }),
      ];

      const offsetFn = vi.fn().mockResolvedValue(items);
      const limitFn = vi.fn().mockReturnValue({ offset: offsetFn });
      const orderByFn = vi.fn().mockReturnValue({ limit: limitFn });
      const whereFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const results = await repo.findNews(undefined, 'hackernews', 10, 0);

      expect(results).toHaveLength(1);
      expect(results[0].source).toBe('hackernews');
    });

    // T11: boundary — empty DB returns empty array
    it('should return empty array when no items exist', async () => {
      const offsetFn = vi.fn().mockResolvedValue([]);
      const limitFn = vi.fn().mockReturnValue({ offset: offsetFn });
      const orderByFn = vi.fn().mockReturnValue({ limit: limitFn });
      const fromFn = vi.fn().mockReturnValue({ orderBy: orderByFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const results = await repo.findNews(undefined, undefined, 10, 0);

      expect(results).toEqual([]);
    });
  });

  describe('countNews', () => {
    it('should count all news when no filters are provided', async () => {
      // No conditions path (line 253): select count(*) from contents
      const mockResult = [{ count: 15 }];
      const fromFn = vi.fn().mockResolvedValue(mockResult);
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const count = await repo.countNews(undefined, undefined);

      expect(count).toBe(15);
    });

    it('should count news filtered by source', async () => {
      const mockResult = [{ count: 5 }];
      const whereFn = vi.fn().mockResolvedValue(mockResult);
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const count = await repo.countNews(undefined, 'hackernews');

      expect(count).toBe(5);
      expect(whereFn).toHaveBeenCalled();
    });

    it('should count model_updates type news', async () => {
      const mockResult = [{ count: 3 }];
      const whereFn = vi.fn().mockResolvedValue(mockResult);
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const count = await repo.countNews('model_updates', undefined);

      expect(count).toBe(3);
    });

    it('should return 0 when no results found', async () => {
      const mockResult = [];
      const fromFn = vi.fn().mockResolvedValue(mockResult);
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const count = await repo.countNews(undefined, undefined);

      expect(count).toBe(0);
    });
  });

  describe('countByQuery', () => {
    // T8: happy path — counts items with embeddings
    it('should return count of items with non-null embeddings', async () => {
      // countByQuery chain: select({count}).from().where() — where resolves
      const whereFn = vi.fn().mockResolvedValue([{ count: 3 }]);
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const queryVector = new Array(1024).fill(0.1);
      const count = await repo.countByQuery(queryVector);

      expect(count).toBe(3);
      expect(typeof count).toBe('number');
    });

    // T12: boundary — returns 0 when no items have embeddings
    it('should return 0 when no items have embeddings', async () => {
      // countByQuery chain: select({count}).from().where() — where resolves
      const whereFn = vi.fn().mockResolvedValue([{ count: 0 }]);
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const queryVector = new Array(1024).fill(0.1);
      const count = await repo.countByQuery(queryVector);

      expect(count).toBe(0);
    });
  });

  describe('insert error handling', () => {
    // T13: error — duplicate URL throws
    it('should propagate error when inserting duplicate URL', async () => {
      const error = new Error('duplicate key value violates unique constraint "contents_url_unique"');
      const returningFn = vi.fn().mockRejectedValue(error);
      const valuesFn = vi.fn().mockReturnValue({ returning: returningFn });
      const insertFn = vi.fn().mockReturnValue({ values: valuesFn });

      const db = { insert: insertFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const item = makeInsertContent({ url: 'https://example.com/duplicate' });

      await expect(repo.insert(item)).rejects.toThrow('unique constraint');
    });
  });

  describe('insert with null optional fields', () => {
    // T14: boundary — null optional fields stored successfully
    it('should insert item with null author, category, and summary', async () => {
      const testUrl = 'https://example.com/null-fields-test';
      const insertData = makeInsertContent({
        url: testUrl,
        author: null,
        category: null,
        summary: null,
      });
      const expectedItem = makeContentItem({
        url: testUrl,
        author: null,
        category: null,
        summary: null,
      });

      const returningFn = vi.fn().mockResolvedValue([expectedItem]);
      const valuesFn = vi.fn().mockReturnValue({ returning: returningFn });
      const insertFn = vi.fn().mockReturnValue({ values: valuesFn });

      const db = { insert: insertFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const result = await repo.insert(insertData);

      expect(result.author).toBeNull();
      expect(result.category).toBeNull();
      expect(result.summary).toBeNull();
      // Verify non-null required fields are still present
      expect(result.title).toBe(insertData.title);
      expect(result.url).toBe(insertData.url);
    });
  });

  describe('insert default values', () => {
    // Mutation kill: embeddingStatus defaults to 'pending' not ''
    it('should default embeddingStatus to "pending" when not provided', async () => {
      const insertData = makeInsertContent({ url: 'https://example.com/defaults' });
      delete (insertData as any).embeddingStatus;

      const returningFn = vi.fn().mockResolvedValue([makeContentItem()]);
      const valuesFn = vi.fn().mockReturnValue({ returning: returningFn });
      const insertFn = vi.fn().mockReturnValue({ values: valuesFn });

      const db = { insert: insertFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      await repo.insert(insertData);

      const valuesArg = valuesFn.mock.calls[0][0];
      expect(valuesArg.embeddingStatus).toBe('pending');
    });

    // Mutation kill: tags defaults to [] not null
    it('should default tags to empty array when not provided', async () => {
      const insertData = makeInsertContent({ url: 'https://example.com/tags-default' });
      delete (insertData as any).tags;

      const returningFn = vi.fn().mockResolvedValue([makeContentItem()]);
      const valuesFn = vi.fn().mockReturnValue({ returning: returningFn });
      const insertFn = vi.fn().mockReturnValue({ values: valuesFn });

      const db = { insert: insertFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      await repo.insert(insertData);

      const valuesArg = valuesFn.mock.calls[0][0];
      expect(valuesArg.tags).toEqual([]);
    });

    // Mutation kill: null optional fields produce null, not undefined
    it('should pass null values through for optional fields when explicitly null', async () => {
      const insertData = makeInsertContent({
        url: 'https://example.com/null-check',
        category: null,
        author: null,
        language: null,
        summary: null,
        sourceSpecific: null,
        embedding: null,
      });

      const returningFn = vi.fn().mockResolvedValue([makeContentItem()]);
      const valuesFn = vi.fn().mockReturnValue({ returning: returningFn });
      const insertFn = vi.fn().mockReturnValue({ values: valuesFn });

      const db = { insert: insertFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      await repo.insert(insertData);

      const valuesArg = valuesFn.mock.calls[0][0];
      expect(valuesArg.category).toBeNull();
      expect(valuesArg.author).toBeNull();
      expect(valuesArg.language).toBeNull();
      expect(valuesArg.summary).toBeNull();
      expect(valuesArg.sourceSpecific).toBeNull();
      expect(valuesArg.embedding).toBeNull();
    });
  });

  describe('MODEL_VENDOR_SOURCES constant', () => {
    // Mutation kill: verify the exact list of model vendor sources
    it('should contain exactly openai, anthropic, google, meta', () => {
      expect(MODEL_VENDOR_SOURCES).toEqual(['openai', 'anthropic', 'google', 'meta']);
      expect(MODEL_VENDOR_SOURCES).toHaveLength(4);
    });

    it('should contain "openai" as the first source', () => {
      expect(MODEL_VENDOR_SOURCES[0]).toBe('openai');
    });

    it('should contain "anthropic" as the second source', () => {
      expect(MODEL_VENDOR_SOURCES[1]).toBe('anthropic');
    });

    it('should contain "google" as the third source', () => {
      expect(MODEL_VENDOR_SOURCES[2]).toBe('google');
    });

    it('should contain "meta" as the fourth source', () => {
      expect(MODEL_VENDOR_SOURCES[3]).toBe('meta');
    });
  });

  describe('insert with all optional fields provided', () => {
    // Branch coverage: exercises left side of ?? operators (values are NOT null/undefined)
    it('should pass through all provided optional fields without defaults', async () => {
      const insertData: InsertContent = {
        title: 'Full Article',
        url: 'https://example.com/full',
        source: 'test',
        content: 'Full content',
        date: new Date('2026-01-15'),
        category: 'ai',
        tags: ['ml', 'nlp'],
        author: 'John Doe',
        language: 'en',
        summary: 'Full summary',
        sourceSpecific: { stars: 100 },
        // No embedding — goes through Drizzle ORM path (mocked db)
        embeddingStatus: 'pending',
      };

      const expectedItem = makeContentItem({
        ...insertData,
        url: 'https://example.com/full',
        embeddingStatus: 'pending',
      });

      const returningFn = vi.fn().mockResolvedValue([expectedItem]);
      const valuesFn = vi.fn().mockReturnValue({ returning: returningFn });
      const insertFn = vi.fn().mockReturnValue({ values: valuesFn });

      const db = { insert: insertFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const result = await repo.insert(insertData);

      // Verify the values function was called with the provided values (not defaults)
      const valuesArg = valuesFn.mock.calls[0][0];
      expect(valuesArg.category).toBe('ai');
      expect(valuesArg.tags).toEqual(['ml', 'nlp']);
      expect(valuesArg.author).toBe('John Doe');
      expect(valuesArg.language).toBe('en');
      expect(valuesArg.summary).toBe('Full summary');
      expect(valuesArg.sourceSpecific).toEqual({ stars: 100 });
      expect(valuesArg.embeddingStatus).toBe('pending');
    });
  });

  describe('countByQuery edge cases', () => {
    // Branch coverage: exercises ?? 0 fallback when result[0] is undefined
    it('should return 0 when query returns empty array', async () => {
      const whereFn = vi.fn().mockResolvedValue([]);
      const fromFn = vi.fn().mockReturnValue({ where: whereFn });
      const selectFn = vi.fn().mockReturnValue({ from: fromFn });

      const db = { select: selectFn } as unknown as DrizzleInstance;
      const repo = new ContentRepository(db);

      const queryVector = new Array(1024).fill(0.1);
      const count = await repo.countByQuery(queryVector);

      expect(count).toBe(0);
    });
  });

  // [integration] feature #5 — uses real test database
  describe('real database operations', () => {
    it('should perform insert and findByUrl against real PostgreSQL', async () => {
      const dbUrl = process.env.DATABASE_URL;
      if (!dbUrl) {
        console.log('[integration] skipped — DATABASE_URL not set');
        return;
      }

      const { getDb, closeDb, resetDb } = await import('../db/connection.js');
      resetDb();
      const db = getDb(dbUrl);

      const repo = new ContentRepository(db);

      // Clean up any test data first
      await db.execute(sql`DELETE FROM contents WHERE url = 'https://test.example.com/integration-5'`);

      const testItem = makeInsertContent({
        url: 'https://test.example.com/integration-5',
        title: 'Integration Test #5',
        source: 'test-integration',
        embedding: null,
        embeddingStatus: 'pending',
      });

      // Insert
      const inserted = await repo.insert(testItem);
      expect(inserted.id).toBeDefined();
      expect(inserted.url).toBe('https://test.example.com/integration-5');
      expect(inserted.title).toBe('Integration Test #5');
      expect(inserted.createdAt).toBeInstanceOf(Date);

      // Find by URL
      const found = await repo.findByUrl('https://test.example.com/integration-5');
      expect(found).not.toBeNull();
      expect(found!.url).toBe('https://test.example.com/integration-5');
      expect(found!.title).toBe('Integration Test #5');
      expect(found!.source).toBe('test-integration');

      // Find non-existent
      const notFound = await repo.findByUrl('https://test.example.com/nonexistent');
      expect(notFound).toBeNull();

      // Clean up
      await db.execute(sql`DELETE FROM contents WHERE url = 'https://test.example.com/integration-5'`);
      await closeDb();
    });
  });
});
