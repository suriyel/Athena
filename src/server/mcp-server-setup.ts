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
import type { SourceAdapterRegistry } from '../adapters/source-adapter-registry.js';
import {
  createGetNewsHandler,
  createGetTrendingHandler,
  type GetNewsParams,
  type GetTrendingParams,
} from './mcp-tools.js';

interface McpSession {
  server: McpServer;
  transport: StreamableHTTPServerTransport;
}

export interface McpServerSetupConfig {
  port: number;
  healthChecker?: HealthChecker;
  queryService: QueryService;
  adapterRegistry: SourceAdapterRegistry;
}

export class McpServerSetup {
  private app: Express;
  private sessions: Map<string, McpSession>;
  private httpServer: Server | null = null;
  private port: number;
  private healthChecker: HealthChecker;
  private queryService: QueryService;
  private adapterRegistry: SourceAdapterRegistry;

  constructor(config: McpServerSetupConfig) {
    this.port = config.port;
    this.sessions = new Map();
    this.queryService = config.queryService;
    this.adapterRegistry = config.adapterRegistry;

    // Use plain Express app instead of createMcpExpressApp()
    this.app = express();
    this.app.use(express.json());

    this.healthChecker = config.healthChecker ?? new HealthChecker(
      new pg.Pool({ connectionString: process.env.DATABASE_URL ?? '' }),
      logger,
    );

    this.setupRoutes();
  }

  private createMcpServer(): McpServer {
    const server = new McpServer(
      { name: 'athena', version: '1.0.0' },
      { capabilities: { tools: {} } },
    );

    // Get valid sources and types from adapter registry
    const validSources = this.adapterRegistry.getValidSources();
    const validTypes = this.adapterRegistry.getValidTypes();

    // Create handlers
    const getNewsHandler = createGetNewsHandler(this.queryService, validSources, validTypes);
    const getTrendingHandler = createGetTrendingHandler(this.queryService);

    // Register get_news tool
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
        return getNewsHandler(args as GetNewsParams);
      },
    );

    // Register get_trending tool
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
        return getTrendingHandler(args as GetTrendingParams);
      },
    );

    // Register ping tool
    server.registerTool(
      'ping',
      {
        title: 'Ping',
        description: 'Health check — returns pong if the server is alive.',
        inputSchema: z.object({}),
      },
      async () => {
        return { content: [{ type: 'text', text: 'pong' }] };
      },
    );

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
