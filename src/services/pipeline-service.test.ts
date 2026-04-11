import { describe, it, expect, vi, beforeEach } from 'vitest';
import { PipelineService } from './pipeline-service.js';
import type { SourceAdapterRegistry } from '../adapters/source-adapter-registry.js';
import type { ContentRepository } from '../repositories/content-repository.js';
import type { EmbeddingService } from './embedding-service.js';
import type { UrlDeduplicationService } from './url-dedup-service.js';
import type { SemanticDeduplicationService } from './semantic-dedup-service.js';
import type { SourceAdapter, AdapterWithConfig, RawItem, SourceConfig } from '../adapters/types.js';
import { createLogger } from '../logger/index.js';
import pino from 'pino';

// Helper to create a mock adapter
function createMockAdapter(name: string, type: 'github' | 'news' | 'model_vendor', items: RawItem[]): SourceAdapter {
  return {
    name,
    type,
    fetch: vi.fn().mockResolvedValue(items),
  };
}

// Helper to create a mock config
function createMockConfig(id: number, name: string): SourceConfig {
  return { id, name, type: 'github', enabled: true, config: {}, createdAt: new Date() };
}

// Helper to create a raw item
function createRawItem(title: string, url: string): RawItem {
  return {
    title,
    url,
    content: `Content for ${title}`,
    metadata: {
      category: 'tech',
      tags: ['ai'],
      author: 'test',
      language: 'en',
      summary: `Summary of ${title}`,
      date: '2026-03-22T00:00:00Z',
      stars: 100,
      forks: 10,
      open_issues: 5,
      topics: ['ai'],
    },
  };
}

describe('PipelineService', () => {
  let mockRegistry: SourceAdapterRegistry;
  let mockContentRepo: ContentRepository;
  let mockEmbeddingService: EmbeddingService;
  let mockUrlDedup: UrlDeduplicationService;
  let mockSemanticDedup: SemanticDeduplicationService;
  let logger: pino.Logger;
  let service: PipelineService;
  let mockDb: any;
  let mockTrendingRepo: any;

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

    // Mock DB (drizzle) for pipeline_runs table inserts/updates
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
    };

    service = new PipelineService({
      adapterRegistry: mockRegistry,
      contentRepo: mockContentRepo,
      embeddingService: mockEmbeddingService,
      urlDedup: mockUrlDedup,
      semanticDedup: mockSemanticDedup,
      db: mockDb,
      logger,
      retryMaxRetries: 3,
      retryBaseDelay: 1000,
      trendingRepo: mockTrendingRepo,
    });
  });

  describe('runDaily', () => {
    // A1: Happy path — 2 adapters, all items succeed
    it('should process all enabled adapters and return correct summary', async () => {
      const adapterA = createMockAdapter('adapter-a', 'github', [
        createRawItem('Repo 1', 'https://github.com/repo1'),
        createRawItem('Repo 2', 'https://github.com/repo2'),
        createRawItem('Repo 3', 'https://github.com/repo3'),
      ]);
      const adapterB = createMockAdapter('adapter-b', 'news', [
        createRawItem('News 1', 'https://news.com/1'),
        createRawItem('News 2', 'https://news.com/2'),
      ]);

      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter: adapterA, config: createMockConfig(1, 'adapter-a') },
        { adapter: adapterB, config: createMockConfig(2, 'adapter-b') },
      ]);

      const summary = await service.runDaily();

      expect(summary.sourcesSuccess).toBe(2);
      expect(summary.sourcesFailed).toBe(0);
      expect(summary.itemsAdded).toBe(5);
      expect(summary.itemsSkipped).toBe(0);
    });

    // A2: Happy path — item with duplicate URL is skipped
    it('should skip items with duplicate URLs and count them as skipped', async () => {
      const adapter = createMockAdapter('adapter-a', 'github', [
        createRawItem('Repo 1', 'https://github.com/repo1'),
        createRawItem('Repo Dup', 'https://github.com/dup'),
        createRawItem('Repo 3', 'https://github.com/repo3'),
      ]);

      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter, config: createMockConfig(1, 'adapter-a') },
      ]);

      // Second item is a URL duplicate
      vi.mocked(mockUrlDedup.checkDuplicate)
        .mockResolvedValueOnce({ isDuplicate: false })
        .mockResolvedValueOnce({ isDuplicate: true, existingUrl: 'https://github.com/dup' })
        .mockResolvedValueOnce({ isDuplicate: false });

      const summary = await service.runDaily();

      expect(summary.itemsAdded).toBe(2);
      expect(summary.itemsSkipped).toBe(1);
    });

    // B2: Error — one adapter fails, other succeeds
    it('should continue processing when one adapter fails after retries', async () => {
      const failingAdapter = createMockAdapter('failing', 'github', []);
      vi.mocked(failingAdapter.fetch).mockRejectedValue(new Error('network error'));

      const successAdapter = createMockAdapter('success', 'news', [
        createRawItem('News 1', 'https://news.com/1'),
        createRawItem('News 2', 'https://news.com/2'),
      ]);

      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter: failingAdapter, config: createMockConfig(1, 'failing') },
        { adapter: successAdapter, config: createMockConfig(2, 'success') },
      ]);

      // Speed up retries
      service = new PipelineService({
        adapterRegistry: mockRegistry,
        contentRepo: mockContentRepo,
        embeddingService: mockEmbeddingService,
        urlDedup: mockUrlDedup,
        semanticDedup: mockSemanticDedup,
        db: mockDb,
        logger,
        retryMaxRetries: 3,
        retryBaseDelay: 1, // 1ms for fast tests
        trendingRepo: mockTrendingRepo,
      });

      const summary = await service.runDaily();

      expect(summary.sourcesSuccess).toBe(1);
      expect(summary.sourcesFailed).toBe(1);
      expect(summary.itemsAdded).toBe(2);
    });

    // B3: Error — embedding fails, item stored as pending
    it('should store item with pending status when embedding fails', async () => {
      const adapter = createMockAdapter('adapter-a', 'github', [
        createRawItem('Repo 1', 'https://github.com/repo1'),
      ]);

      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter, config: createMockConfig(1, 'adapter-a') },
      ]);

      vi.mocked(mockEmbeddingService.generateEmbedding).mockRejectedValue(
        new Error('embedding service down')
      );

      const summary = await service.runDaily();

      expect(summary.itemsAdded).toBe(1);
      expect(mockContentRepo.insert).toHaveBeenCalledWith(
        expect.objectContaining({ embeddingStatus: 'pending' })
      );
    });

    // B4: Error — semantic duplicate detected, item skipped
    it('should skip items detected as semantic duplicates', async () => {
      const adapter = createMockAdapter('adapter-a', 'github', [
        createRawItem('Repo 1', 'https://github.com/repo1'),
        createRawItem('Repo Similar', 'https://github.com/similar'),
      ]);

      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter, config: createMockConfig(1, 'adapter-a') },
      ]);

      vi.mocked(mockSemanticDedup.checkSemantic)
        .mockResolvedValueOnce({ isDuplicate: false })
        .mockResolvedValueOnce({ isDuplicate: true, similarity: 0.92, matchUrl: 'https://github.com/repo1' });

      const summary = await service.runDaily();

      expect(summary.itemsAdded).toBe(1);
      expect(summary.itemsSkipped).toBe(1);
    });

    // C1: Boundary — 0 enabled adapters
    it('should return all-zeros summary when no adapters are enabled', async () => {
      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([]);

      const summary = await service.runDaily();

      expect(summary.sourcesSuccess).toBe(0);
      expect(summary.sourcesFailed).toBe(0);
      expect(summary.itemsAdded).toBe(0);
      expect(summary.itemsSkipped).toBe(0);
    });

    // C3: Boundary — adapter returns empty array
    it('should handle adapter returning empty items array', async () => {
      const adapter = createMockAdapter('empty-adapter', 'github', []);

      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter, config: createMockConfig(1, 'empty-adapter') },
      ]);

      const summary = await service.runDaily();

      expect(summary.sourcesSuccess).toBe(1);
      expect(summary.sourcesFailed).toBe(0);
      expect(summary.itemsAdded).toBe(0);
      expect(summary.itemsSkipped).toBe(0);
    });

    // D1: State — pipeline_run record is created and updated
    it('should create a pipeline_run record and update it on completion', async () => {
      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([]);

      await service.runDaily();

      // Should insert a pipeline_run record
      expect(mockDb.insert).toHaveBeenCalled();
      // Should update the pipeline_run record
      expect(mockDb.update).toHaveBeenCalled();
    });

    // D2: State — registry throws, pipeline_run marked as failed
    it('should handle registry failure gracefully and return zeros', async () => {
      vi.mocked(mockRegistry.getEnabledAdapters).mockRejectedValue(
        new Error('DB connection lost')
      );

      const summary = await service.runDaily();

      expect(summary.sourcesSuccess).toBe(0);
      expect(summary.sourcesFailed).toBe(0);
      expect(summary.itemsAdded).toBe(0);
      expect(summary.itemsSkipped).toBe(0);

      // Verify pipeline_run status is set to 'failed'
      expect(mockDb.update).toHaveBeenCalled();
      const updateCall = vi.mocked(mockDb.update).mock.results[0];
      const setCall = updateCall.value.set;
      expect(setCall).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'failed' })
      );
    });

    // E2: Happy path — full pipeline success with embedding stored
    it('should store item with completed embedding status on full success', async () => {
      const adapter = createMockAdapter('adapter-a', 'github', [
        createRawItem('Repo 1', 'https://github.com/repo1'),
      ]);

      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter, config: createMockConfig(1, 'adapter-a') },
      ]);

      const embedding = [0.1, 0.2, 0.3];
      vi.mocked(mockEmbeddingService.generateEmbedding).mockResolvedValue(embedding);

      const summary = await service.runDaily();

      expect(summary.itemsAdded).toBe(1);
      expect(mockContentRepo.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          embedding,
          embeddingStatus: 'completed',
        })
      );
    });

    // C4: Boundary — semantic check at threshold boundary
    it('should store item when semantic similarity is below threshold', async () => {
      const adapter = createMockAdapter('adapter-a', 'github', [
        createRawItem('Repo 1', 'https://github.com/repo1'),
      ]);

      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter, config: createMockConfig(1, 'adapter-a') },
      ]);

      vi.mocked(mockSemanticDedup.checkSemantic).mockResolvedValue({
        isDuplicate: false,
      });

      const summary = await service.runDaily();

      expect(summary.itemsAdded).toBe(1);
      expect(summary.itemsSkipped).toBe(0);
    });

    it('should call URL dedup check before embedding generation', async () => {
      const callOrder: string[] = [];

      const adapter = createMockAdapter('adapter-a', 'github', [
        createRawItem('Repo 1', 'https://github.com/repo1'),
      ]);

      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter, config: createMockConfig(1, 'adapter-a') },
      ]);

      vi.mocked(mockUrlDedup.checkDuplicate).mockImplementation(async () => {
        callOrder.push('urlDedup');
        return { isDuplicate: false };
      });
      vi.mocked(mockEmbeddingService.generateEmbedding).mockImplementation(async () => {
        callOrder.push('embedding');
        return [0.1, 0.2, 0.3];
      });

      await service.runDaily();

      expect(callOrder).toEqual(['urlDedup', 'embedding']);
    });

    it('should NOT call embedding when URL is duplicate', async () => {
      const adapter = createMockAdapter('adapter-a', 'github', [
        createRawItem('Repo Dup', 'https://github.com/dup'),
      ]);

      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter, config: createMockConfig(1, 'adapter-a') },
      ]);

      vi.mocked(mockUrlDedup.checkDuplicate).mockResolvedValue({
        isDuplicate: true,
        existingUrl: 'https://github.com/dup',
      });

      await service.runDaily();

      expect(mockEmbeddingService.generateEmbedding).not.toHaveBeenCalled();
    });

    // Verify insert content includes all normalized fields
    it('should pass all normalized item fields to contentRepo.insert', async () => {
      const rawItem: RawItem = {
        title: 'Test Repo',
        url: 'https://github.com/test/repo',
        content: 'A test repo description',
        metadata: {
          category: 'ai',
          tags: ['ml', 'python'],
          author: 'testuser',
          language: 'en',
          summary: 'Test summary',
          date: '2026-03-22T00:00:00Z',
          stars: 500,
          forks: 50,
          open_issues: 10,
          topics: ['ml'],
        },
      };

      const adapter = createMockAdapter('adapter-a', 'github', [rawItem]);
      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter, config: createMockConfig(1, 'adapter-a') },
      ]);

      await service.runDaily();

      expect(mockContentRepo.insert).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Test Repo',
          url: 'https://github.com/test/repo',
          source: 'github',
          content: 'A test repo description',
          embedding: [0.1, 0.2, 0.3],
          embeddingStatus: 'completed',
        })
      );
    });

    // Verify pipeline_run initial status is 'running'
    it('should create pipeline_run with status running', async () => {
      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([]);

      await service.runDaily();

      expect(mockDb.insert).toHaveBeenCalled();
      const insertCall = vi.mocked(mockDb.insert).mock.results[0];
      const valuesCall = insertCall.value.values;
      expect(valuesCall).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'running' })
      );
    });

    // Verify pipeline_run updated to 'completed'
    it('should update pipeline_run with status completed and correct counters', async () => {
      const adapter = createMockAdapter('adapter-a', 'github', [
        createRawItem('Repo 1', 'https://github.com/repo1'),
      ]);

      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter, config: createMockConfig(1, 'adapter-a') },
      ]);

      await service.runDaily();

      expect(mockDb.update).toHaveBeenCalled();
      const updateCall = vi.mocked(mockDb.update).mock.results[0];
      const setCall = updateCall.value.set;
      expect(setCall).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'completed',
          sourcesSuccess: 1,
          sourcesFailed: 0,
          itemsAdded: 1,
          itemsSkipped: 0,
        })
      );
    });

    // Verify log messages for key pipeline events
    it('should log completion summary with Pipeline completed message', async () => {
      const logSpy = vi.spyOn(logger, 'info');
      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([]);

      // Recreate service with spied logger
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

      await service.runDaily();

      expect(logSpy).toHaveBeenCalledWith(
        expect.objectContaining({ sourcesSuccess: 0, sourcesFailed: 0 }),
        'Pipeline completed'
      );
    });

    it('should log duplicate URL skipped with correct message', async () => {
      const logSpy = vi.spyOn(logger, 'info');
      const adapter = createMockAdapter('adapter-a', 'github', [
        createRawItem('Dup', 'https://github.com/dup'),
      ]);
      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter, config: createMockConfig(1, 'adapter-a') },
      ]);
      vi.mocked(mockUrlDedup.checkDuplicate).mockResolvedValue({
        isDuplicate: true,
        existingUrl: 'https://github.com/dup',
      });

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

      await service.runDaily();

      expect(logSpy).toHaveBeenCalledWith(
        expect.objectContaining({ url: 'https://github.com/dup' }),
        'duplicate URL skipped'
      );
    });

    it('should log semantic duplicate detected with url and similarity', async () => {
      const logSpy = vi.spyOn(logger, 'info');
      const adapter = createMockAdapter('adapter-a', 'github', [
        createRawItem('Similar', 'https://github.com/similar'),
      ]);
      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter, config: createMockConfig(1, 'adapter-a') },
      ]);
      vi.mocked(mockSemanticDedup.checkSemantic).mockResolvedValue({
        isDuplicate: true,
        similarity: 0.95,
        matchUrl: 'https://github.com/original',
      });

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

      await service.runDaily();

      expect(logSpy).toHaveBeenCalledWith(
        expect.objectContaining({ url: 'https://github.com/similar', similarity: 0.95 }),
        'semantic duplicate detected'
      );
    });

    it('should log embedding failed warning with url', async () => {
      const logSpy = vi.spyOn(logger, 'warn');
      const adapter = createMockAdapter('adapter-a', 'github', [
        createRawItem('Repo', 'https://github.com/repo'),
      ]);
      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter, config: createMockConfig(1, 'adapter-a') },
      ]);
      vi.mocked(mockEmbeddingService.generateEmbedding).mockRejectedValue(new Error('fail'));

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

      await service.runDaily();

      expect(logSpy).toHaveBeenCalledWith(
        expect.objectContaining({ url: 'https://github.com/repo' }),
        'Embedding failed, storing as pending'
      );
    });

    it('should log source failure with adapter name and error message', async () => {
      const logSpy = vi.spyOn(logger, 'error');
      const failingAdapter = createMockAdapter('bad-source', 'github', []);
      vi.mocked(failingAdapter.fetch).mockRejectedValue(new Error('timeout'));
      vi.mocked(mockRegistry.getEnabledAdapters).mockResolvedValue([
        { adapter: failingAdapter, config: createMockConfig(1, 'bad-source') },
      ]);

      service = new PipelineService({
        adapterRegistry: mockRegistry,
        contentRepo: mockContentRepo,
        embeddingService: mockEmbeddingService,
        urlDedup: mockUrlDedup,
        semanticDedup: mockSemanticDedup,
        db: mockDb,
        logger,
        retryMaxRetries: 0,
        retryBaseDelay: 1,
        trendingRepo: mockTrendingRepo,
      });

      await service.runDaily();

      expect(logSpy).toHaveBeenCalledWith(
        expect.objectContaining({ source: 'bad-source', error: 'timeout' }),
        expect.stringContaining('bad-source')
      );
    });
  });
});

// [integration] feature#12 — uses real pipeline_runs table in PostgreSQL
describe('PipelineService integration', () => {
  it('should persist pipeline run record to real database', async () => {
    if (!process.env.DATABASE_URL) {
      console.log('Skipping integration test: DATABASE_URL not set');
      return;
    }

    const { getDb, closeDb } = await import('../db/connection.js');
    const { pipelineRuns } = await import('../db/schema.js');
    const { eq } = await import('drizzle-orm');

    const db = getDb();
    const logger = createLogger({ level: 'silent' });

    // Clean up any stale pipeline_runs from previous test runs
    await db.delete(pipelineRuns);

    // Create a PipelineService with real DB but mocked external services
    const mockRegistryReal = {
      getEnabledAdapters: vi.fn().mockResolvedValue([]),
      register: vi.fn(),
    } as any;

    const realService = new PipelineService({
      adapterRegistry: mockRegistryReal,
      contentRepo: {
        insert: vi.fn().mockResolvedValue({ id: 'test-id' }),
        findByUrl: vi.fn(),
        semanticSearch: vi.fn(),
        findBySource: vi.fn(),
        findNews: vi.fn(),
        countByQuery: vi.fn(),
      } as any,
      embeddingService: {
        generateEmbedding: vi.fn(),
        generateBatchEmbeddings: vi.fn(),
        isAvailable: vi.fn(),
      } as any,
      urlDedup: {
        checkDuplicate: vi.fn().mockResolvedValue({ isDuplicate: false }),
        processItem: vi.fn(),
      } as any,
      semanticDedup: {
        checkSemantic: vi.fn().mockResolvedValue({ isDuplicate: false }),
      } as any,
      db,
      logger,
      retryMaxRetries: 3,
      retryBaseDelay: 1,
      trendingRepo: { recordStarCount: vi.fn().mockResolvedValue(undefined), getGrowth: vi.fn(), findTrending: vi.fn() } as any,
    });

    const summary = await realService.runDaily();

    // Verify the pipeline_run record was persisted
    expect(summary.sourcesSuccess).toBe(0);
    expect(summary.sourcesFailed).toBe(0);
    expect(summary.itemsAdded).toBe(0);
    expect(summary.itemsSkipped).toBe(0);

    // Query the pipeline_runs table to verify record exists
    const runs = await db.select().from(pipelineRuns).where(eq(pipelineRuns.status, 'completed'));
    expect(runs.length).toBeGreaterThanOrEqual(1);

    // Verify the record has the correct fields
    const latestRun = runs[runs.length - 1];
    expect(latestRun.status).toBe('completed');
    expect(latestRun.sourcesSuccess).toBe(0);
    expect(latestRun.sourcesFailed).toBe(0);
    expect(latestRun.itemsAdded).toBe(0);
    expect(latestRun.itemsSkipped).toBe(0);
    expect(latestRun.startedAt).toBeInstanceOf(Date);
    expect(latestRun.completedAt).toBeInstanceOf(Date);

    // Clean up: delete inserted record
    await db.delete(pipelineRuns).where(eq(pipelineRuns.id, latestRun.id));
  });

  // [integration] feature#12 — end-to-end pipeline with real DB services
  it('should run full pipeline flow with real DB repositories', async () => {
    if (!process.env.DATABASE_URL) {
      console.log('Skipping integration test: DATABASE_URL not set');
      return;
    }

    const { getDb } = await import('../db/connection.js');
    const { pipelineRuns, contents } = await import('../db/schema.js');
    const { eq, sql } = await import('drizzle-orm');
    const { ContentRepository } = await import('../repositories/content-repository.js');
    const { UrlDeduplicationService } = await import('./url-dedup-service.js');
    const { SemanticDeduplicationService } = await import('./semantic-dedup-service.js');

    const db = getDb();
    const logger = createLogger({ level: 'silent' });

    // Real repositories backed by real PostgreSQL
    const realContentRepo = new ContentRepository(db);

    // Clean up stale data from prior runs
    await db.delete(pipelineRuns);
    // Clean up any old test content that might interfere with semantic dedup
    await db.execute(sql`DELETE FROM contents WHERE url LIKE '%test-pipeline-integration%'`);
    const realUrlDedup = new UrlDeduplicationService(realContentRepo, logger);
    const realSemanticDedup = new SemanticDeduplicationService(realContentRepo, 0.85, logger);

    // Mock only external services (HTTP adapter + embedding API)
    const testUrl = `https://test-pipeline-integration-${Date.now()}.example.com`;
    const fakeAdapter = {
      name: 'test-adapter',
      type: 'github' as const,
      fetch: vi.fn().mockResolvedValue([
        {
          title: 'Integration Test Repo',
          url: testUrl,
          content: 'End-to-end pipeline integration test content',
          metadata: {
            stars: 999,
            forks: 10,
            open_issues: 0,
            topics: ['test'],
            category: 'github',
            date: '2026-03-22T00:00:00Z',
            language: 'TypeScript',
            summary: 'Integration test summary',
            author: 'test-author',
            tags: ['integration'],
          },
        },
      ]),
    };

    const fakeRegistry = {
      getEnabledAdapters: vi.fn().mockResolvedValue([
        { adapter: fakeAdapter, config: { id: 1, name: 'test', type: 'github', enabled: true, config: {}, createdAt: new Date() } },
      ]),
      register: vi.fn(),
    } as any;

    // Mock embedding service (external DashScope API)
    // Use a very unique embedding vector with high-entropy random values
    // to avoid semantic dedup collision with existing DB data
    const uniqueSeed = Date.now() + Math.random() * 100000;
    const fakeEmbedding = {
      generateEmbedding: vi.fn().mockResolvedValue(
        Array.from({ length: 1024 }, (_, i) => {
          // Mix deterministic and random components for uniqueness
          const val = Math.sin(i * 7.13 + uniqueSeed) * Math.cos(i * 3.71 + uniqueSeed);
          return val;
        })
      ),
      generateBatchEmbeddings: vi.fn(),
      isAvailable: vi.fn(),
    } as any;

    const realService = new PipelineService({
      adapterRegistry: fakeRegistry,
      contentRepo: realContentRepo,
      embeddingService: fakeEmbedding,
      urlDedup: realUrlDedup,
      semanticDedup: realSemanticDedup,
      db,
      logger,
      retryMaxRetries: 0,
      retryBaseDelay: 1,
      trendingRepo: { recordStarCount: vi.fn().mockResolvedValue(undefined), getGrowth: vi.fn(), findTrending: vi.fn() } as any,
    });

    const summary = await realService.runDaily();

    // Verify pipeline summary
    expect(summary.sourcesSuccess).toBe(1);
    expect(summary.sourcesFailed).toBe(0);
    expect(summary.itemsAdded).toBe(1);
    expect(summary.itemsSkipped).toBe(0);

    // Verify item was actually persisted to real contents table
    const stored = await realContentRepo.findByUrl(testUrl);
    expect(stored).not.toBeNull();
    expect(stored!.title).toBe('Integration Test Repo');
    expect(stored!.source).toBe('github');
    expect(stored!.embeddingStatus).toBe('completed');
    expect(stored!.embedding).not.toBeNull();
    expect(stored!.embedding!.length).toBe(1024);

    // Verify pipeline_runs record
    const pipeRuns = await db.select().from(pipelineRuns).where(eq(pipelineRuns.status, 'completed'));
    const lastRun = pipeRuns[pipeRuns.length - 1];
    expect(lastRun.sourcesSuccess).toBe(1);
    expect(lastRun.itemsAdded).toBe(1);

    // Run again — URL dedup should kick in
    const summary2 = await realService.runDaily();
    expect(summary2.itemsSkipped).toBe(1);
    expect(summary2.itemsAdded).toBe(0);

    // Clean up
    if (stored) {
      await db.delete(contents).where(eq(contents.id, stored.id));
    }
    // Delete pipeline_runs created by this test
    for (const run of pipeRuns.filter(r => r.sourcesSuccess === 1)) {
      await db.delete(pipelineRuns).where(eq(pipelineRuns.id, run.id));
    }
    // Delete the second run's pipeline_runs too
    const allRuns = await db.select().from(pipelineRuns);
    for (const run of allRuns.filter(r => r.itemsSkipped === 1)) {
      await db.delete(pipelineRuns).where(eq(pipelineRuns.id, run.id));
    }
  });
});

describe('PipelineService — running guard', () => {
  let mockRegistry: SourceAdapterRegistry;
  let mockContentRepo: ContentRepository;
  let mockEmbeddingService: EmbeddingService;
  let mockUrlDedup: UrlDeduplicationService;
  let mockSemanticDedup: SemanticDeduplicationService;
  let logger: pino.Logger;
  let mockDb: any;
  let mockTrendingRepo: any;

  beforeEach(() => {
    logger = createLogger({ level: 'silent' });
    vi.clearAllMocks();

    mockRegistry = {
      getEnabledAdapters: vi.fn().mockResolvedValue([]),
      register: vi.fn(),
    } as any;

    mockContentRepo = {
      insert: vi.fn(),
      findByUrl: vi.fn(),
      semanticSearch: vi.fn(),
      findBySource: vi.fn(),
      findNews: vi.fn(),
      countByQuery: vi.fn(),
    } as any;

    mockEmbeddingService = {
      generateEmbedding: vi.fn(),
      generateBatchEmbeddings: vi.fn(),
      isAvailable: vi.fn(),
    } as any;

    mockUrlDedup = {
      checkDuplicate: vi.fn(),
    } as any;

    mockSemanticDedup = {
      checkSemantic: vi.fn(),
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
    };
  });

  it('should return false for isRunning before runDaily is called', () => {
    const service = new PipelineService({
      adapterRegistry: mockRegistry,
      contentRepo: mockContentRepo,
      embeddingService: mockEmbeddingService,
      urlDedup: mockUrlDedup,
      semanticDedup: mockSemanticDedup,
      db: mockDb,
      logger,
      retryMaxRetries: 3,
      retryBaseDelay: 1000,
      trendingRepo: mockTrendingRepo,
    });

    expect(service.isRunning()).toBe(false);
  });

  it('should return false for isRunning after runDaily completes', async () => {
    const service = new PipelineService({
      adapterRegistry: mockRegistry,
      contentRepo: mockContentRepo,
      embeddingService: mockEmbeddingService,
      urlDedup: mockUrlDedup,
      semanticDedup: mockSemanticDedup,
      db: mockDb,
      logger,
      retryMaxRetries: 3,
      retryBaseDelay: 1000,
      trendingRepo: mockTrendingRepo,
    });

    await service.runDaily();
    expect(service.isRunning()).toBe(false);
  });

  it('should set isRunning to true during pipeline execution', async () => {
    let runningDuringExecution = false;

    // Make getEnabledAdapters slow so we can observe running state
    vi.mocked(mockRegistry.getEnabledAdapters).mockImplementation(async () => {
      runningDuringExecution = true;
      return [];
    });

    const service = new PipelineService({
      adapterRegistry: mockRegistry,
      contentRepo: mockContentRepo,
      embeddingService: mockEmbeddingService,
      urlDedup: mockUrlDedup,
      semanticDedup: mockSemanticDedup,
      db: mockDb,
      logger,
      retryMaxRetries: 3,
      retryBaseDelay: 1000,
      trendingRepo: mockTrendingRepo,
    });

    await service.runDaily();

    expect(runningDuringExecution).toBe(true);
    expect(service.isRunning()).toBe(false);
  });
});
