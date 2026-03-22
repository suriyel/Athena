import { describe, it, expect, vi } from 'vitest';
import { QueryService } from './query-service.js';
import type { ContentRepository } from '../repositories/content-repository.js';
import type { EmbeddingService } from './embedding-service.js';

// Security: N/A — query service is internal, no direct user input
// [no integration test] — QueryService.getNews maps repo results; repo tested in Feature #5

function createMockContentRepo(overrides?: Record<string, any>): ContentRepository {
  return {
    findNews: vi.fn().mockResolvedValue([]),
    countNews: vi.fn().mockResolvedValue(0),
    semanticSearch: vi.fn(),
    findByUrl: vi.fn(),
    findBySource: vi.fn(),
    countByQuery: vi.fn(),
    insert: vi.fn(),
    ...overrides,
  } as unknown as ContentRepository;
}

function createMockEmbeddingService(): EmbeddingService {
  return {
    generateEmbedding: vi.fn(),
    generateBatchEmbeddings: vi.fn(),
    isAvailable: vi.fn(),
  } as unknown as EmbeddingService;
}

function makeContentItem(overrides?: Record<string, any>) {
  return {
    id: 'uuid-1',
    title: 'Test Article',
    url: 'https://example.com/article',
    source: 'hackernews',
    content: 'Full content here',
    date: new Date('2026-03-20'),
    category: 'news',
    tags: ['ai', 'ml'],
    author: 'Author',
    language: 'en',
    summary: 'A summary',
    sourceSpecific: null,
    embedding: null,
    embeddingStatus: 'pending',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('QueryService.getNews', () => {
  // Test that getNews maps ContentItem[] to NewsItem[] correctly
  it('should map ContentItem fields to NewsItem fields', async () => {
    const contentItems = [
      makeContentItem({ title: 'Article 1', url: 'https://example.com/1', source: 'hackernews', summary: 'Sum 1', date: new Date('2026-03-22'), tags: ['ai'] }),
      makeContentItem({ title: 'Article 2', url: 'https://example.com/2', source: 'openai', summary: 'Sum 2', date: new Date('2026-03-21'), tags: ['ml'] }),
    ];
    const repo = createMockContentRepo({
      findNews: vi.fn().mockResolvedValue(contentItems),
      countNews: vi.fn().mockResolvedValue(2),
    });
    const qs = new QueryService(repo, createMockEmbeddingService());

    const result = await qs.getNews(undefined, undefined, 10, 0);

    expect(result.items).toHaveLength(2);
    expect(result.total).toBe(2);
    expect(result.items[0]).toEqual({
      title: 'Article 1',
      url: 'https://example.com/1',
      source: 'hackernews',
      summary: 'Sum 1',
      date: contentItems[0].date,
      tags: ['ai'],
    });
    expect(result.items[1]).toEqual({
      title: 'Article 2',
      url: 'https://example.com/2',
      source: 'openai',
      summary: 'Sum 2',
      date: contentItems[1].date,
      tags: ['ml'],
    });
  });

  // Test that getNews passes type and source to findNews
  it('should pass type and source to findNews', async () => {
    const repo = createMockContentRepo({
      findNews: vi.fn().mockResolvedValue([]),
      countNews: vi.fn().mockResolvedValue(0),
    });
    const qs = new QueryService(repo, createMockEmbeddingService());

    await qs.getNews('model_updates', 'openai', 5, 10);

    expect(repo.findNews).toHaveBeenCalledWith('model_updates', 'openai', 5, 10);
    expect(repo.countNews).toHaveBeenCalledWith('model_updates', 'openai');
  });

  // Test empty result
  it('should return empty items and total 0 when no content found', async () => {
    const repo = createMockContentRepo();
    const qs = new QueryService(repo, createMockEmbeddingService());

    const result = await qs.getNews(undefined, undefined, 10, 0);

    expect(result.items).toEqual([]);
    expect(result.total).toBe(0);
  });

  // Test that null tags are mapped to empty array
  it('should map null tags to empty array', async () => {
    const repo = createMockContentRepo({
      findNews: vi.fn().mockResolvedValue([makeContentItem({ tags: null })]),
      countNews: vi.fn().mockResolvedValue(1),
    });
    const qs = new QueryService(repo, createMockEmbeddingService());

    const result = await qs.getNews(undefined, undefined, 10, 0);

    expect(result.items[0].tags).toEqual([]);
  });

  // Test that total comes from countNews, not items length
  it('should use countNews for total, not items length', async () => {
    const repo = createMockContentRepo({
      findNews: vi.fn().mockResolvedValue([makeContentItem()]),
      countNews: vi.fn().mockResolvedValue(50),
    });
    const qs = new QueryService(repo, createMockEmbeddingService());

    const result = await qs.getNews(undefined, undefined, 1, 0);

    expect(result.items).toHaveLength(1);
    expect(result.total).toBe(50);
  });
});

// [integration] feature#19 — uses real PostgreSQL for getNews query
describe('QueryService.getNews real DB integration', () => {
  it('[integration] should getNews against real PostgreSQL with source and type filters', async () => {
    const dbUrl = process.env.DATABASE_URL;
    expect(dbUrl, 'DATABASE_URL must be set for integration test').toBeTruthy();

    const { sql } = await import('drizzle-orm');
    const { getDb, closeDb, resetDb } = await import('../db/connection.js');
    const { ContentRepository } = await import('../repositories/content-repository.js');

    resetDb();
    const db = getDb(dbUrl!);
    const contentRepo = new ContentRepository(db);

    const testUrls = [
      'https://test.example.com/real-news-19-a',
      'https://test.example.com/real-news-19-b',
      'https://test.example.com/real-news-19-c',
    ];

    try {
      // Clean up any leftover test data
      for (const url of testUrls) {
        await db.execute(sql`DELETE FROM contents WHERE url = ${url}`);
      }

      // Insert test content: 2 openai (model vendor) + 1 hackernews (general news)
      await contentRepo.insert({
        title: 'GPT-5 Released', url: testUrls[0], source: 'openai',
        content: 'OpenAI releases GPT-5', date: new Date('2026-03-22'), category: 'model_updates',
        tags: ['gpt', 'openai'], summary: 'GPT-5 is out',
      });
      await contentRepo.insert({
        title: 'Claude 5 Released', url: testUrls[1], source: 'anthropic',
        content: 'Anthropic releases Claude 5', date: new Date('2026-03-21'), category: 'model_updates',
        tags: ['claude', 'anthropic'], summary: 'Claude 5 is out',
      });
      await contentRepo.insert({
        title: 'HN Top Story', url: testUrls[2], source: 'hackernews',
        content: 'A trending story', date: new Date('2026-03-20'), category: 'news',
        tags: ['tech'], summary: 'Trending on HN',
      });

      const qs = new QueryService(contentRepo, createMockEmbeddingService());

      // Test 1: getNews with source filter to isolate test data
      const openaiNews = await qs.getNews(undefined, 'openai', 100, 0);
      const openaiTestItems = openaiNews.items.filter(i => testUrls.includes(i.url));
      expect(openaiTestItems.length).toBe(1);
      expect(openaiTestItems[0].source).toBe('openai');
      expect(openaiTestItems[0].title).toBe('GPT-5 Released');

      // Test 2: getNews with type=model_updates — should return only vendor sources
      const modelNews = await qs.getNews('model_updates', undefined, 100, 0);
      const modelTestItems = modelNews.items.filter(i => testUrls.includes(i.url));
      expect(modelTestItems.length).toBe(2);
      expect(modelTestItems.every(i => ['openai', 'anthropic'].includes(i.source))).toBe(true);

      // Test 3: getNews with type=model_updates + source=openai
      const filteredNews = await qs.getNews('model_updates', 'openai', 100, 0);
      const filteredTestItems = filteredNews.items.filter(i => testUrls.includes(i.url));
      expect(filteredTestItems.length).toBe(1);
      expect(filteredTestItems[0].source).toBe('openai');

      // Verify NewsItem shape
      const item = openaiTestItems[0];
      expect(item).toHaveProperty('title');
      expect(item).toHaveProperty('url');
      expect(item).toHaveProperty('source');
      expect(item).toHaveProperty('summary');
      expect(item).toHaveProperty('date');
      expect(item).toHaveProperty('tags');
    } finally {
      // Cleanup
      for (const url of testUrls) {
        await db.execute(sql`DELETE FROM contents WHERE url = ${url}`);
      }
      await closeDb();
    }
  });
});
