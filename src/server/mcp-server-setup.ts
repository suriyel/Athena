import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import pg from 'pg';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import type { Express, Request, Response } from 'express';
import { logger } from '../logger/index.js';
import { HealthChecker } from './health-checker.js';

export interface McpServerSetupConfig {
  port: number;
  healthChecker?: HealthChecker;
}

export class McpServerSetup {
  private app: Express;
  private mcpServer: McpServer;
  private transports: Map<string, StreamableHTTPServerTransport>;
  private httpServer: Server | null = null;
  private port: number;
  private healthChecker: HealthChecker;

  constructor(config: McpServerSetupConfig) {
    this.port = config.port;
    this.transports = new Map();

    this.app = createMcpExpressApp();
    this.mcpServer = new McpServer(
      { name: 'athena', version: '1.0.0' },
      { capabilities: { tools: {} } },
    );

    this.healthChecker = config.healthChecker ?? new HealthChecker(
      new pg.Pool({ connectionString: process.env.DATABASE_URL ?? '' }),
      logger,
    );

    this.setupRoutes();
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
        const transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
        });

        transport.onclose = () => {
          if (transport.sessionId) {
            this.transports.delete(transport.sessionId);
            logger.info({ sessionId: transport.sessionId }, 'MCP session closed');
          }
        };

        await this.mcpServer.connect(transport);
        await transport.handleRequest(req, res, body);

        if (transport.sessionId) {
          this.transports.set(transport.sessionId, transport);
          logger.info({ sessionId: transport.sessionId }, 'MCP session created');
        }
        return;
      }

      const sessionId = req.headers['mcp-session-id'] as string | undefined;
      if (!sessionId || !this.transports.has(sessionId)) {
        res.status(400).json({
          jsonrpc: '2.0',
          error: { code: -32600, message: 'Invalid or missing session ID' },
          id: null,
        });
        return;
      }

      const transport = this.transports.get(sessionId)!;
      await transport.handleRequest(req, res, body);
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

      const transport = this.transports.get(sessionId);
      if (!transport) {
        res.status(404).json({
          jsonrpc: '2.0',
          error: { code: -32600, message: 'Session not found' },
          id: null,
        });
        return;
      }

      await transport.handleRequest(req, res);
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

      const transport = this.transports.get(sessionId);
      if (!transport) {
        res.status(404).json({
          jsonrpc: '2.0',
          error: { code: -32600, message: 'Session not found' },
          id: null,
        });
        return;
      }

      await transport.close();
      this.transports.delete(sessionId);
      logger.info({ sessionId }, 'MCP session deleted');
      res.status(200).end();
    });
  }

  getApp(): Express {
    return this.app;
  }

  getMcpServer(): McpServer {
    return this.mcpServer;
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
    for (const [id, transport] of this.transports) {
      await transport.close();
    }
    this.transports.clear();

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
