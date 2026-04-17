import 'dotenv/config';

import pg from 'pg';
import { logger } from './logger/index.js';
import { getDb, closeDb } from './db/connection.js';
import { McpServerSetup } from './server/mcp-server-setup.js';
import { HealthChecker } from './server/health-checker.js';
import {
  SourceAdapterRegistry,
  GitHubTrendingAdapter,
  HackerNewsAdapter,
  TechCrunchAdapter,
  TheVergeAdapter,
  ArsAdapter,
  AieraAdapter,
  AlmostHumanAdapter,
  QbitaiAdapter,
  OpenAIBlogAdapter,
  GitHubApiAdapter,
  AIBrowserAdapter,
} from './adapters/index.js';
import { SourceConfigRepository } from './repositories/source-config-repository.js';
import { ContentRepository } from './repositories/content-repository.js';
import { TrendingRepository } from './repositories/trending-repository.js';
import { PipelineRunRepository } from './repositories/pipeline-run-repository.js';
import { PipelineService } from './services/pipeline-service.js';
import { EmbeddingService } from './services/embedding-service.js';
import { UrlDeduplicationService } from './services/url-dedup-service.js';
import { SemanticDeduplicationService } from './services/semantic-dedup-service.js';
import { CronScheduler } from './services/cron-scheduler.js';
import { QueryService } from './services/query-service.js';
import { ResponseSizeLimiter } from './services/response-size-limiter.js';
import { SummarizationService } from './services/summarization-service.js';
import { createProxyFetch } from './utils/proxy-fetch.js';

const PORT = parseInt(process.env.PORT ?? '3000', 10);
const CRON_SCHEDULE = process.env.CRON_SCHEDULE ?? '0 2 * * *';
const SEMANTIC_THRESHOLD = 0.95;

// Create proxy-aware fetch (reads HTTPS_PROXY / HTTP_PROXY from environment)
const proxyFetch = createProxyFetch();

async function main(): Promise<void> {
  logger.info('Athena MCP Server — starting...');

  // Initialize database connection
  const db = getDb();

  // Create pg pool for health checker
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL ?? '',
  });

  // Initialize repositories
  const sourceConfigRepo = new SourceConfigRepository(db);
  const contentRepo = new ContentRepository(db);
  const trendingRepo = new TrendingRepository(db);
  const pipelineRunRepo = new PipelineRunRepository(db);

  // Initialize adapter registry and register all adapters
  const adapterRegistry = new SourceAdapterRegistry(sourceConfigRepo, logger);
  adapterRegistry.register(new GitHubTrendingAdapter(proxyFetch));
  adapterRegistry.register(new HackerNewsAdapter(proxyFetch));
  adapterRegistry.register(new TechCrunchAdapter(proxyFetch));
  adapterRegistry.register(new TheVergeAdapter(proxyFetch));
  adapterRegistry.register(new ArsAdapter(proxyFetch));
  adapterRegistry.register(new AieraAdapter(proxyFetch));
  adapterRegistry.register(new AlmostHumanAdapter(proxyFetch));
  adapterRegistry.register(new QbitaiAdapter(proxyFetch));
  adapterRegistry.register(new OpenAIBlogAdapter(proxyFetch));
  adapterRegistry.register(new GitHubApiAdapter(proxyFetch, logger));

  // Initialize AI Browser adapter with MiniMax API key
  const minimaxApiKey = process.env.MINIMAX_API_KEY ?? '';
  if (minimaxApiKey) {
    adapterRegistry.register(new AIBrowserAdapter(minimaxApiKey, 'ai-browser'));
  } else {
    logger.warn('MINIMAX_API_KEY not set, AI Browser adapter disabled');
  }

  // Initialize embedding service
  const embeddingService = new EmbeddingService({
    apiKey: process.env.DASHSCOPE_API_KEY ?? '',
    logger,
  });

  // Initialize deduplication services
  const urlDedup = new UrlDeduplicationService(contentRepo, logger);
  const semanticDedup = new SemanticDeduplicationService(
    contentRepo,
    SEMANTIC_THRESHOLD,
    logger
  );

  // Initialize pipeline service
  const pipelineService = new PipelineService({
    adapterRegistry,
    contentRepo,
    embeddingService,
    urlDedup,
    semanticDedup,
    db,
    logger,
    retryMaxRetries: 3,
    retryBaseDelay: 1000,
    trendingRepo,
  });

  // Initialize query service
  const queryService = new QueryService(contentRepo, embeddingService, trendingRepo);

  // Initialize health checker
  const healthChecker = new HealthChecker(pool, logger);

  // Initialize response size limiter
  const summarizationService = new SummarizationService(process.env.MINIMAX_API_KEY ?? '');
  const responseSizeLimiter = ResponseSizeLimiter.fromEnv(summarizationService);

  // Set up cron scheduler for daily pipeline (constructed before MCP server, started after)
  const cronScheduler = new CronScheduler(
    CRON_SCHEDULE,
    async () => {
      await pipelineService.runDaily();
    },
    logger
  );

  // Start MCP server
  const mcpServer = new McpServerSetup({
    port: PORT,
    healthChecker,
    queryService,
    adapterRegistry,
    cronScheduler,
    pipelineService,
    pipelineRunRepository: pipelineRunRepo,
    sourceConfigRepository: sourceConfigRepo,
    responseSizeLimiter,
  });

  await mcpServer.start();
  logger.info({ port: PORT }, 'MCP server listening');

  // Add REST endpoint to trigger pipeline manually
  mcpServer.getApp().post('/api/pipeline/run', async (_req, res) => {
    try {
      logger.info('Manual pipeline trigger received');
      const result = await pipelineService.runDaily();
      res.json({ ok: true, result });
    } catch (err) {
      logger.error({ err }, 'Pipeline run failed');
      res.status(500).json({ ok: false, error: String(err) });
    }
  });

  // Add REST endpoint to query news
  mcpServer.getApp().get('/api/news', async (req, res) => {
    try {
      const { source, type, limit = '20', offset = '0' } = req.query;
      const limitNum = Math.min(parseInt(String(limit), 10) || 20, 100);
      const offsetNum = parseInt(String(offset), 10) || 0;
      const items = await contentRepo.findNews(
        type as string | undefined,
        source as string | undefined,
        limitNum,
        offsetNum
      );
      res.json({ ok: true, data: items, total: items.length });
    } catch (err) {
      logger.error({ err }, 'Query failed');
      res.status(500).json({ ok: false, error: String(err) });
    }
  });

  // Start cron scheduler
  cronScheduler.start();
  logger.info({ schedule: CRON_SCHEDULE }, 'Pipeline cron scheduled');

  // Graceful shutdown
  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down...');
    cronScheduler.stop();
    await mcpServer.stop();
    await closeDb();
    await pool.end();
    process.exit(0);
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

main().catch((err) => {
  logger.error({ err }, 'Fatal error');
  process.exit(1);
});
