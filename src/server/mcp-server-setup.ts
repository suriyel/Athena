import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import pg from 'pg';
import express from 'express';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import type { Express, Request, Response } from 'express';
import { logger } from '../logger/index.js';
import { HealthChecker } from './health-checker.js';
import type { QueryService } from '../services/query-service.js';
import type { PipelineService } from '../services/pipeline-service.js';
import type { CronScheduler } from '../services/cron-scheduler.js';
import type { SourceAdapterRegistry } from '../adapters/source-adapter-registry.js';
import type { PipelineRunRepository } from '../repositories/pipeline-run-repository.js';
import type { SourceConfigRepository } from '../repositories/source-config-repository.js';
import type { ResponseSizeLimiter } from '../services/response-size-limiter.js';
import {
  createGetNewsHandler,
  createGetTrendingHandler,
  createScheduleGetHandler,
  createScheduleSetHandler,
  createPipelineRunHandler,
  createPipelineHistoryHandler,
  createSourceListHandler,
  createSourceAddHandler,
  createSourceUpdateHandler,
  createSourceRemoveHandler,
  type GetNewsParams,
  type GetTrendingParams,
  type ScheduleSetParams,
  type PipelineHistoryParams,
  type SourceAddParams,
  type SourceUpdateParams,
} from './mcp-tools.js';

interface McpSession {
  server: McpServer;
  transport: StreamableHTTPServerTransport;
}

export interface McpServerSetupConfig {
  port: number;
  healthChecker?: HealthChecker;
  queryService?: QueryService;
  adapterRegistry?: SourceAdapterRegistry;
  cronScheduler?: CronScheduler;
  pipelineService?: PipelineService;
  pipelineRunRepository?: PipelineRunRepository;
  sourceConfigRepository?: SourceConfigRepository;
  responseSizeLimiter?: ResponseSizeLimiter;
}

export class McpServerSetup {
  private app: Express;
  private sessions: Map<string, McpSession>;
  private httpServer: Server | null = null;
  private port: number;
  private healthChecker: HealthChecker;
  private queryService?: QueryService;
  private adapterRegistry?: SourceAdapterRegistry;
  private cronScheduler?: CronScheduler;
  private pipelineService?: PipelineService;
  private pipelineRunRepository?: PipelineRunRepository;
  private sourceConfigRepository?: SourceConfigRepository;
  private responseSizeLimiter?: ResponseSizeLimiter;

  constructor(config: McpServerSetupConfig) {
    this.port = config.port;
    this.sessions = new Map();
    this.queryService = config.queryService;
    this.adapterRegistry = config.adapterRegistry;
    this.cronScheduler = config.cronScheduler;
    this.pipelineService = config.pipelineService;
    this.pipelineRunRepository = config.pipelineRunRepository;
    this.sourceConfigRepository = config.sourceConfigRepository;
    this.responseSizeLimiter = config.responseSizeLimiter;

    // Use plain Express app instead of createMcpExpressApp()
    this.app = express();
    this.app.use(express.json());

    this.healthChecker = config.healthChecker ?? new HealthChecker(
      new pg.Pool({ connectionString: process.env.DATABASE_URL ?? '' }),
      logger,
    );

    this.setupRoutes();
  }

  private async limitResponse(
    toolName: string,
    result: import('@modelcontextprotocol/sdk/types.js').CallToolResult
  ): Promise<import('@modelcontextprotocol/sdk/types.js').CallToolResult> {
    if (!this.responseSizeLimiter) return result;
    return this.responseSizeLimiter.processResponse(toolName, result);
  }

  private createMcpServer(): McpServer {
    const server = new McpServer(
      { name: 'athena', version: '1.0.0' },
      { capabilities: { tools: {} } },
    );

    // Register query tools if query service and adapter registry are available
    if (this.queryService && this.adapterRegistry) {
      const validSources = this.adapterRegistry.getValidSources();
      const validTypes = this.adapterRegistry.getValidTypes();

      const getNewsHandler = createGetNewsHandler(this.queryService, validSources, validTypes);
      const getTrendingHandler = createGetTrendingHandler(this.queryService);

      server.registerTool(
        'get_news',
        {
          title: 'Get News',
          description: 'Query news articles with optional filtering by type and source.',
          inputSchema: z.object({
            type: z.string().optional().describe('Filter by content type (e.g., news, model_vendor, github)'),
            source: z.string().optional().describe(`Filter by source name. Valid sources: ${validSources.join(', ')}`),
            limit: z.number().optional().describe('Maximum number of results (default: 10)'),
            offset: z.number().optional().describe('Offset for pagination (default: 0)'),
          }),
        },
        async (args) => {
          const result = await getNewsHandler(args as GetNewsParams);
          return this.limitResponse('get_news', result);
        },
      );

      server.registerTool(
        'get_trending',
        {
          title: 'Get Trending',
          description: 'Query GitHub trending repositories.',
          inputSchema: z.object({
            limit: z.number().optional().describe('Maximum number of results (default: 10)'),
            offset: z.number().optional().describe('Offset for pagination (default: 0)'),
          }),
        },
        async (args) => {
          const result = await getTrendingHandler(args as GetTrendingParams);
          return this.limitResponse('get_trending', result);
        },
      );
    }

    // Register ping tool
    server.registerTool(
      'ping',
      {
        title: 'Ping',
        description: 'Health check — returns pong if the server is alive.',
        inputSchema: z.object({}),
      },
      async () => {
        const result = { content: [{ type: 'text' as const, text: 'pong' }] };
        return this.limitResponse('ping', result);
      },
    );

    // Register schedule tools if cron scheduler is available
    if (this.cronScheduler) {
      const scheduleGetHandler = createScheduleGetHandler(this.cronScheduler);
      const scheduleSetHandler = createScheduleSetHandler(this.cronScheduler);

      server.registerTool(
        'schedule_get',
        {
          title: 'Get Schedule',
          description: 'Get the current pipeline collection schedule (cron expression) and whether it is active.',
          inputSchema: z.object({}),
        },
        async () => {
          const result = await scheduleGetHandler();
          return this.limitResponse('schedule_get', result);
        },
      );

      server.registerTool(
        'schedule_set',
        {
          title: 'Set Schedule',
          description: 'Update the pipeline collection schedule dynamically. Accepts a standard 5-field cron expression (e.g. "0 2 * * *" for 2 AM daily, "*/30 * * * *" for every 30 minutes).',
          inputSchema: z.object({
            schedule: z.string().describe('Cron expression (5-field, e.g. "0 2 * * *")'),
          }),
        },
        async (args) => {
          const result = await scheduleSetHandler(args as ScheduleSetParams);
          return this.limitResponse('schedule_set', result);
        },
      );
    }

    // Register pipeline tools if pipeline service is available
    if (this.pipelineService) {
      const pipelineRunHandler = createPipelineRunHandler(this.pipelineService);

      server.registerTool(
        'pipeline_run',
        {
          title: 'Run Pipeline',
          description: 'Manually trigger a data collection pipeline run. Fails if a pipeline is already running.',
          inputSchema: z.object({}),
        },
        async () => {
          const result = await pipelineRunHandler();
          return this.limitResponse('pipeline_run', result);
        },
      );
    }

    // Register pipeline history tool if repository is available
    if (this.pipelineRunRepository) {
      const pipelineHistoryHandler = createPipelineHistoryHandler(this.pipelineRunRepository);

      server.registerTool(
        'pipeline_history',
        {
          title: 'Pipeline History',
          description: 'Query recent pipeline run history with pagination.',
          inputSchema: z.object({
            limit: z.number().optional().describe('Maximum number of results (default: 10)'),
            offset: z.number().optional().describe('Offset for pagination (default: 0)'),
          }),
        },
        async (args) => {
          const result = await pipelineHistoryHandler(args as PipelineHistoryParams);
          return this.limitResponse('pipeline_history', result);
        },
      );
    }

    // Register source management tools if source config repository and adapter registry are available
    if (this.sourceConfigRepository && this.adapterRegistry) {
      const sourceListHandler = createSourceListHandler(this.sourceConfigRepository);
      const sourceAddHandler = createSourceAddHandler(this.sourceConfigRepository, this.adapterRegistry);
      const sourceUpdateHandler = createSourceUpdateHandler(this.sourceConfigRepository);
      const sourceRemoveHandler = createSourceRemoveHandler(this.sourceConfigRepository);

      server.registerTool(
        'source_list',
        {
          title: 'List Sources',
          description: 'List all configured data source subscriptions with their status.',
          inputSchema: z.object({}),
        },
        async () => {
          const result = await sourceListHandler();
          return this.limitResponse('source_list', result);
        },
      );

      server.registerTool(
        'source_add',
        {
          title: 'Add Source',
          description: 'Add a new data source subscription. The name should match a registered adapter. Supported types: github, news, model_vendor, ai-browser. Config structure varies by adapter type.',
          inputSchema: z.object({
            name: z.string().describe('Unique identifier for the source (e.g. "my-ai-source"). Must match a registered adapter name for the pipeline to use it.'),
            type: z.string().describe('Adapter type (e.g. "github", "news", "model_vendor", "ai-browser")'),
            config: z.record(z.unknown()).optional().describe('Adapter-specific configuration. For ai-browser: { url, waitForSelector? }. For CSS-based: { selectors: { title, link? } }. For github-api: { repos: ["owner/repo"] }.'),
            enabled: z.boolean().optional().describe('Whether the source is enabled (default: true)'),
          }),
        },
        async (args) => {
          const result = await sourceAddHandler(args as SourceAddParams);
          return this.limitResponse('source_add', result);
        },
      );

      server.registerTool(
        'source_update',
        {
          title: 'Update Source',
          description: 'Update an existing data source subscription. At least one of type, config, or enabled must be provided. Config is replaced entirely, not merged.',
          inputSchema: z.object({
            name: z.string().describe('Name of the source to update'),
            type: z.string().optional().describe('New adapter type'),
            config: z.record(z.unknown()).optional().describe('New adapter configuration (replaces existing)'),
            enabled: z.boolean().optional().describe('Enable or disable the source'),
          }),
        },
        async (args) => {
          const result = await sourceUpdateHandler(args as SourceUpdateParams);
          return this.limitResponse('source_update', result);
        },
      );

      server.registerTool(
        'source_remove',
        {
          title: 'Remove Source',
          description: 'Remove a data source subscription by name.',
          inputSchema: z.object({
            name: z.string().describe('Name of the source to remove'),
          }),
        },
        async (args) => {
          const result = await sourceRemoveHandler({ name: (args as { name: string }).name });
          return this.limitResponse('source_remove', result);
        },
      );
    }

    return server;
  }

  private setupRoutes(): void {
    this.app.get('/health', async (_req: Request, res: Response) => {
      try {
        const result = await this.healthChecker.check();
        res.status(200).json(result);
      } catch {
        res.status(200).json({
          status: 'degraded',
          components: { db: 'error', embedding: 'error' },
          uptime: process.uptime(),
        });
      }
    });

    this.app.post('/mcp', async (req: Request, res: Response) => {
      const body = req.body;

      if (!body || (typeof body === 'object' && Object.keys(body).length === 0 && !Array.isArray(body))) {
        res.status(400).json({
          jsonrpc: '2.0',
          error: { code: -32700, message: 'Parse error' },
          id: null,
        });
        return;
      }

      if (isInitializeRequest(body)) {
        // Create a NEW McpServer instance per session (not reused)
        const server = this.createMcpServer();
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
        });

        transport.onclose = () => {
          if (transport.sessionId) {
            this.sessions.delete(transport.sessionId);
            logger.info({ sessionId: transport.sessionId }, 'MCP session closed');
          }
        };

        await server.connect(transport);
        await transport.handleRequest(req, res, body);

        if (transport.sessionId) {
          this.sessions.set(transport.sessionId, { server, transport });
          logger.info({ sessionId: transport.sessionId }, 'MCP session created');
        }
        return;
      }

      const sessionId = req.headers['mcp-session-id'] as string | undefined;
      if (!sessionId || !this.sessions.has(sessionId)) {
        res.status(400).json({
          jsonrpc: '2.0',
          error: { code: -32600, message: 'Invalid or missing session ID' },
          id: null,
        });
        return;
      }

      const session = this.sessions.get(sessionId)!;
      await session.transport.handleRequest(req, res, body);
    });

    this.app.get('/mcp', async (req: Request, res: Response) => {
      const sessionId = req.headers['mcp-session-id'] as string | undefined;
      if (!sessionId) {
        res.status(400).json({
          jsonrpc: '2.0',
          error: { code: -32600, message: 'Invalid or missing session ID' },
          id: null,
        });
        return;
      }

      const session = this.sessions.get(sessionId);
      if (!session) {
        res.status(404).json({
          jsonrpc: '2.0',
          error: { code: -32600, message: 'Session not found' },
          id: null,
        });
        return;
      }

      await session.transport.handleRequest(req, res);
    });

    this.app.delete('/mcp', async (req: Request, res: Response) => {
      const sessionId = req.headers['mcp-session-id'] as string | undefined;
      if (!sessionId) {
        res.status(400).json({
          jsonrpc: '2.0',
          error: { code: -32600, message: 'Invalid or missing session ID' },
          id: null,
        });
        return;
      }

      const session = this.sessions.get(sessionId);
      if (!session) {
        res.status(404).json({
          jsonrpc: '2.0',
          error: { code: -32600, message: 'Session not found' },
          id: null,
        });
        return;
      }

      await session.transport.close();
      this.sessions.delete(sessionId);
      logger.info({ sessionId }, 'MCP session deleted');
      res.status(200).end();
    });
  }

  getApp(): Express {
    return this.app;
  }

  async start(): Promise<Server> {
    return new Promise((resolve, reject) => {
      this.httpServer = this.app.listen(this.port, () => {
        const addr = this.httpServer!.address();
        const boundPort = typeof addr === 'object' && addr ? addr.port : this.port;
        logger.info(`Starting server on port ${boundPort}`);
        logger.info(`PID: ${process.pid}`);
        logger.info('Server ready');
        resolve(this.httpServer!);
      });
      this.httpServer.on('error', reject);
    });
  }

  async stop(): Promise<void> {
    for (const [id, session] of this.sessions) {
      await session.transport.close();
    }
    this.sessions.clear();

    if (this.httpServer) {
      return new Promise((resolve, reject) => {
        this.httpServer!.close((err) => {
          this.httpServer = null;
          if (err) reject(err);
          else resolve();
        });
      });
    }
  }
}

export function createMcpServerSetup(config: McpServerSetupConfig): McpServerSetup {
  return new McpServerSetup(config);
}
