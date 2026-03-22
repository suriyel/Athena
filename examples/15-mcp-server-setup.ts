/**
 * Example 15: MCP Server setup (Express + SDK)
 *
 * Demonstrates starting the MCP server, initializing a session,
 * and interacting via the MCP Streamable HTTP transport.
 *
 * Usage: npx tsx examples/15-mcp-server-setup.ts
 *
 * Note: Requires DATABASE_URL in .env (for config module).
 */

import { createMcpServerSetup } from '../src/server/mcp-server-setup.js';

async function main() {
  // Create and start the MCP server on port 3000
  const setup = createMcpServerSetup({ port: 3000 });
  const server = await setup.start();
  const addr = server.address() as { port: number };

  console.log(`\nMCP Server running at http://127.0.0.1:${addr.port}/mcp`);

  // Send an MCP initialize request
  const initMessage = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-03-26',
      capabilities: {},
      clientInfo: { name: 'example-client', version: '1.0.0' },
    },
  };

  const initRes = await fetch(`http://127.0.0.1:${addr.port}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
    },
    body: JSON.stringify(initMessage),
  });

  console.log(`\nInitialize response status: ${initRes.status}`);
  const sessionId = initRes.headers.get('mcp-session-id');
  console.log(`Session ID: ${sessionId}`);

  const text = await initRes.text();
  console.log(`Response body (truncated): ${text.substring(0, 200)}...`);

  // Demonstrate invalid session handling
  const badRes = await fetch(`http://127.0.0.1:${addr.port}/mcp`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Accept': 'application/json, text/event-stream',
      'mcp-session-id': 'invalid-session-id',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
  });

  console.log(`\nInvalid session response status: ${badRes.status}`);
  const errorBody = await badRes.json();
  console.log(`Error response:`, JSON.stringify(errorBody, null, 2));

  // Clean up
  await setup.stop();
  console.log('\nServer stopped.');
}

main().catch(console.error);
