/**
 * Scenario 01: MCP Client Quickstart
 *
 * Demonstrates how an external AI Agent (like OpenClaw Agent) connects to Athena
 * via the Model Context Protocol (MCP) over HTTP SSE and invokes all 3 tools:
 * - search_context: Semantic search across collected data
 * - get_trending: GitHub trending repositories by weekly star growth
 * - get_news: Tech news and model vendor updates
 *
 * Prerequisites:
 * 1. Athena server running on localhost:3000 (npm run dev or npm start)
 * 2. Database populated with some data (run pipeline at least once)
 * 3. Environment variables configured (DATABASE_URL, DASHSCOPE_API_KEY)
 *
 * Run: npx tsx examples/scenarios/01-mcp-client-quickstart.ts
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const ATHENA_URL = process.env.ATHENA_URL || 'http://localhost:3000/mcp';

async function main() {
  console.log('=== Athena MCP Client Quickstart ===\n');

  // Step 1: Create MCP client with Streamable HTTP transport
  console.log('[Step 1] Connecting to Athena MCP server...');
  const client = new Client(
    { name: 'example-client', version: '1.0.0' },
    { capabilities: {} }
  );

  const transport = new StreamableHTTPClientTransport(new URL(ATHENA_URL));
  await client.connect(transport);
  console.log('Connected!\n');

  try {
    // Step 2: List available tools
    console.log('[Step 2] Listing available tools...');
    const toolsResponse = await client.listTools();
    console.log(`Found ${toolsResponse.tools.length} tools:`);
    for (const tool of toolsResponse.tools) {
      console.log(`  - ${tool.name}: ${tool.description}`);
    }
    console.log('');

    // Step 3: Call search_context tool (semantic search)
    console.log('[Step 3] Calling search_context tool...');
    const searchResult = await client.callTool({
      name: 'search_context',
      arguments: {
        query: 'AI coding assistant',
        limit: 5,
        offset: 0,
      },
    });
    console.log('search_context response:');
    const searchData = JSON.parse(searchResult.content[0].text);
    console.log(`  Total results: ${searchData.total}`);
    for (const item of searchData.results.slice(0, 3)) {
      console.log(`  - [${item.similarity.toFixed(2)}] ${item.title}`);
      console.log(`    Source: ${item.source} | URL: ${item.url}`);
    }
    console.log('');

    // Step 4: Call get_trending tool (GitHub trending repos)
    console.log('[Step 4] Calling get_trending tool...');
    const trendingResult = await client.callTool({
      name: 'get_trending',
      arguments: {
        limit: 5,
        offset: 0,
      },
    });
    console.log('get_trending response:');
    const trendingData = JSON.parse(trendingResult.content[0].text);
    console.log(`  Total repos: ${trendingData.total}`);
    for (const repo of trendingData.results.slice(0, 3)) {
      console.log(`  - ${repo.name} (${repo.stars} stars, +${repo.weeklyGrowth}/week)`);
      console.log(`    Topics: ${repo.topics.slice(0, 3).join(', ')}`);
    }
    console.log('');

    // Step 5: Call get_news tool (tech news)
    console.log('[Step 5] Calling get_news tool (all news)...');
    const newsResult = await client.callTool({
      name: 'get_news',
      arguments: {
        limit: 5,
        offset: 0,
      },
    });
    console.log('get_news response:');
    const newsData = JSON.parse(newsResult.content[0].text);
    console.log(`  Total items: ${newsData.total}`);
    for (const item of newsData.items.slice(0, 3)) {
      console.log(`  - [${item.source}] ${item.title}`);
      console.log(`    Date: ${item.date}`);
    }
    console.log('');

    // Step 6: Call get_news with filters (model updates only)
    console.log('[Step 6] Calling get_news tool (model updates from OpenAI)...');
    const modelUpdatesResult = await client.callTool({
      name: 'get_news',
      arguments: {
        type: 'model_updates',
        source: 'openai',
        limit: 3,
        offset: 0,
      },
    });
    console.log('get_news (filtered) response:');
    const modelData = JSON.parse(modelUpdatesResult.content[0].text);
    console.log(`  Total items: ${modelData.total}`);
    for (const item of modelData.items) {
      console.log(`  - ${item.title}`);
      console.log(`    URL: ${item.url}`);
    }
    console.log('');

    // Step 7: Error handling example
    console.log('[Step 7] Demonstrating error handling...');
    try {
      await client.callTool({
        name: 'get_news',
        arguments: {
          source: 'nonexistent_source',
          limit: 10,
        },
      });
    } catch (error: any) {
      console.log(`  Expected error caught: ${error.message}`);
    }
    console.log('');

    console.log('=== Quickstart complete! ===');
    console.log('Next steps:');
    console.log('  - Explore pagination with offset/limit parameters');
    console.log('  - Try different search queries for semantic search');
    console.log('  - Filter news by type: "news" or "model_updates"');
    console.log('  - Filter by source: "hackernews", "openai", "anthropic", etc.');

  } finally {
    // Step 8: Cleanup
    console.log('\n[Cleanup] Closing connection...');
    await client.close();
    console.log('Connection closed.');
  }
}

main().catch((error) => {
  console.error('Error:', error.message);
  console.error('\nTroubleshooting:');
  console.error('  1. Ensure Athena server is running: npm run dev');
  console.error('  2. Check ATHENA_URL environment variable (default: http://localhost:3000/mcp)');
  console.error('  3. Verify database has data: check contents table');
  process.exit(1);
});
