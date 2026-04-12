/**
 * Full-Pipeline Smoke Test — System Testing (ST)
 *
 * Verifies a complete data flow path through the entire system:
 * Input → Processing → Storage → Retrieval → Output
 *
 * This is a critical-path smoke test exercising real services (no mocks for data path).
 * Only the external HTTP adapters and embedding API are mocked (external boundaries).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import type { DrizzleInstance } from '../../src/db/connection.js';
import { ContentRepository } from '../../src/repositories/content-repository.js';
import { TrendingRepository } from '../../src/repositories/trending-repository.js';
import { SourceConfigRepository } from '../../src/repositories/source-config-repository.js';
import { SourceAdapterRegistry } from '../../src/adapters/source-adapter-registry.js';
import { PipelineService } from '../../src/services/pipeline-service.js';
import { QueryService } from '../../src/services/query-service.js';
import { UrlDeduplicationService } from '../../src/services/url-dedup-service.js';
import { SemanticDeduplicationService } from '../../src/services/semantic-dedup-service.js';
import { normalizeItem } from '../../src/services/normalizer.js';
import { createLogger } from '../../src/logger/index.js';
import { contents, starHistory, sourceConfigs } from '../../src/db/schema.js';
import { eq, sql } from 'drizzle-orm';

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  throw new Error('DATABASE_URL is required for smoke tests');
}

const logger = createLogger({ level: 'silent' });
const SMOKE_PREFIX = `smoke-${Date.now()}`;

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

describe('Full-Pipeline Smoke Test — ST', () => {
  let db: DrizzleInstance;
  let getDb: typeof import('../../src/db/connection.js').getDb;
  let closeDb: typeof import('../../src/db/connection.js').closeDb;
  let resetDb: typeof import('../../src/db/connection.js').resetDb;
  let contentRepo: ContentRepository;
  let trendingRepo: TrendingRepository;
  let sourceConfigRepo: SourceConfigRepository;

  const testUrls: string[] = [];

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
  });

  afterAll(async () => {
    for (const url of testUrls) {
      try {
        await db.delete(contents).where(eq(contents.url, url));
      } catch { /* ignore */ }
    }
    try {
      await db.delete(starHistory).where(sql`repo_url LIKE '${SMOKE_PREFIX}%'`);
    } catch { /* ignore */ }
    try {
      await db.delete(sourceConfigs).where(sql`name LIKE 'smoke-test-%'`);
    } catch { /* ignore */ }
    await closeDb();
  });

  // Smoke Test S1: Full pipeline — crawl → normalize → dedup → embed → store → query
  it('S1: should complete full data pipeline from crawl to query', async () => {
    const uniqueSeed = Date.now();
    const embedding = makeEmbedding(uniqueSeed);
    const testUrl = `https://smoke.example.com/${SMOKE_PREFIX}-full-pipeline`;
    testUrls.push(testUrl);

    // Step 1: Simulate adapter fetching data (mock external HTTP)
    const fakeAdapter = {
      name: 'smoke-test-source',
      type: 'news' as const,
      fetch: vi.fn().mockResolvedValue([
        {
          title: 'Smoke Test: AI Breakthrough',
          url: testUrl,
          content: 'Scientists achieve major breakthrough in artificial intelligence research.',
          metadata: { author: 'Test Reporter', date: '2026-04-12' },
        },
      ]),
    };

    // Step 2: Run through pipeline (real DB, real normalizer, real dedup services)
    const fakeEmbedding = {
      generateEmbedding: vi.fn().mockResolvedValue(embedding),
      generateBatchEmbeddings: vi.fn(),
      isAvailable: vi.fn().mockResolvedValue(true),
    } as any;

    const fakeRegistry = {
      register: vi.fn(),
      getEnabledAdapters: vi.fn().mockResolvedValue([
        { adapter: fakeAdapter, config: { url: 'https://smoke.example.com', type: 'news' } },
      ]),
      getValidSources: vi.fn().mockReturnValue(['smoke-test-source']),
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

    // Verify pipeline processed correctly
    expect(summary.sourcesSuccess).toBe(1);
    expect(summary.sourcesFailed).toBe(0);
    expect(summary.itemsAdded).toBeGreaterThanOrEqual(1);

    // Step 3: Verify data persisted via ContentRepository (real DB, direct verification)
    const stored = await contentRepo.findByUrl(testUrl);
    expect(stored).not.toBeNull();
    expect(stored!.title).toBe('Smoke Test: AI Breakthrough');
    expect(stored!.source).toBe('news'); // normalizer uses adapter.type
  });

  // Smoke Test S2: Semantic search retrieves stored content
  it('S2: should retrieve content via semantic search after pipeline store', async () => {
    const uniqueSeed = Date.now() + 100;
    const embedding = makeEmbedding(uniqueSeed);
    const testUrl = `https://smoke.example.com/${SMOKE_PREFIX}-semantic-search`;
    testUrls.push(testUrl);

    // Store directly
    await contentRepo.insert({
      title: 'Smoke Test: Quantum Computing Advances',
      url: testUrl,
      source: 'smoke-test',
      content: 'Quantum computing reaches new milestone with error correction.',
      date: new Date(),
      category: 'quantum',
      tags: ['quantum', 'computing'],
      author: null,
      language: 'en',
      summary: 'Quantum computing breakthrough',
      sourceSpecific: {},
      embedding,
      embeddingStatus: 'completed',
    });

    // Query via semantic search
    const queryService = new QueryService(
      contentRepo,
      { generateEmbedding: vi.fn().mockResolvedValue(embedding) } as any,
      trendingRepo
    );
    const result = await queryService.searchContext('quantum computing', 10, 0);

    expect(result.results.length).toBeGreaterThanOrEqual(1);
    const found = result.results.find((r: any) => r.url === testUrl);
    expect(found).toBeDefined();
    expect(found!.similarity).toBeGreaterThan(0.5);
  });

  // Smoke Test S3: Trending pipeline — record stars → query trending
  it('S3: should record star history and return trending repos', async () => {
    const s3Prefix = `smoke-s3-${Date.now()}`;
    const testUrl = `https://github.com/${s3Prefix}-trending-smoke`;
    testUrls.push(testUrl);
    const today = new Date();

    // Insert content for the repo FIRST (FK constraint: star_history.repo_url → contents.url)
    await contentRepo.insert({
      title: 'owner/smoke-trending-repo',
      url: testUrl,
      source: 'github',
      content: 'Trending test repo',
      date: today,
      category: 'AI',
      tags: ['ai', 'ml'],
      author: null,
      language: 'en',
      summary: 'AI trending repo',
      sourceSpecific: { stars: 2000, forks: 200, topics: ['ai', 'ml'] },
      embedding: makeEmbedding(200),
      embeddingStatus: 'completed',
    });

    // Record 7 days of star history
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      const stars = 1900 + (6 - i) * 15;
      await db.execute(sql`
        INSERT INTO star_history (repo_url, stars_count, recorded_at)
        VALUES (${testUrl}, ${stars}, ${dateStr}::date)
        ON CONFLICT (repo_url, recorded_at) DO UPDATE SET stars_count = ${stars}
      `);
    }

    // Query trending directly from TrendingRepository
    const trendingItems = await trendingRepo.findTrending(100, 0);
    const trendingItem = trendingItems.find((item: any) => item.repoUrl === testUrl);
    expect(trendingItem).toBeDefined();
    expect(trendingItem!.weeklyGrowth).toBe(90); // 2000 - 1910

    // Also verify via QueryService (full stack)
    const queryService = new QueryService(
      contentRepo,
      { generateEmbedding: vi.fn() } as any,
      trendingRepo
    );
    const result = await queryService.getTrending(100, 0);

    const repo = result.results.find((r: any) => r.url === testUrl);
    expect(repo).toBeDefined();
    expect(repo!.weeklyGrowth).toBe(90);
    expect(repo!.topics).toEqual(['ai', 'ml']);

    // Cleanup
    await db.delete(starHistory).where(eq(starHistory.repoUrl, testUrl));
  });
});
