/**
 * Scenario 08: Response Size Management — Adaptive Query Workflow
 *
 * Demonstrates how an AI Agent consuming Athena via MCP can detect and
 * adapt to response size limiting. Shows the complete workflow:
 *
 * 1. Agent calls get_news with a large limit
 * 2. Response exceeds MAX_RESPONSE_TOKENS and gets truncated/summarized
 * 3. Agent detects metadata (_truncated, _summarized) in the response
 * 4. Agent adjusts query parameters and retries with a smaller limit
 * 5. Agent retrieves remaining items via pagination
 *
 * This scenario is critical for AI Code Agents that need to handle
 * Athena responses programmatically without losing data.
 *
 * Prerequisites:
 * 1. Athena server running on localhost:3000 (npm run dev or npm start)
 * 2. Database populated with news data (pipeline has run multiple times)
 * 3. Environment: DATABASE_URL, DASHSCOPE_API_KEY configured
 * 4. Optional: MINIMAX_API_KEY for AI summarization (falls back to truncation)
 * 5. MAX_RESPONSE_TOKENS set to a value (default: 4000) or 0 for unlimited
 *
 * Use case: AI Agent handling large result sets from Athena MCP tools
 *
 * Run: npx tsx examples/scenarios/08-response-size-management.ts
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const ATHENA_URL = process.env.ATHENA_URL || 'http://localhost:3000/mcp';

/**
 * Represents a news response that may or may not have been size-limited.
 */
interface NewsItem {
  title: string;
  url: string;
  source: string;
  summary: string | null;
  date: string;
  tags: string[];
}

interface SizeLimitedResponse {
  items: NewsItem[];
  total: number;
  // Size-limiting metadata (present only when the response was reduced)
  _summarized?: boolean;
  _truncated?: boolean;
  _fallback?: 'truncation';
  originalTokenEstimate?: number;
  summarizedTokenEstimate?: number;
  itemsRemoved?: number;
}

/**
 * Prints a summary of the response, including any size-limiting metadata.
 */
function logResponse(label: string, data: SizeLimitedResponse): void {
  console.log(`[${label}]`);
  console.log(`  Items returned: ${data.items.length} / ${data.total} total`);

  if (data._summarized) {
    console.log(`  ** Response was AI-summarized **`);
    console.log(`     Original tokens: ~${data.originalTokenEstimate}`);
    console.log(`     Summarized tokens: ~${data.summarizedTokenEstimate}`);
    console.log(`     Items removed by summarizer: ${data.itemsRemoved}`);
  }

  if (data._truncated) {
    console.log(`  ** Response was truncated (fallback) **`);
    console.log(`     Fallback method: ${data._fallback}`);
  }

  // Show first few items
  for (const [i, item] of data.items.slice(0, 3).entries()) {
    console.log(`  ${i + 1}. [${item.source}] ${item.title}`);
  }
  if (data.items.length > 3) {
    console.log(`  ... and ${data.items.length - 3} more`);
  }
}

async function main() {
  console.log('=== Response Size Management Scenario ===\n');

  // Step 1: Connect to Athena MCP server
  console.log('[Step 1] Connecting to Athena...\n');
  const client = new Client(
    { name: 'size-aware-client', version: '1.0.0' },
    { capabilities: {} }
  );

  const transport = new StreamableHTTPClientTransport(new URL(ATHENA_URL));
  await client.connect(transport);
  console.log('Connected.\n');

  try {
    // Step 2: Aggressive initial query — ask for 100 news items
    console.log('[Step 2] Requesting 100 news items (may exceed token limit)...\n');
    const bigResult = await client.callTool({
      name: 'get_news',
      arguments: { limit: 100, offset: 0 },
    });

    const bigData: SizeLimitedResponse = JSON.parse(bigResult.content[0].text);
    logResponse('Initial request (limit=100)', bigData);

    const wasReduced = Boolean(bigData._summarized || bigData._truncated);
    console.log(`\n  Response was size-limited: ${wasReduced}`);

    // Step 3: Adaptive retry — if the response was reduced, query in smaller pages
    if (wasReduced) {
      console.log('\n[Step 3] Response was reduced. Adapting strategy...\n');

      // Calculate a safe page size based on how many items survived
      const safeLimit = Math.max(1, bigData.items.length);
      console.log(`  Adaptive page size: ${safeLimit} items per request`);

      // Retrieve remaining items using pagination
      let offset = bigData.items.length;
      let allItems: NewsItem[] = [...bigData.items];
      let page = 1;

      while (offset < bigData.total) {
        const pageResult = await client.callTool({
          name: 'get_news',
          arguments: { limit: safeLimit, offset },
        });
        const pageData: SizeLimitedResponse = JSON.parse(pageResult.content[0].text);

        console.log(`  Page ${page}: offset=${offset}, items=${pageData.items.length}` +
          (pageData._summarized ? ' [summarized]' : '') +
          (pageData._truncated ? ' [truncated]' : ''));

        allItems = allItems.concat(pageData.items);
        offset += pageData.items.length;

        // Safety: if a page returns 0 items despite total being higher, break
        if (pageData.items.length === 0) break;
        // Safety: avoid infinite loops
        page++;
        if (page > 50) {
          console.log('  (stopping after 50 pages to avoid runaway pagination)');
          break;
        }
      }

      console.log(`\n  Total items recovered via pagination: ${allItems.length} / ${bigData.total}`);
    } else {
      console.log('\n[Step 3] Response was within limits. No adaptation needed.\n');
    }

    // Step 4: Demonstrate different response sizes for model_updates
    console.log('[Step 4] Testing response size with model_updates...\n');
    const modelResult = await client.callTool({
      name: 'get_news',
      arguments: { type: 'model_updates', limit: 20, offset: 0 },
    });
    const modelData: SizeLimitedResponse = JSON.parse(modelResult.content[0].text);
    logResponse('Model updates (limit=20)', modelData);

    // Step 5: Show how to detect and handle truncation specifically
    console.log('\n[Step 5] Size-limiting detection pattern for AI Agents...\n');
    console.log('  Pattern for AI Agents consuming Athena:');
    console.log('');
    console.log('  const data = JSON.parse(response.content[0].text);');
    console.log('  if (data._summarized) {');
    console.log('    // AI reduced the response. Original had ~data.originalTokenEstimate tokens.');
    console.log('    // data.itemsRemoved items were compressed or removed.');
    console.log('    // Consider paginating with smaller limit to recover all data.');
    console.log('  }');
    console.log('  if (data._truncated) {');
    console.log('    // Summarization failed; field-level truncation was used instead.');
    console.log('    // Summary fields capped at 100 chars, descriptions at 50 chars.');
    console.log('    // Items removed from the end to fit token budget.');
    console.log('    // Use pagination to retrieve remaining items.');
    console.log('  }');

    // Step 6: Environment variable reference
    console.log('\n[Step 6] Configuration reference...\n');
    console.log('  Environment variables controlling response size:');
    console.log('    MAX_RESPONSE_TOKENS=<number>  (default: 4000, 0 = unlimited)');
    console.log('    MINIMAX_API_KEY=<key>         (enables AI summarization)');
    console.log('');
    console.log('  When MINIMAX_API_KEY is not set, oversized responses');
    console.log('  always fall back to truncation (no AI summarization).');

    console.log('\n=== Response Size Management Scenario Complete ===');
    console.log('\nKey takeaways:');
    console.log('  - Check for _summarized or _truncated metadata in every response');
    console.log('  - When detected, reduce limit and paginate to recover all items');
    console.log('  - Set MAX_RESPONSE_TOKENS=0 to disable limiting entirely');
    console.log('  - Configure MINIMAX_API_KEY for higher-quality compression');

  } finally {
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
  console.error('  3. Verify database has data: run pipeline at least once');
  console.error('  4. Set MINIMAX_API_KEY for AI summarization support');
  process.exit(1);
});
