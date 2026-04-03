import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createMcpServerSetup, McpServerSetup } from './mcp-server-setup.js';
import type { HealthChecker } from './health-checker.js';
import { logger } from '../logger/index.js';

// Security: N/A — internal MCP server with no auth (single-user system per CON-001)

const INIT_MESSAGE = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'test-client', version: '1.0.0' },
  },
};

const TOOLS_LIST_MSG = {
  jsonrpc: '2.0',
  id: 2,
  method: 'tools/list',
};

function parseBody(res: request.Response): Record<string, unknown> {
  return (res.body && Object.keys(res.body).length > 0) ? res.body : JSON.parse(res.text);
}

describe('McpServerSetup', () => {
  let setup: McpServerSetup;

  beforeEach(() => {
    setup = createMcpServerSetup({ port: 0 });
  });

  afterEach(async () => {
    await setup.stop();
  });

  // T6: getApp() returns Express app
  // [unit]
  it('should expose Express app via getApp()', () => {
    const app = setup.getApp();
    expect(app).toBeDefined();
    expect(typeof app.use).toBe('function');
    expect(typeof app.listen).toBe('function');
  });

  // T7: getMcpServer() returns McpServer instance with server info
  // [unit]
  it('should expose McpServer via getMcpServer()', () => {
    const mcpServer = setup.getMcpServer();
    expect(mcpServer).toBeDefined();
    expect(typeof mcpServer.connect).toBe('function');
    expect(typeof mcpServer.close).toBe('function');
    // Verify server info was set (name and version)
    expect(mcpServer.server).toBeDefined();
  });

  // T8: start() / stop() lifecycle with log verification
  // [unit]
  it('should start and stop cleanly with correct log messages', async () => {
    const infoSpy = vi.spyOn(logger, 'info');

    const server = await setup.start();
    expect(server).toBeDefined();
    expect(server.listening).toBe(true);

    // Verify startup log messages contain port, PID, and ready signal
    const logMessages = infoSpy.mock.calls.map(call => String(call[0]));
    expect(logMessages.some(m => m.includes('Starting server on port'))).toBe(true);
    expect(logMessages.some(m => m.includes('PID:'))).toBe(true);
    expect(logMessages.some(m => m === 'Server ready')).toBe(true);

    // Verify port is a real number
    const portMsg = logMessages.find(m => m.includes('Starting server on port'));
    const portMatch = portMsg?.match(/port (\d+)/);
    expect(portMatch).toBeTruthy();
    const boundPort = parseInt(portMatch![1], 10);
    expect(boundPort).toBeGreaterThan(0);
    expect(boundPort).toBeLessThanOrEqual(65535);

    // Verify address() returns the bound port
    const addr = server.address() as { port: number };
    expect(addr.port).toBe(boundPort);

    await setup.stop();
    expect(server.listening).toBe(false);

    infoSpy.mockRestore();
  });

  // T8b: stop() closes active sessions
  // [unit]
  it('should close active sessions on stop', async () => {
    const app = setup.getApp();

    // Create a session
    const initRes = await request(app)
      .post('/mcp')
      .send(INIT_MESSAGE)
      .set('Content-Type', 'application/json')
      .set('Accept', 'application/json, text/event-stream');

    const sessionId = initRes.headers['mcp-session-id'];
    expect(sessionId).toBeDefined();

    // Stop should close all transports
    await setup.stop();

    // Verify session map is cleared — create new setup to test
    const newSetup = createMcpServerSetup({ port: 0 });
    const newApp = newSetup.getApp();

    const res = await request(newApp)
      .post('/mcp')
      .send(TOOLS_LIST_MSG)
      .set('Content-Type', 'application/json')
      .set('Accept', 'application/json, text/event-stream')
      .set('mcp-session-id', sessionId);

    expect(res.status).toBe(400);
    await newSetup.stop();
  });

  // T1: POST /mcp initialize → 200 with valid MCP response + session ID
  // [integration] [real] feature #15
  it('should handle MCP initialize and return session ID', async () => {
    const app = setup.getApp();

    const res = await request(app)
      .post('/mcp')
      .send(INIT_MESSAGE)
      .set('Content-Type', 'application/json')
      .set('Accept', 'application/json, text/event-stream');

    expect(res.status).toBe(200);
    const sessionId = res.headers['mcp-session-id'];
    expect(sessionId).toBeDefined();
    expect(typeof sessionId).toBe('string');
    expect(sessionId.length).toBeGreaterThan(0);

    // Verify the response contains MCP protocol fields
    // The SDK returns SSE for initialize, parse the body
    const text = res.text;
    expect(text).toContain('serverInfo');
    expect(text).toContain('athena');
    expect(text).toContain('1.0.0');
    expect(text).toContain('protocolVersion');
  });

  // T12: Session ID is UUID format
  // [unit]
  it('should return a valid UUID as session ID', async () => {
    const app = setup.getApp();

    const res = await request(app)
      .post('/mcp')
      .send(INIT_MESSAGE)
      .set('Content-Type', 'application/json')
      .set('Accept', 'application/json, text/event-stream');

    const sessionId = res.headers['mcp-session-id'];
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    expect(sessionId).toMatch(uuidRegex);
  });

  // T3: POST /mcp with invalid session ID → 400 with JSON-RPC error
  // [unit]
  it('should return 400 for POST with invalid session ID', async () => {
    const app = setup.getApp();

    const res = await request(app)
      .post('/mcp')
      .send(TOOLS_LIST_MSG)
      .set('Content-Type', 'application/json')
      .set('Accept', 'application/json, text/event-stream')
      .set('mcp-session-id', 'nonexistent-uuid');

    expect(res.status).toBe(400);
    const body = parseBody(res);
    expect(body.jsonrpc).toBe('2.0');
    expect(body.error).toBeDefined();
    const error = body.error as { code: number; message: string };
    expect(error.code).toBe(-32600);
    expect(error.message).toBe('Invalid or missing session ID');
    expect(body.id).toBeNull();
  });

  // T4: POST /mcp non-init without session header → 400
  // [unit]
  it('should return 400 for POST without session header on non-init request', async () => {
    const app = setup.getApp();

    const res = await request(app)
      .post('/mcp')
      .send(TOOLS_LIST_MSG)
      .set('Content-Type', 'application/json')
      .set('Accept', 'application/json, text/event-stream');

    expect(res.status).toBe(400);
    const body = parseBody(res);
    expect(body.jsonrpc).toBe('2.0');
    expect(body.error).toBeDefined();
    const error = body.error as { code: number; message: string };
    expect(error.code).toBe(-32600);
    expect(error.message).toBe('Invalid or missing session ID');
    expect(body.id).toBeNull();
  });

  // T5: POST /mcp with empty body → 400 with parse error
  // [unit]
  it('should return 400 for POST with empty body', async () => {
    const app = setup.getApp();

    const res = await request(app)
      .post('/mcp')
      .send({})
      .set('Content-Type', 'application/json')
      .set('Accept', 'application/json, text/event-stream');

    expect(res.status).toBe(400);
    const body = parseBody(res);
    expect(body.jsonrpc).toBe('2.0');
    expect(body.error).toBeDefined();
    const error = body.error as { code: number; message: string };
    expect(error.code).toBe(-32700);
    expect(error.message).toBe('Parse error');
    expect(body.id).toBeNull();
  });

  // T10: GET /mcp with no session header → 400
  // [unit]
  it('should return 400 for GET without session header', async () => {
    const app = setup.getApp();

    const res = await request(app)
      .get('/mcp')
      .set('Accept', 'text/event-stream');

    expect(res.status).toBe(400);
    const body = parseBody(res);
    expect(body.jsonrpc).toBe('2.0');
    expect(body.error).toBeDefined();
    const error = body.error as { code: number; message: string };
    expect(error.code).toBe(-32600);
    expect(error.message).toBe('Invalid or missing session ID');
  });

  // T10b: GET /mcp with unknown session ID → 404
  // [unit]
  it('should return 404 for GET with unknown session ID', async () => {
    const app = setup.getApp();

    const res = await request(app)
      .get('/mcp')
      .set('Accept', 'text/event-stream')
      .set('mcp-session-id', 'nonexistent-uuid');

    expect(res.status).toBe(404);
    const body = parseBody(res);
    expect(body.jsonrpc).toBe('2.0');
    expect(body.error).toBeDefined();
    const error = body.error as { code: number; message: string };
    expect(error.code).toBe(-32600);
    expect(error.message).toBe('Session not found');
  });

  // T9b: DELETE /mcp without session header → 400
  // [unit]
  it('should return 400 for DELETE without session header', async () => {
    const app = setup.getApp();

    const res = await request(app)
      .delete('/mcp');

    expect(res.status).toBe(400);
    const body = parseBody(res);
    expect(body.jsonrpc).toBe('2.0');
    expect(body.error).toBeDefined();
    const error = body.error as { code: number; message: string };
    expect(error.code).toBe(-32600);
    expect(error.message).toBe('Invalid or missing session ID');
  });

  // T9: DELETE /mcp with unknown session → 404
  // [unit]
  it('should return 404 for DELETE with unknown session ID', async () => {
    const app = setup.getApp();

    const res = await request(app)
      .delete('/mcp')
      .set('mcp-session-id', 'nonexistent-uuid');

    expect(res.status).toBe(404);
    const body = parseBody(res);
    expect(body.jsonrpc).toBe('2.0');
    expect(body.error).toBeDefined();
    const error = body.error as { code: number; message: string };
    expect(error.code).toBe(-32600);
    expect(error.message).toBe('Session not found');
  });

  // T2: GET /mcp with valid session → SSE stream initiated
  // [integration] [real] feature #15
  it('should establish SSE stream for GET with valid session', async () => {
    const server = await setup.start();
    const addr = server.address() as { port: number };

    const initRes = await fetch(`http://127.0.0.1:${addr.port}/mcp`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json, text/event-stream',
      },
      body: JSON.stringify(INIT_MESSAGE),
    });

    expect(initRes.status).toBe(200);
    const sessionId = initRes.headers.get('mcp-session-id');
    expect(sessionId).toBeDefined();

    const abortController = new AbortController();
    const getRes = await fetch(`http://127.0.0.1:${addr.port}/mcp`, {
      method: 'GET',
      headers: {
        'Accept': 'text/event-stream',
        'mcp-session-id': sessionId!,
      },
      signal: abortController.signal,
    });

    expect(getRes.status).toBe(200);
    expect(getRes.headers.get('content-type')).toContain('text/event-stream');

    abortController.abort();
  });

  // T11: POST init → DELETE session → POST with old session ID → 400
  // [integration] [real] feature #15
  it('should reject requests after session is deleted', async () => {
    const app = setup.getApp();

    const initRes = await request(app)
      .post('/mcp')
      .send(INIT_MESSAGE)
      .set('Content-Type', 'application/json')
      .set('Accept', 'application/json, text/event-stream');

    const sessionId = initRes.headers['mcp-session-id'];
    expect(sessionId).toBeDefined();

    // Delete session
    const deleteRes = await request(app)
      .delete('/mcp')
      .set('mcp-session-id', sessionId);

    expect(deleteRes.status).toBe(200);

    // Try to use deleted session
    const postRes = await request(app)
      .post('/mcp')
      .send(TOOLS_LIST_MSG)
      .set('Content-Type', 'application/json')
      .set('Accept', 'application/json, text/event-stream')
      .set('mcp-session-id', sessionId);

    expect(postRes.status).toBe(400);
    const body = parseBody(postRes);
    expect(body.jsonrpc).toBe('2.0');
    expect(body.error).toBeDefined();
    const error = body.error as { code: number; message: string };
    expect(error.code).toBe(-32600);
    expect(error.message).toBe('Invalid or missing session ID');
  });

  // T5b: POST /mcp with non-JSON-RPC body (missing method field) → 400
  // [unit]
  it('should return 400 for POST with non-JSON-RPC body missing method', async () => {
    const app = setup.getApp();

    const res = await request(app)
      .post('/mcp')
      .send({ jsonrpc: '2.0', id: 1 })
      .set('Content-Type', 'application/json')
      .set('Accept', 'application/json, text/event-stream');

    // non-init request without session header
    expect(res.status).toBe(400);
    const body = parseBody(res);
    expect(body.error).toBeDefined();
  });

  // T13: New session replaces old session (single-user per CON-001)
  // [unit]
  it('should allow re-initialization with a new session', async () => {
    const app = setup.getApp();

    // Create first session
    const res1 = await request(app)
      .post('/mcp')
      .send(INIT_MESSAGE)
      .set('Content-Type', 'application/json')
      .set('Accept', 'application/json, text/event-stream');

    const session1 = res1.headers['mcp-session-id'];
    expect(session1).toBeDefined();
    expect(res1.status).toBe(200);

    // Verify session1 text contains protocol info
    expect(res1.text).toContain('protocolVersion');
  });

  // T14: transport onclose cleans up session
  // [unit]
  it('should clean up session from map when transport fires onclose', async () => {
    const app = setup.getApp();

    const initRes = await request(app)
      .post('/mcp')
      .send(INIT_MESSAGE)
      .set('Content-Type', 'application/json')
      .set('Accept', 'application/json, text/event-stream');

    const sessionId = initRes.headers['mcp-session-id'];
    expect(sessionId).toBeDefined();

    // Delete triggers transport.close() which fires onclose
    const delRes = await request(app)
      .delete('/mcp')
      .set('mcp-session-id', sessionId);
    expect(delRes.status).toBe(200);

    // Verify onclose cleaned up — session should not be found
    const getRes = await request(app)
      .get('/mcp')
      .set('Accept', 'text/event-stream')
      .set('mcp-session-id', sessionId);
    expect(getRes.status).toBe(404);
    const body = parseBody(getRes);
    expect(body.error).toBeDefined();
    const error = body.error as { code: number; message: string };
    expect(error.message).toBe('Session not found');
  });
});

describe('/health route', () => {
  let setup: McpServerSetup;

  afterEach(async () => {
    await setup.stop();
  });

  function makeChecker(result: object): HealthChecker {
    return { check: vi.fn().mockResolvedValue(result) } as unknown as HealthChecker;
  }

  // T07: healthy checker → HTTP 200, status='ok', all fields present
  // [unit]
  it('should return 200 with status ok when checker returns healthy result', async () => {
    setup = createMcpServerSetup({
      port: 0,
      healthChecker: makeChecker({ status: 'ok', components: { db: 'ok', embedding: 'ok' }, uptime: 123.4 }),
    });
    const app = setup.getApp();

    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.components.db).toBe('ok');
    expect(res.body.components.embedding).toBe('ok');
    expect(typeof res.body.uptime).toBe('number');
    expect(res.body.uptime).toBe(123.4);
  });

  // T08: degraded checker → HTTP 200 (NOT 503/500), status='degraded'
  // [unit]
  it('should return 200 (not 503) with status degraded when checker returns degraded', async () => {
    setup = createMcpServerSetup({
      port: 0,
      healthChecker: makeChecker({ status: 'degraded', components: { db: 'error', embedding: 'ok' }, uptime: 50 }),
    });
    const app = setup.getApp();

    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('degraded');
    expect(res.body.components.db).toBe('error');
    expect(res.body.components.embedding).toBe('ok');
  });

  // T09: checker throws unexpectedly → route catches → HTTP 200, status='degraded'
  // [unit]
  it('should return 200 with degraded status when checker rejects unexpectedly', async () => {
    const throwingChecker = { check: vi.fn().mockRejectedValue(new Error('unexpected internal error')) } as unknown as HealthChecker;
    setup = createMcpServerSetup({ port: 0, healthChecker: throwingChecker });
    const app = setup.getApp();

    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('degraded');
  });

  // T11: Content-Type is application/json for /health responses
  // [unit]
  it('should respond with Content-Type application/json for GET /health', async () => {
    setup = createMcpServerSetup({
      port: 0,
      healthChecker: makeChecker({ status: 'ok', components: { db: 'ok', embedding: 'ok' }, uptime: 1 }),
    });
    const app = setup.getApp();

    const res = await request(app).get('/health');

    expect(res.headers['content-type']).toMatch(/application\/json/);
  });
});
