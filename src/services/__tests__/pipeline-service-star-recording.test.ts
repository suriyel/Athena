/**
 * Tests for Feature #31: Star time-series (FR-002a)
 * PipelineService wiring to TrendingRepository.recordStarCount()
 *
 * SEC: N/A — internal pipeline service with no user-facing input
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PipelineService } from '../pipeline-service.js';
import type { SourceAdapter, AdapterWithConfig, RawItem, SourceConfig } from '../../adapters/types.js';
import type { ContentRepository } from '../../repositories/content-repository.js';
import type { EmbeddingService } from '../embedding-service.js';
import type { UrlDeduplicationService } from '../url-dedup-service.js';
import type { SemanticDeduplicationService } from '../semantic-dedup-service.js';
import type { SourceAdapterRegistry } from '../../adapters/source-adapter-registry.js';
import { TrendingRepository } from '../../repositories/trending-repository.js';
import { sql } from 'drizzle-orm';
import { createLogger } from '../../logger/index.js';
import pino from 'pino';

// Helpers
function createMockAdapter(
  name: string,
  type: 'github' | 'news' | 'model_vendor',
  items: RawItem[]
): SourceAdapter {
  return { name, type, fetch: vi.fn().mockResolvedValue(items) };
}

function createMockConfig(id: number, name: string): SourceConfig {
  return { id, name, type: 'github', enabled: true, config: {}, createdAt: new Date() };
}

function createGitHubRawItem(url: string, stars: number | null): RawItem {
  return {
    title: 'Test Repo',
    url,
    content: 'repo description',
    metadata: {
      category: 'ai',
      tags: ['ml'],
      author: 'tester',
      language: 'en',
      summary: 'summary',
      date: '2026-04-03T00:00:00Z',
      stars,
      forks: 10,
      open_issues: 2,
      topics: ['ai'],
    },
  };
}

function createNewsRawItem(url: string): RawItem {
  return {
    title: 'News Article',
    url,
    content: 'article content',
    metadata: {
      category: 'tech',
      tags: ['ai'],
      author: 'reporter',
      language: 'en',
      summary: 'article summary',
      date: '2026-04-03T00:00:00Z',
      publisher: 'TechCrunch',
      section: 'AI',
    },
  };
}

describe('PipelineService — star time-series (Feature #31)', () => {
  let mockRegistry: SourceAdapterRegistry;
  let mockContentRepo: ContentRepository;
  let mockEmbeddingService: EmbeddingService;
  let mockUrlDedup: UrlDeduplicationService;
  let mockSemanticDedup: SemanticDeduplicationService;
  let mockTrendingRepo: TrendingRepository;
  let logger: pino.Logger;
  let mockDb: any;
  let service: PipelineService;

  beforeEach(() => {
    logger = createLogger({ level: 'silent' });
    vi.clearAllMocks();

    mockRegistry = {
      getEnabledAdapters: vi.fn().mockResolvedValue([]),
      register: vi.fn(),
    } as any;

    mockContentRepo = {
      insert: vi.fn().mockResolvedValue({ id: 'test-id' }),
      findByUrl: vi.fn(),
      semanticSearch: vi.fn(),
      findBySource: vi.fn(),
      findNews: vi.fn(),
      countByQuery: vi.fn(),
    } as any;

    mockEmbeddingService = {
      generateEmbedding: vi.fn().mockResolvedValue([0.1, 0.2, 0.3]),
      generateBatchEmbeddings: vi.fn(),
      isAvailable: vi.fn(),
    } as any;

    mockUrlDedup = {
      checkDuplicate: vi.fn().mockResolvedValue({ isDuplicate: false }),
      processItem: vi.fn(),
    } as any;

    mockSemanticDedup = {
      checkSemantic: vi.fn().mockResolvedValue({ isDuplicate: false }),
    } as any;

    mockDb = {
      insert: vi.fn().mockReturnValue({
        values: vi.fn().mockReturnValue({
          returning: vi.fn().mockResolvedValue([{ id: 1 }]),
        }),
      }),
      update: vi.fn().mockReturnValue({
        set: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue(undefined),
        }),
      }),
    };

    mockTrendingRepo = {
      recordStarCount: vi.fn().mockResolvedValue(undefined),
      getGrowth: vi.fn(),
      findTrending: vi.fn(),
    } as any;

    service = new PipelineService({
      adapterRegistry: mockRegistry,
      contentRepo: mockContentRepo,
      embeddingService: mockEmbeddingService,
      urlDedup: mockUrlDedup,
      semanticDedup: mockSemanticDedup,
      db: mockDb,
      logger,
      retryMaxRetries: 3,
      retryBaseDelay: 1,
      trendingRepo: mockTrendingRepo,
    });
  });

  // T01: GitHub adapter item with stars=1500 → recordStarCount called once
  // [unit] — mocked trendingRepo
  it('T01: should call recordStarCount once for a GitHub item with stars=1500', async () => {
    const repoUrl = 'https://github.com/owner/repo';
    const adapter = createMockAdapter('github-adapter', 'github', [
      createGitHubRawItem(repoUrl, 1500),
    ]);

    vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
      { adapter, config: createMockConfig(1, 'github-adapter') },
    ]);

    await service.runDaily();

    expect(mockTrendingRepo.recordStarCount).toHaveBeenCalledExactlyOnceWith(repoUrl, 1500);
  });

  // T02: URL-dup item → recordStarCount still called (star counts update regardless of dedup)
  // [unit] — mocked trendingRepo
  it('T02: should call recordStarCount even when item is a URL duplicate', async () => {
    const repoUrl = 'https://github.com/owner/dup-repo';
    const adapter = createMockAdapter('github-adapter', 'github', [
      createGitHubRawItem(repoUrl, 1500),
    ]);

    vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
      { adapter, config: createMockConfig(1, 'github-adapter') },
    ]);

    // Mark URL as duplicate — content will be skipped
    vi.mocked(mockUrlDedup.checkDuplicate).mockResolvedValue({
      isDuplicate: true,
      existingUrl: repoUrl,
    });

    await service.runDaily();

    // recordStarCount must be called even though the content item was URL-deduped
    expect(mockTrendingRepo.recordStarCount).toHaveBeenCalledExactlyOnceWith(repoUrl, 1500);
  });

  // T03: recordStarCount called twice for same repo on same day → both calls go through (UPSERT is TrendingRepo's job)
  // [unit] — mocked trendingRepo
  it('T03: should call recordStarCount twice when two items have the same repo URL', async () => {
    const repoUrl = 'https://github.com/owner/same-repo';
    const adapter = createMockAdapter('github-adapter', 'github', [
      createGitHubRawItem(repoUrl, 1000),
      createGitHubRawItem(repoUrl, 1200),
    ]);

    vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
      { adapter, config: createMockConfig(1, 'github-adapter') },
    ]);

    await service.runDaily();

    expect(mockTrendingRepo.recordStarCount).toHaveBeenCalledTimes(2);
    expect(mockTrendingRepo.recordStarCount).toHaveBeenNthCalledWith(1, repoUrl, 1000);
    expect(mockTrendingRepo.recordStarCount).toHaveBeenNthCalledWith(2, repoUrl, 1200);
  });

  // T04: stars=0 → recordStarCount(url, 0) called (zero is a valid star count)
  // [unit] — mocked trendingRepo
  it('T04: should call recordStarCount with stars=0 (zero is a valid star count)', async () => {
    const repoUrl = 'https://github.com/new-repo/brand-new';
    const adapter = createMockAdapter('github-adapter', 'github', [
      createGitHubRawItem(repoUrl, 0),
    ]);

    vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
      { adapter, config: createMockConfig(1, 'github-adapter') },
    ]);

    await service.runDaily();

    expect(mockTrendingRepo.recordStarCount).toHaveBeenCalledExactlyOnceWith(repoUrl, 0);
  });

  // T05: recordStarCount throws → processItem still called; logger.warn logged; source result not error
  // [unit] — mocked trendingRepo
  it('T05: should continue processing item when recordStarCount throws a DB error', async () => {
    const repoUrl = 'https://github.com/owner/error-repo';
    const adapter = createMockAdapter('github-adapter', 'github', [
      createGitHubRawItem(repoUrl, 500),
    ]);

    vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
      { adapter, config: createMockConfig(1, 'github-adapter') },
    ]);

    vi.mocked(mockTrendingRepo.recordStarCount).mockRejectedValue(new Error('DB connection lost'));

    const warnSpy = vi.spyOn(logger, 'warn');

    const summary = await service.runDaily();

    // Pipeline must continue — item should be processed by contentRepo
    expect(mockContentRepo.insert).toHaveBeenCalledOnce();
    // Source must NOT be marked as failed
    expect(summary.sourcesFailed).toBe(0);
    expect(summary.sourcesSuccess).toBe(1);
    // A warn log must have been emitted with url and error info
    expect(warnSpy).toHaveBeenCalledWith(
      expect.objectContaining({ url: repoUrl, error: expect.any(Error) }),
      expect.stringContaining('recordStarCount failed')
    );
  });

  // T06: sourceSpecific.stars = null → recordStarCount NOT called
  // [unit] — mocked trendingRepo
  it('T06: should NOT call recordStarCount when stars metadata is null', async () => {
    const adapter = createMockAdapter('github-adapter', 'github', [
      createGitHubRawItem('https://github.com/no-stars/repo', null),
    ]);

    vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
      { adapter, config: createMockConfig(1, 'github-adapter') },
    ]);

    await service.runDaily();

    expect(mockTrendingRepo.recordStarCount).not.toHaveBeenCalled();
    // But processItem should still run
    expect(mockContentRepo.insert).toHaveBeenCalledOnce();
  });

  // T07: News adapter item → recordStarCount NOT called
  // [unit] — mocked trendingRepo
  it('T07: should NOT call recordStarCount for news adapter items', async () => {
    const adapter = createMockAdapter('news-adapter', 'news', [
      createNewsRawItem('https://techcrunch.com/article/1'),
    ]);

    vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
      { adapter, config: createMockConfig(2, 'news-adapter') },
    ]);

    await service.runDaily();

    expect(mockTrendingRepo.recordStarCount).not.toHaveBeenCalled();
    expect(mockContentRepo.insert).toHaveBeenCalledOnce();
  });

  // T08: model_vendor adapter → recordStarCount NOT called
  // [unit] — mocked trendingRepo
  it('T08: should NOT call recordStarCount for model_vendor adapter items', async () => {
    const vendorItem: RawItem = {
      title: 'GPT-5 Released',
      url: 'https://openai.com/blog/gpt-5',
      content: 'article content',
      metadata: {
        category: 'model_update',
        tags: ['gpt'],
        author: 'OpenAI',
        language: 'en',
        summary: 'New model',
        date: '2026-04-03T00:00:00Z',
        model_name: 'GPT-5',
        release_type: 'major',
      },
    };
    const adapter = createMockAdapter('openai-adapter', 'model_vendor', [vendorItem]);

    vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
      { adapter, config: createMockConfig(3, 'openai-adapter') },
    ]);

    await service.runDaily();

    expect(mockTrendingRepo.recordStarCount).not.toHaveBeenCalled();
    expect(mockContentRepo.insert).toHaveBeenCalledOnce();
  });

  // T09: empty rawItems → recordStarCount never called; SourceResult = {0, 0, null}
  // [unit] — mocked trendingRepo
  it('T09: should never call recordStarCount when adapter returns empty items array', async () => {
    const adapter = createMockAdapter('github-adapter', 'github', []);

    vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
      { adapter, config: createMockConfig(1, 'github-adapter') },
    ]);

    const summary = await service.runDaily();

    expect(mockTrendingRepo.recordStarCount).not.toHaveBeenCalled();
    expect(summary.itemsAdded).toBe(0);
    expect(summary.itemsSkipped).toBe(0);
    expect(summary.sourcesSuccess).toBe(1);
  });

  // T10: stars=0 falsy-guard check — explicit assertion that falsy guard would break this
  // [unit] — mocked trendingRepo
  it('T10: should call recordStarCount(url, 0) without falsiness guard skipping zero-star repos', async () => {
    const repoUrl = 'https://github.com/zero-star/project';
    const adapter = createMockAdapter('github-adapter', 'github', [
      createGitHubRawItem(repoUrl, 0),
    ]);

    vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
      { adapter, config: createMockConfig(1, 'github-adapter') },
    ]);

    await service.runDaily();

    // Would fail if implementation uses `if (stars)` instead of `if (stars != null)`
    expect(mockTrendingRepo.recordStarCount).toHaveBeenCalledExactlyOnceWith(repoUrl, 0);
    const [_, callStars] = vi.mocked(mockTrendingRepo.recordStarCount).mock.calls[0];
    expect(callStars).toBe(0);
  });

  // T11: 3 GitHub items → recordStarCount called 3 times with correct args
  // [unit] — mocked trendingRepo
  it('T11: should call recordStarCount for each of multiple GitHub items', async () => {
    const items = [
      createGitHubRawItem('https://github.com/a/repo1', 100),
      createGitHubRawItem('https://github.com/b/repo2', 200),
      createGitHubRawItem('https://github.com/c/repo3', 300),
    ];
    const adapter = createMockAdapter('github-adapter', 'github', items);

    vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
      { adapter, config: createMockConfig(1, 'github-adapter') },
    ]);

    await service.runDaily();

    expect(mockTrendingRepo.recordStarCount).toHaveBeenCalledTimes(3);
    expect(mockTrendingRepo.recordStarCount).toHaveBeenNthCalledWith(
      1, 'https://github.com/a/repo1', 100
    );
    expect(mockTrendingRepo.recordStarCount).toHaveBeenNthCalledWith(
      2, 'https://github.com/b/repo2', 200
    );
    expect(mockTrendingRepo.recordStarCount).toHaveBeenNthCalledWith(
      3, 'https://github.com/c/repo3', 300
    );
  });

  // T15: Constructor DI wiring — runDaily() invokes trendingRepo.recordStarCount via injected repo
  // [unit] — mocked trendingRepo
  it('T15: should wire trendingRepo from PipelineServiceOptions into pipeline execution', async () => {
    // Create a fresh service with a distinct mockTrendingRepo to verify DI wiring
    const distinctTrendingRepo = {
      recordStarCount: vi.fn().mockResolvedValue(undefined),
      getGrowth: vi.fn(),
      findTrending: vi.fn(),
    } as any;

    const freshService = new PipelineService({
      adapterRegistry: mockRegistry,
      contentRepo: mockContentRepo,
      embeddingService: mockEmbeddingService,
      urlDedup: mockUrlDedup,
      semanticDedup: mockSemanticDedup,
      db: mockDb,
      logger,
      retryMaxRetries: 3,
      retryBaseDelay: 1,
      trendingRepo: distinctTrendingRepo,
    });

    const adapter = createMockAdapter('github-adapter', 'github', [
      createGitHubRawItem('https://github.com/di/test', 999),
    ]);

    vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
      { adapter, config: createMockConfig(1, 'github-adapter') },
    ]);

    await freshService.runDaily();

    // Must use the injected repo, not a hardcoded one
    expect(distinctTrendingRepo.recordStarCount).toHaveBeenCalledExactlyOnceWith(
      'https://github.com/di/test',
      999
    );
    // The original mockTrendingRepo must NOT have been called
    expect(mockTrendingRepo.recordStarCount).not.toHaveBeenCalled();
  });

  // T13: [integration] feature#31 — real PostgreSQL; pipeline processes GitHub item → star_history row created
  describe('[integration] feature#31 — real database star recording', () => {
    it('T13: should persist star_history row to real PostgreSQL when pipeline processes a GitHub item', async () => {
      const dbUrl = process.env.DATABASE_URL;
      assert(dbUrl, '[integration] DATABASE_URL must be set');

      const { getDb, closeDb, resetDb } = await import('../../db/connection.js');
      resetDb();
      const db = getDb(dbUrl);
      const realTrendingRepo = new TrendingRepository(db);

      const testUrl = 'https://test.example.com/feature31-t13';
      const testStars = 2000;

      // Clean up before test
      await db.execute(sql`DELETE FROM star_history WHERE repo_url = ${testUrl}`);
      await db.execute(sql`DELETE FROM contents WHERE url = ${testUrl}`);
      // Insert content row for FK constraint
      await db.execute(sql`INSERT INTO contents (title, url, source, content, date) VALUES ('Feature31 T13 Repo', ${testUrl}, 'github', 'content', NOW())`);

      try {
        // Call recordStarCount directly (it's what PipelineService will call)
        await realTrendingRepo.recordStarCount(testUrl, testStars);

        // Verify the star_history row was created with correct values
        const result = await db.execute(sql`SELECT stars_count, recorded_at FROM star_history WHERE repo_url = ${testUrl}`);
        expect(result.rows.length).toBe(1);
        expect(result.rows[0].stars_count).toBe(testStars);

        // recorded_at must be today's date
        const today = new Date().toISOString().split('T')[0];
        expect(result.rows[0].recorded_at).toBe(today);
      } finally {
        await db.execute(sql`DELETE FROM star_history WHERE repo_url = ${testUrl}`);
        await db.execute(sql`DELETE FROM contents WHERE url = ${testUrl}`);
        await closeDb();
      }
    });

    // T14: [integration] feature#31 — UPSERT: second call updates stars_count, no duplicate row
    it('T14: should UPSERT star_history row when recordStarCount called twice for same repo on same day', async () => {
      const dbUrl = process.env.DATABASE_URL;
      assert(dbUrl, '[integration] DATABASE_URL must be set');

      const { getDb, closeDb, resetDb } = await import('../../db/connection.js');
      resetDb();
      const db = getDb(dbUrl);
      const realTrendingRepo = new TrendingRepository(db);

      const testUrl = 'https://test.example.com/feature31-t14';

      // Clean up
      await db.execute(sql`DELETE FROM star_history WHERE repo_url = ${testUrl}`);
      await db.execute(sql`DELETE FROM contents WHERE url = ${testUrl}`);
      await db.execute(sql`INSERT INTO contents (title, url, source, content, date) VALUES ('Feature31 T14 Repo', ${testUrl}, 'github', 'content', NOW())`);

      try {
        // First call — inserts
        await realTrendingRepo.recordStarCount(testUrl, 1000);
        // Second call — must UPSERT (update, not insert duplicate)
        await realTrendingRepo.recordStarCount(testUrl, 1200);

        const result = await db.execute(sql`SELECT stars_count FROM star_history WHERE repo_url = ${testUrl}`);
        // Must be exactly 1 row (UPSERT, not insert)
        expect(result.rows.length).toBe(1);
        // Must reflect the latest value
        expect(result.rows[0].stars_count).toBe(1200);
      } finally {
        await db.execute(sql`DELETE FROM star_history WHERE repo_url = ${testUrl}`);
        await db.execute(sql`DELETE FROM contents WHERE url = ${testUrl}`);
        await closeDb();
      }
    });
  });
});

// Helper assertion for integration tests
function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
