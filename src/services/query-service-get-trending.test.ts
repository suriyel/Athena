import { describe, it, expect, vi } from 'vitest';
import { QueryService, extractNameFromUrl } from './query-service.js';
import type { ContentRepository, ContentItem } from '../repositories/content-repository.js';
import type { EmbeddingService } from './embedding-service.js';
import type { TrendingRepository, TrendingItem } from '../repositories/trending-repository.js';

// Security: N/A — internal service, param validation in MCP layer (Feature #16)

function createMockEmbeddingService(): EmbeddingService {
  return {
    generateEmbedding: vi.fn().mockResolvedValue([0.1, 0.2]),
    generateBatchEmbeddings: vi.fn().mockResolvedValue([]),
    isAvailable: vi.fn().mockResolvedValue(true),
  } as unknown as EmbeddingService;
}

function createMockTrendingRepo(overrides?: Partial<TrendingRepository>): TrendingRepository {
  return {
    findTrending: vi.fn().mockResolvedValue([]),
    recordStarCount: vi.fn(),
    getGrowth: vi.fn(),
    ...overrides,
  } as unknown as TrendingRepository;
}

function createMockContentRepo(overrides?: Partial<ContentRepository>): ContentRepository {
  return {
    semanticSearch: vi.fn().mockResolvedValue([]),
    countByQuery: vi.fn().mockResolvedValue(0),
    insert: vi.fn(),
    findByUrl: vi.fn().mockResolvedValue(null),
    findBySource: vi.fn(),
    findNews: vi.fn(),
    ...overrides,
  } as unknown as ContentRepository;
}

function makeTrendingItem(index: number, growth: number): TrendingItem {
  return {
    repoUrl: `https://github.com/owner${index}/repo${index}`,
    weeklyGrowth: growth,
    latestStars: 1000 + index * 100,
  };
}

function makeContentItem(index: number): ContentItem {
  return {
    id: `id-${index}`,
    title: `Owner${index}/Repo${index}`,
    url: `https://github.com/owner${index}/repo${index}`,
    source: 'github',
    content: `Full content for repo ${index}`,
    date: new Date('2026-03-20'),
    category: 'ai',
    tags: ['typescript', 'cli'],
    author: `author${index}`,
    language: 'en',
    summary: `A useful tool for developers #${index}`,
    sourceSpecific: { stars: 1000 + index * 100 },
    embedding: [0.1, 0.2],
    embeddingStatus: 'completed',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe('QueryService.getTrending', () => {
  // T1: happy path — trending items enriched with content details (VS-1, FR-002 AC-1)
  it('should return trending items enriched with content details', async () => {
    const trendingItems = [
      makeTrendingItem(1, 200),
      makeTrendingItem(2, 150),
      makeTrendingItem(3, 100),
    ];
    const findByUrlMock = vi.fn()
      .mockResolvedValueOnce(makeContentItem(1))
      .mockResolvedValueOnce(makeContentItem(2))
      .mockResolvedValueOnce(makeContentItem(3));

    const trendingRepo = createMockTrendingRepo({
      findTrending: vi.fn().mockResolvedValue(trendingItems),
    });
    const contentRepo = createMockContentRepo({ findByUrl: findByUrlMock });

    const qs = new QueryService(contentRepo, createMockEmbeddingService(), trendingRepo);
    const result = await qs.getTrending(10, 0);

    expect(result.results).toHaveLength(3);
    expect(result.total).toBe(3);

    const first = result.results[0];
    expect(first.name).toBe('Owner1/Repo1');
    expect(first.description).toBe('A useful tool for developers #1');
    expect(first.url).toBe('https://github.com/owner1/repo1');
    expect(first.stars).toBe(1100);
    expect(first.weeklyGrowth).toBe(200);
    expect(first.topics).toEqual(['typescript', 'cli']);
  });

  // T2: happy path — limit respected (FR-002 AC-2)
  it('should return exactly limit number of results', async () => {
    const items = Array.from({ length: 5 }, (_, i) => makeTrendingItem(i + 1, 500 - i * 50));
    const trendingRepo = createMockTrendingRepo({
      findTrending: vi.fn().mockResolvedValue(items),
    });
    const findByUrlMock = vi.fn();
    for (let i = 1; i <= 5; i++) {
      findByUrlMock.mockResolvedValueOnce(makeContentItem(i));
    }
    const contentRepo = createMockContentRepo({ findByUrl: findByUrlMock });

    const qs = new QueryService(contentRepo, createMockEmbeddingService(), trendingRepo);
    const result = await qs.getTrending(5, 0);

    expect(result.results).toHaveLength(5);
  });

  // T3: happy path — offset passed through to repo (FR-002 AC-3)
  it('should pass offset through to trending repository', async () => {
    const findTrendingMock = vi.fn().mockResolvedValue([]);
    const trendingRepo = createMockTrendingRepo({ findTrending: findTrendingMock });
    const contentRepo = createMockContentRepo();

    const qs = new QueryService(contentRepo, createMockEmbeddingService(), trendingRepo);
    await qs.getTrending(10, 10);

    expect(findTrendingMock).toHaveBeenCalledWith(10, 10);
  });

  // T9: boundary — empty trending list (VS-3, FR-002 AC-4)
  it('should return empty results when no trending data exists', async () => {
    const trendingRepo = createMockTrendingRepo({
      findTrending: vi.fn().mockResolvedValue([]),
    });
    const contentRepo = createMockContentRepo();

    const qs = new QueryService(contentRepo, createMockEmbeddingService(), trendingRepo);
    const result = await qs.getTrending(10, 0);

    expect(result.results).toEqual([]);
    expect(result.total).toBe(0);
  });

  // T10: boundary — content not found, use fallback values
  it('should use fallback values when content not found for trending URL', async () => {
    const trendingItems = [makeTrendingItem(1, 300)];
    const trendingRepo = createMockTrendingRepo({
      findTrending: vi.fn().mockResolvedValue(trendingItems),
    });
    const contentRepo = createMockContentRepo({
      findByUrl: vi.fn().mockResolvedValue(null),
    });

    const qs = new QueryService(contentRepo, createMockEmbeddingService(), trendingRepo);
    const result = await qs.getTrending(10, 0);

    expect(result.results).toHaveLength(1);
    const item = result.results[0];
    expect(item.name).toBe('owner1/repo1');
    expect(item.description).toBeNull();
    expect(item.url).toBe('https://github.com/owner1/repo1');
    expect(item.stars).toBe(1100);
    expect(item.weeklyGrowth).toBe(300);
    expect(item.topics).toEqual([]);
  });

  // T11: boundary — limit=1 returns single item
  it('should return exactly 1 result when limit is 1', async () => {
    const trendingRepo = createMockTrendingRepo({
      findTrending: vi.fn().mockResolvedValue([makeTrendingItem(1, 500)]),
    });
    const contentRepo = createMockContentRepo({
      findByUrl: vi.fn().mockResolvedValue(makeContentItem(1)),
    });

    const qs = new QueryService(contentRepo, createMockEmbeddingService(), trendingRepo);
    const result = await qs.getTrending(1, 0);

    expect(result.results).toHaveLength(1);
    expect(result.total).toBe(1);
    expect(result.results[0].name).toBe('Owner1/Repo1');
  });

  // T12: boundary — large offset returns empty
  it('should return empty results when offset is very large', async () => {
    const trendingRepo = createMockTrendingRepo({
      findTrending: vi.fn().mockResolvedValue([]),
    });
    const contentRepo = createMockContentRepo();

    const qs = new QueryService(contentRepo, createMockEmbeddingService(), trendingRepo);
    const result = await qs.getTrending(10, 9999);

    expect(result.results).toEqual([]);
    expect(result.total).toBe(0);
  });

  // T-NoRepo: guard — no trendingRepo provided returns empty
  it('should return empty results when no trending repository is provided', async () => {
    const contentRepo = createMockContentRepo();
    const qs = new QueryService(contentRepo, createMockEmbeddingService());
    const result = await qs.getTrending(10, 0);

    expect(result.results).toEqual([]);
    expect(result.total).toBe(0);
  });

  // T13: error — DB error propagates
  it('should propagate database errors from trending repository', async () => {
    const trendingRepo = createMockTrendingRepo({
      findTrending: vi.fn().mockRejectedValue(new Error('DB connection failed')),
    });
    const contentRepo = createMockContentRepo();

    const qs = new QueryService(contentRepo, createMockEmbeddingService(), trendingRepo);

    await expect(qs.getTrending(10, 0)).rejects.toThrow('DB connection failed');
  });

  // T-SummaryFallback: when summary is null, description falls back to content substring(0,200)
  it('should use content substring as description when summary is null', async () => {
    const contentItem = makeContentItem(1);
    contentItem.summary = null;
    // Use content longer than 200 chars to verify truncation
    contentItem.content = 'A'.repeat(300);
    const trendingRepo = createMockTrendingRepo({
      findTrending: vi.fn().mockResolvedValue([makeTrendingItem(1, 100)]),
    });
    const contentRepo = createMockContentRepo({
      findByUrl: vi.fn().mockResolvedValue(contentItem),
    });

    const qs = new QueryService(contentRepo, createMockEmbeddingService(), trendingRepo);
    const result = await qs.getTrending(10, 0);

    expect(result.results[0].description).toBe('A'.repeat(200));
  });

  // T14: happy path — null tags mapped to empty topics
  it('should map null tags to empty topics array', async () => {
    const contentItem = makeContentItem(1);
    contentItem.tags = null;
    const trendingRepo = createMockTrendingRepo({
      findTrending: vi.fn().mockResolvedValue([makeTrendingItem(1, 100)]),
    });
    const contentRepo = createMockContentRepo({
      findByUrl: vi.fn().mockResolvedValue(contentItem),
    });

    const qs = new QueryService(contentRepo, createMockEmbeddingService(), trendingRepo);
    const result = await qs.getTrending(10, 0);

    expect(result.results[0].topics).toEqual([]);
  });
});

describe('extractNameFromUrl', () => {
  // T15: boundary — valid GitHub URL
  it('should extract owner/repo from valid GitHub URL', () => {
    expect(extractNameFromUrl('https://github.com/owner/repo')).toBe('owner/repo');
  });

  // T16: boundary — malformed URL
  it('should return full string for malformed URL', () => {
    expect(extractNameFromUrl('malformed-url')).toBe('malformed-url');
  });

  it('should handle URL with trailing path segments', () => {
    expect(extractNameFromUrl('https://github.com/owner/repo/extra')).toBe('owner/repo');
  });
});

// [integration] feature#18 — verifies QueryService.getTrending wiring
describe('QueryService.getTrending integration', () => {
  it('[integration] should wire trending repo and content repo for end-to-end getTrending', async () => {
    const trendingItems = [makeTrendingItem(1, 250), makeTrendingItem(2, 120)];
    const trendingRepo = createMockTrendingRepo({
      findTrending: vi.fn().mockResolvedValue(trendingItems),
    });
    const findByUrlMock = vi.fn()
      .mockResolvedValueOnce(makeContentItem(1))
      .mockResolvedValueOnce(null); // second item has no content
    const contentRepo = createMockContentRepo({ findByUrl: findByUrlMock });

    const qs = new QueryService(contentRepo, createMockEmbeddingService(), trendingRepo);
    const result = await qs.getTrending(10, 0);

    expect(result.results).toHaveLength(2);
    // First: enriched from content
    expect(result.results[0].name).toBe('Owner1/Repo1');
    expect(result.results[0].topics).toEqual(['typescript', 'cli']);
    // Second: fallback
    expect(result.results[1].name).toBe('owner2/repo2');
    expect(result.results[1].description).toBeNull();
    expect(result.results[1].topics).toEqual([]);

    // Verify correct URLs passed to findByUrl
    expect(findByUrlMock).toHaveBeenCalledWith('https://github.com/owner1/repo1');
    expect(findByUrlMock).toHaveBeenCalledWith('https://github.com/owner2/repo2');
  });
});
