/**
 * Cross-Feature Integration Tests — System Testing (ST)
 *
 * Tests cross-feature data flows, API contracts, and dependency chains
 * that per-feature tests cannot cover in isolation.
 *
 * Boundaries covered:
 * - Seed → SourceConfigs → Registry → Pipeline (FR-012 → F8 → F12)
 * - Pipeline → Adapters → Normalizer → Dedup → Embedding → Storage (FR-005 → FR-008/006/007/009)
 * - Query → ContentRepo + EmbeddingService (FR-001/010)
 * - Query → TrendingRepo + Star History (FR-002/002a)
 * - MCP Server → QueryService → Repositories (IFR-001)
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { DrizzleInstance } from '../../src/db/connection.js';
import { ContentRepository } from '../../src/repositories/content-repository.js';
import { TrendingRepository } from '../../src/repositories/trending-repository.js';
import { SourceConfigRepository } from '../../src/repositories/source-config-repository.js';
import { PipelineRunRepository } from '../../src/repositories/pipeline-run-repository.js';
import { SourceAdapterRegistry } from '../../src/adapters/source-adapter-registry.js';
import { PipelineService } from '../../src/services/pipeline-service.js';
import { QueryService } from '../../src/services/query-service.js';
import { UrlDeduplicationService } from '../../src/services/url-dedup-service.js';
import { SemanticDeduplicationService } from '../../src/services/semantic-dedup-service.js';
import { SeedRunner } from '../../src/db/seed.js';
import { normalizeItem } from '../../src/services/normalizer.js';
import { createLogger } from '../../src/logger/index.js';
import { contents, starHistory, sourceConfigs, pipelineRuns } from '../../src/db/schema.js';
import { eq, sql } from 'drizzle-orm';

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  throw new Error('DATABASE_URL is required for integration tests');
}

const logger = createLogger({ level: 'silent' });
const TEST_PREFIX = `st-int-${Date.now()}`;

// Helper: generate deterministic 1024-dim sparse near-orthogonal embedding
function makeEmbedding(seed: number): number[] {
  // Sparse near-orthogonal embedding: only ~4 dimensions are non-zero.
  // This maximises distance from real text embeddings (which use all dimensions)
  // and avoids false-positive semantic dedup hits against production data.
  const emb = new Float64Array(1024); // all zeros
  const offset = (seed >>> 0) % 256;
  for (let k = 0; k < 4; k++) {
    emb[(offset + k * 256) % 1024] = 0.5; // exactly 4 non-zero dims
  }
  // normalise to unit length
  let norm = 0;
  for (let i = 0; i < 1024; i++) norm += emb[i] * emb[i];
  norm = Math.sqrt(norm);
  return Array.from(emb).map(v => v / norm);
}

// Helper: fake adapter
function makeFakeAdapter(name: string, type: 'github' | 'news' | 'model_vendor' | string, items: any[]) {
  return {
    name,
    type: type as any,
    fetch: vi.fn().mockResolvedValue(items),
  };
}

describe('Cross-Feature Integration Tests — ST', () => {
  let db: DrizzleInstance;
  let getDb: typeof import('../../src/db/connection.js').getDb;
  let closeDb: typeof import('../../src/db/connection.js').closeDb;
  let resetDb: typeof import('../../src/db/connection.js').resetDb;
  let contentRepo: ContentRepository;
  let trendingRepo: TrendingRepository;
  let sourceConfigRepo: SourceConfigRepository;
  let pipelineRunRepo: PipelineRunRepository;

  beforeAll(async () => {
    const conn = await import('../../src/db/connection.js');
    getDb = conn.getDb;
    closeDb = conn.closeDb;
    resetDb = conn.resetDb;
    resetDb();
    db = getDb(dbUrl);
    contentRepo = new ContentRepository(db);
    trendingRepo = new TrendingRepository(db);
    sourceConfigRepo = new SourceConfigRepository(db);
    pipelineRunRepo = new PipelineRunRepository(db);
  });

  afterAll(async () => {
    // Cleanup test data
    try {
      await db.delete(contents).where(sql`url LIKE ${TEST_PREFIX + '%'}`);
      await db.delete(starHistory).where(sql`repo_url LIKE ${TEST_PREFIX + '%'}`);
      await db.delete(sourceConfigs).where(sql`name LIKE ${'st-test-%'}`);
      await db.delete(pipelineRuns).where(sql`1=0`); // pipeline runs auto-clean
    } catch {
      // ignore cleanup errors
    }
    await closeDb();
  });

  // ── Boundary 1: Seed → SourceConfigs → Registry (FR-012 → F8) ──

  describe('Integration: Seed → SourceConfigs → Registry [Real]', () => {
    it('should seed source_configs and registry should read them', async () => {
      const runner = new SeedRunner(db, logger);
      await runner.run();

      const enabledAdapters = await sourceConfigRepo.findEnabled();
      expect(enabledAdapters.length).toBeGreaterThanOrEqual(1);

      // Registry should pick up seeded configs when adapter is registered
      const registry = new SourceAdapterRegistry(sourceConfigRepo, logger);
      // Register a test adapter that maps to a seeded config
      registry.register({
        name: 'github',
        type: 'github' as const,
        fetch: vi.fn().mockResolvedValue([]),
      });
      const adapters = await registry.getEnabledAdapters();
      // github has no env requirements, should be enabled
      expect(adapters.length).toBeGreaterThanOrEqual(1);
      expect(adapters.some((a: any) => a.adapter.name === 'github')).toBe(true);
    });

    it('should be idempotent — running seed twice produces same results', async () => {
      const runner = new SeedRunner(db, logger);
      await runner.run();
      const count1 = (await sourceConfigRepo.findAll()).length;

      await runner.run();
      const count2 = (await sourceConfigRepo.findAll()).length;

      expect(count1).toBe(count2);
    });
  });

  // ── Boundary 2: Pipeline → Adapters → Normalizer → Dedup → Storage (FR-005 full flow) ──

  describe('Integration: Pipeline full data flow [Real DB, Mock adapters]', () => {
    it('should crawl, normalize, dedup, embed, and store items end-to-end', async () => {
      const uniqueSeed = Date.now();
      const testUrl = `https://example.com/${TEST_PREFIX}-pipeline-item-1`;
      // Use unique embedding to avoid semantic dedup with existing data
      const embedding = makeEmbedding(uniqueSeed);

      const fakeAdapter = makeFakeAdapter('st-test-adapter', 'news', [
        {
          title: 'ST Test Article',
          url: testUrl,
          content: 'Test content for pipeline integration',
          metadata: { author: 'Test Author', date: '2026-04-12' },
        },
      ]);

      const fakeEmbedding = {
        generateEmbedding: vi.fn().mockResolvedValue(embedding),
        generateBatchEmbeddings: vi.fn(),
        isAvailable: vi.fn().mockResolvedValue(true),
      } as any;

      const fakeRegistry = {
        register: vi.fn(),
        getEnabledAdapters: vi.fn().mockResolvedValue([
          { adapter: fakeAdapter, config: { url: 'https://example.com', type: 'news' } },
        ]),
        getValidSources: vi.fn().mockReturnValue(['st-test-adapter']),
        getValidTypes: vi.fn().mockReturnValue(['news']),
      } as any;

      const urlDedup = new UrlDeduplicationService(contentRepo, logger);
      const semanticDedup = new SemanticDeduplicationService(contentRepo, 0.85, logger);

      const pipelineService = new PipelineService({
        adapterRegistry: fakeRegistry,
        contentRepo,
        embeddingService: fakeEmbedding,
        urlDedup,
        semanticDedup,
        db,
        logger,
        retryMaxRetries: 1,
        retryBaseDelay: 100,
        trendingRepo,
      });

      const summary = await pipelineService.runDaily();

      expect(summary.sourcesSuccess).toBe(1);
      expect(summary.sourcesFailed).toBe(0);
      expect(summary.itemsAdded).toBeGreaterThanOrEqual(1);

      // Verify data stored in DB
      const stored = await contentRepo.findByUrl(testUrl);
      expect(stored).not.toBeNull();
      expect(stored!.title).toBe('ST Test Article');
      expect(stored!.source).toBe('news'); // normalizer uses adapter.type

      // Cleanup
      await db.delete(contents).where(eq(contents.url, testUrl));
    });

    it('should skip duplicate URLs (FR-006 integration)', async () => {
      const testUrl = `https://example.com/${TEST_PREFIX}-dup-url`;
      const embedding = makeEmbedding(2);

      // Insert first item directly
      await contentRepo.insert({
        title: 'Original',
        url: testUrl,
        source: 'st-test',
        content: 'Original content',
        date: new Date(),
        category: null,
        tags: [],
        author: null,
        language: 'en',
        summary: 'Original',
        sourceSpecific: {},
        embedding: embedding,
        embeddingStatus: 'completed',
      });

      // Pipeline tries to insert same URL
      const fakeAdapter = makeFakeAdapter('st-dup-test', 'news', [
        { title: 'Duplicate', url: testUrl, content: 'Dup content', metadata: {} },
      ]);

      const fakeEmbedding = {
        generateEmbedding: vi.fn().mockResolvedValue(embedding),
        generateBatchEmbeddings: vi.fn(),
        isAvailable: vi.fn().mockResolvedValue(true),
      } as any;

      const fakeRegistry = {
        register: vi.fn(),
        getEnabledAdapters: vi.fn().mockResolvedValue([
          { adapter: fakeAdapter, config: { url: 'https://example.com' } },
        ]),
        getValidSources: vi.fn().mockReturnValue(['st-dup-test']),
        getValidTypes: vi.fn().mockReturnValue(['news']),
      } as any;

      const urlDedup = new UrlDeduplicationService(contentRepo, logger);
      const semanticDedup = new SemanticDeduplicationService(contentRepo, 0.85, logger);

      const pipelineService = new PipelineService({
        adapterRegistry: fakeRegistry,
        contentRepo,
        embeddingService: fakeEmbedding,
        urlDedup,
        semanticDedup,
        db,
        logger,
        retryMaxRetries: 1,
        retryBaseDelay: 100,
        trendingRepo,
      });

      const summary = await pipelineService.runDaily();
      expect(summary.itemsSkipped).toBeGreaterThanOrEqual(1);

      // Verify only one record exists
      const stored = await contentRepo.findByUrl(testUrl);
      expect(stored!.title).toBe('Original'); // original kept

      // Cleanup
      await db.delete(contents).where(eq(contents.url, testUrl));
    });
  });

  // ── Boundary 3: Query → ContentRepo + EmbeddingService (FR-001/010) ──

  describe('Integration: Semantic search with real pgvector [Real DB]', () => {
    it('should return results sorted by cosine similarity', async () => {
      const testUrl = `${TEST_PREFIX}-search-1`;
      const embedding = makeEmbedding(42);

      await contentRepo.insert({
        title: 'AI Test Article',
        url: testUrl,
        source: 'st-test',
        content: 'Article about artificial intelligence',
        date: new Date(),
        category: 'AI',
        tags: ['ai', 'test'],
        author: null,
        language: 'en',
        summary: 'AI summary',
        sourceSpecific: {},
        embedding: embedding,
        embeddingStatus: 'completed',
      });

      const fakeEmbedding = {
        generateEmbedding: vi.fn().mockResolvedValue(embedding), // same embedding = high similarity
      } as any;

      const queryService = new QueryService(contentRepo, fakeEmbedding, trendingRepo);
      const result = await queryService.searchContext('artificial intelligence', 10, 0);

      expect(result.results.length).toBeGreaterThanOrEqual(1);
      expect(result.total).toBeGreaterThanOrEqual(1);
      expect(result.results[0].url).toBe(testUrl);
      expect(result.results[0].similarity).toBeGreaterThan(0.5);

      // Cleanup
      await db.delete(contents).where(eq(contents.url, testUrl));
    });
  });

  // ── Boundary 4: Query → TrendingRepo (FR-002/002a) ──

  describe('Integration: Trending query with star history [Real DB]', () => {
    it('should return trending repos ordered by weekly growth', async () => {
      const testUrl = `https://github.com/${TEST_PREFIX}-trending-repo`;
      const today = new Date();

      // Insert content for the repo
      await contentRepo.insert({
        title: 'owner/trending-test-repo',
        url: testUrl,
        source: 'github',
        content: 'Test repo description',
        date: today,
        category: 'AI',
        tags: ['machine-learning'],
        author: null,
        language: 'en',
        summary: 'ML repo',
        sourceSpecific: { stars: 1500, forks: 100, topics: ['machine-learning'] },
        embedding: makeEmbedding(99),
        embeddingStatus: 'completed',
      });

      // Insert star history (7 days) via raw SQL to control dates
      for (let i = 6; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        const dateStr = d.toISOString().split('T')[0];
        const stars = 1400 + (6 - i) * 15;
        await db.execute(sql`
          INSERT INTO star_history (repo_url, stars_count, recorded_at)
          VALUES (${testUrl}, ${stars}, ${dateStr}::date)
          ON CONFLICT (repo_url, recorded_at) DO UPDATE SET stars_count = ${stars}
        `);
      }

      const queryService = new QueryService(
        contentRepo,
        { generateEmbedding: vi.fn() } as any,
        trendingRepo
      );
      const result = await queryService.getTrending(100, 0);

      expect(result.results.length).toBeGreaterThanOrEqual(1);
      const repo = result.results.find((r: any) => r.url === testUrl);
      expect(repo).toBeDefined();
      expect(repo!.weeklyGrowth).toBeGreaterThan(0);

      // Cleanup
      await db.delete(starHistory).where(eq(starHistory.repoUrl, testUrl));
      await db.delete(contents).where(eq(contents.url, testUrl));
    });
  });

  // ── Boundary 5: Normalizer → all source types (FR-008) ──

  describe('Integration: Normalizer handles all source types [Real]', () => {
    it('should normalize GitHub items with source-specific fields', () => {
      const normalized = normalizeItem(
        {
          title: 'owner/repo',
          url: 'https://github.com/owner/repo',
          content: 'A great repo',
          metadata: { stars: 500, forks: 50, open_issues: 10, topics: ['ai'] },
        },
        'github',
        logger
      );

      expect(normalized.source).toBe('github');
      expect(normalized.sourceSpecific).toEqual(
        expect.objectContaining({ stars: 500, forks: 50, topics: ['ai'] })
      );
      expect(normalized.tags).toEqual(['ai']);
    });

    it('should normalize news items with correct fields', () => {
      const normalized = normalizeItem(
        {
          title: 'Breaking AI News',
          url: 'https://example.com/news',
          content: 'News content',
          metadata: { author: 'Reporter', publisher: 'TechDaily' },
        },
        'news',
        logger
      );

      expect(normalized.source).toBe('news');
      expect(normalized.author).toBe('Reporter');
    });

    it('should normalize model vendor blog items', () => {
      const normalized = normalizeItem(
        {
          title: 'GPT-6 Released',
          url: 'https://openai.com/blog/gpt6',
          content: 'Model announcement',
          metadata: { model_name: 'GPT-6', release_type: 'major' },
        },
        'model_vendor',
        logger
      );

      expect(normalized.source).toBe('model_vendor');
      expect(normalized.sourceSpecific).toEqual(
        expect.objectContaining({ model_name: 'GPT-6', release_type: 'major' })
      );
    });
  });

  // ── Boundary 6: News query with type/source filtering (FR-003/004) ──

  describe('Integration: News query with type and source filtering [Real DB]', () => {
    const testUrlNews = `${TEST_PREFIX}-news-1`;
    const testUrlModel = `${TEST_PREFIX}-model-1`;

    beforeAll(async () => {
      // Insert a regular news item
      await contentRepo.insert({
        title: 'Tech News',
        url: testUrlNews,
        source: 'hackernews',
        content: 'News article',
        date: new Date('2026-04-12'),
        category: 'tech',
        tags: ['ai'],
        author: null,
        language: 'en',
        summary: 'Tech news summary',
        sourceSpecific: {},
        embedding: makeEmbedding(10),
        embeddingStatus: 'completed',
      });

      // Insert a model vendor blog item
      await contentRepo.insert({
        title: 'Claude 5 Released',
        url: testUrlModel,
        source: 'anthropic',
        content: 'Model announcement',
        date: new Date('2026-04-11'),
        category: 'model',
        tags: ['claude', 'llm'],
        author: null,
        language: 'en',
        summary: 'New Claude model',
        sourceSpecific: { model_name: 'Claude 5', release_type: 'major' },
        embedding: makeEmbedding(11),
        embeddingStatus: 'completed',
      });
    });

    it('should return all news without type filter', async () => {
      const result = await contentRepo.findNews('all', undefined, 10, 0);
      expect(result.length).toBeGreaterThanOrEqual(2);
    });

    it('should filter by type=model_updates for vendor blogs only', async () => {
      const result = await contentRepo.findNews('model_updates', undefined, 10, 0);
      expect(result.every((item: any) =>
        ['openai', 'anthropic', 'google', 'meta'].includes(item.source)
      )).toBe(true);

      // Our anthropic item should be there
      const anthropicItem = result.find((item: any) => item.url === testUrlModel);
      expect(anthropicItem).toBeDefined();
    });

    it('should filter by source within model_updates', async () => {
      const result = await contentRepo.findNews('model_updates', 'anthropic', 10, 0);
      expect(result.every((item: any) => item.source === 'anthropic')).toBe(true);
    });

    afterAll(async () => {
      await db.delete(contents).where(eq(contents.url, testUrlNews));
      await db.delete(contents).where(eq(contents.url, testUrlModel));
    });
  });
});
