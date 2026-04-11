import type { SourceAdapterRegistry } from '../adapters/source-adapter-registry.js';
import type { ContentRepository, InsertContent } from '../repositories/content-repository.js';
import type { EmbeddingService } from './embedding-service.js';
import type { UrlDeduplicationService } from './url-dedup-service.js';
import type { SemanticDeduplicationService } from './semantic-dedup-service.js';
import type { SourceAdapter, SourceConfig } from '../adapters/types.js';
import type { NormalizedItem } from './normalizer.js';
import { normalizeItem } from './normalizer.js';
import { RetryPolicy } from './retry-policy.js';
import { pipelineRuns } from '../db/schema.js';
import { eq } from 'drizzle-orm';
import type { DrizzleInstance } from '../db/connection.js';
import type { TrendingRepository } from '../repositories/trending-repository.js';
import type pino from 'pino';

export interface PipelineRunSummary {
  sourcesSuccess: number;
  sourcesFailed: number;
  itemsAdded: number;
  itemsSkipped: number;
}

interface SourceResult {
  itemsAdded: number;
  itemsSkipped: number;
  error: string | null;
}

type ItemStatus = 'added' | 'skipped_url_dup' | 'skipped_semantic_dup' | 'added_pending_embedding';

interface ItemResult {
  status: ItemStatus;
}

export interface PipelineServiceOptions {
  adapterRegistry: SourceAdapterRegistry;
  contentRepo: ContentRepository;
  embeddingService: EmbeddingService;
  urlDedup: UrlDeduplicationService;
  semanticDedup: SemanticDeduplicationService;
  db: DrizzleInstance;
  logger: pino.Logger;
  retryMaxRetries: number;
  retryBaseDelay: number;
  trendingRepo: TrendingRepository;
}

export class PipelineService {
  private adapterRegistry: SourceAdapterRegistry;
  private contentRepo: ContentRepository;
  private embeddingService: EmbeddingService;
  private urlDedup: UrlDeduplicationService;
  private semanticDedup: SemanticDeduplicationService;
  private db: DrizzleInstance;
  private retryPolicy: RetryPolicy;
  private logger: pino.Logger;
  private trendingRepo: TrendingRepository;
  private running = false;

  constructor(options: PipelineServiceOptions) {
    this.adapterRegistry = options.adapterRegistry;
    this.contentRepo = options.contentRepo;
    this.embeddingService = options.embeddingService;
    this.urlDedup = options.urlDedup;
    this.semanticDedup = options.semanticDedup;
    this.db = options.db;
    this.logger = options.logger;
    this.trendingRepo = options.trendingRepo;
    this.retryPolicy = new RetryPolicy(
      options.retryMaxRetries,
      options.retryBaseDelay,
      options.logger
    );
  }

  isRunning(): boolean {
    return this.running;
  }

  async runDaily(): Promise<PipelineRunSummary> {
    this.running = true;
    const summary: PipelineRunSummary = {
      sourcesSuccess: 0,
      sourcesFailed: 0,
      itemsAdded: 0,
      itemsSkipped: 0,
    };

    let runId: number | null = null;

    try {
      // Create pipeline_run record
      const [run] = await this.db
        .insert(pipelineRuns)
        .values({ startedAt: new Date(), status: 'running' })
        .returning();
      runId = run.id;
    } catch (error) {
      this.logger.error({ error }, 'Failed to create pipeline_run record');
    }

    let fatalError = false;
    try {
      const adapters = await this.adapterRegistry.getEnabledAdapters();

      for (const { adapter, config } of adapters) {
        const sourceResult = await this.processSource(adapter, config);

        if (sourceResult.error) {
          summary.sourcesFailed++;
        } else {
          summary.sourcesSuccess++;
          summary.itemsAdded += sourceResult.itemsAdded;
          summary.itemsSkipped += sourceResult.itemsSkipped;
        }
      }
    } catch (error) {
      fatalError = true;
      this.logger.error({ error }, 'Pipeline failed to get enabled adapters');
    }

    // Update pipeline_run record
    if (runId !== null) {
      try {
        await this.db
          .update(pipelineRuns)
          .set({
            completedAt: new Date(),
            status: fatalError ? 'failed' : 'completed',
            sourcesSuccess: summary.sourcesSuccess,
            sourcesFailed: summary.sourcesFailed,
            itemsAdded: summary.itemsAdded,
            itemsSkipped: summary.itemsSkipped,
          })
          .where(eq(pipelineRuns.id, runId));
      } catch (error) {
        this.logger.error({ error }, 'Failed to update pipeline_run record');
      }
    }

    this.logger.info(summary, 'Pipeline completed');
    this.running = false;
    return summary;
  }

  private async processSource(
    adapter: SourceAdapter,
    config: SourceConfig
  ): Promise<SourceResult> {
    try {
      const rawItems = await this.retryPolicy.execute(() => adapter.fetch(config));
      const result: SourceResult = { itemsAdded: 0, itemsSkipped: 0, error: null };

      for (const raw of rawItems) {
        const normalized = normalizeItem(raw, adapter.type, this.logger);

        if (adapter.type === 'github') {
          const stars = normalized.sourceSpecific.stars;
          if (stars != null) {
            try {
              await this.trendingRepo.recordStarCount(normalized.url, stars as number);
            } catch (error) {
              this.logger.warn({ url: normalized.url, error }, 'recordStarCount failed, continuing');
            }
          }
        }

        const itemResult = await this.processItem(normalized);

        if (itemResult.status === 'added' || itemResult.status === 'added_pending_embedding') {
          result.itemsAdded++;
        } else {
          result.itemsSkipped++;
        }
      }

      return result;
    } catch (error) {
      this.logger.error(
        { source: adapter.name, error: (error as Error).message },
        `Source ${adapter.name} failed after retries`
      );
      return { itemsAdded: 0, itemsSkipped: 0, error: (error as Error).message };
    }
  }

  private async processItem(item: NormalizedItem): Promise<ItemResult> {
    // Step 1: URL dedup (before embedding — saves API calls)
    const urlCheck = await this.urlDedup.checkDuplicate(item.url);
    if (urlCheck.isDuplicate) {
      this.logger.info({ url: item.url }, 'duplicate URL skipped');
      return { status: 'skipped_url_dup' };
    }

    // Step 2: Generate embedding
    let embedding: number[] | undefined;
    try {
      embedding = await this.embeddingService.generateEmbedding(item.content);
    } catch (error) {
      this.logger.warn({ url: item.url }, 'Embedding failed, storing as pending');
      await this.contentRepo.insert({
        ...this.toInsertContent(item),
        embeddingStatus: 'pending',
      });
      return { status: 'added_pending_embedding' };
    }

    // Step 3: Semantic dedup (after embedding)
    const semanticCheck = await this.semanticDedup.checkSemantic(embedding);
    if (semanticCheck.isDuplicate) {
      this.logger.info(
        { url: item.url, similarity: semanticCheck.similarity },
        'semantic duplicate detected'
      );
      return { status: 'skipped_semantic_dup' };
    }

    // Step 4: Store with completed embedding
    await this.contentRepo.insert({
      ...this.toInsertContent(item),
      embedding,
      embeddingStatus: 'completed',
    });
    return { status: 'added' };
  }

  private toInsertContent(item: NormalizedItem): InsertContent {
    return {
      title: item.title,
      url: item.url,
      source: item.source,
      content: item.content,
      date: item.date,
      category: item.category,
      tags: item.tags,
      author: item.author,
      language: item.language,
      summary: item.summary,
      sourceSpecific: item.sourceSpecific,
      collectedAt: new Date(),
    };
  }
}
