/**
 * Scenario 02: Semantic Search Deep Dive
 *
 * Demonstrates advanced usage of the search_context MCP tool for deep research
 * scenarios. Shows how to perform multi-step queries, pagination, and result
 * analysis using semantic similarity.
 *
 * Prerequisites:
 * 1. Athena server running on localhost:3000
 * 2. Database populated with diverse content (run pipeline multiple times)
 * 3. DASHSCOPE_API_KEY configured for embedding generation
 *
 * Use case: AI Agent performing deep research on a topic
 *
 * Run: npx tsx examples/scenarios/02-semantic-search-deep-dive.ts
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const ATHENA_URL = process.env.ATHENA_URL || 'http://localhost:3000/mcp';

interface SearchResult {
  results: Array<{
    title: string;
    url: string;
    source: string;
    summary: string | null;
    date: string;
    category: string | null;
    tags: string[] | null;
    similarity: number;
  }>;
  total: number;
}

async function main() {
  console.log('=== Semantic Search Deep Dive ===\n');

  const client = new Client(
    { name: 'research-client', version: '1.0.0' },
    { capabilities: {} }
  );

  const transport = new StreamableHTTPClientTransport(new URL(ATHENA_URL));
  await client.connect(transport);

  try {
    // Scenario 2.1: Initial broad search
    console.log('[Scenario 2.1] Broad search: "machine learning frameworks"');
    const broadSearch = await callSearch(client, 'machine learning frameworks', 10, 0);
    console.log(`Found ${broadSearch.total} results`);
    displayTopResults(broadSearch, 3);
    console.log('');

    // Scenario 2.2: Narrow down with specific query
    console.log('[Scenario 2.2] Narrowed search: "PyTorch vs TensorFlow performance"');
    const narrowSearch = await callSearch(client, 'PyTorch vs TensorFlow performance', 10, 0);
    console.log(`Found ${narrowSearch.total} results`);
    displayTopResults(narrowSearch, 3);
    console.log('');

    // Scenario 2.3: Cross-reference with related topic
    console.log('[Scenario 2.3] Cross-reference: "transformer architectures 2024"');
    const crossRef = await callSearch(client, 'transformer architectures 2024', 10, 0);
    console.log(`Found ${crossRef.total} results`);
    displayTopResults(crossRef, 3);
    console.log('');

    // Scenario 2.4: Pagination example
    console.log('[Scenario 2.4] Paginated results for "AI agents"');
    const page1 = await callSearch(client, 'AI agents', 5, 0);
    console.log(`Page 1: ${page1.results.length} items (total: ${page1.total})`);

    if (page1.total > 5) {
      const page2 = await callSearch(client, 'AI agents', 5, 5);
      console.log(`Page 2: ${page2.results.length} items`);
      console.log('  Sample from page 2:');
      console.log(`    - ${page2.results[0].title} (sim: ${page2.results[0].similarity.toFixed(2)})`);
    }
    console.log('');

    // Scenario 2.5: Analyze result diversity
    console.log('[Scenario 2.5] Analyzing source diversity');
    const diversitySearch = await callSearch(client, 'large language models', 20, 0);
    const sourceCounts = new Map<string, number>();
    for (const result of diversitySearch.results) {
      sourceCounts.set(result.source, (sourceCounts.get(result.source) || 0) + 1);
    }
    console.log('Sources represented:');
    for (const [source, count] of Array.from(sourceCounts.entries()).sort((a, b) => b[1] - a[1])) {
      console.log(`  - ${source}: ${count} results`);
    }
    console.log('');

    // Scenario 2.6: Similarity threshold filtering
    console.log('[Scenario 2.6] High-relevance results only (similarity > 0.85)');
    const highRelevance = diversitySearch.results.filter(r => r.similarity > 0.85);
    console.log(`Found ${highRelevance.length} high-relevance results out of ${diversitySearch.results.length}`);
    for (const result of highRelevance.slice(0, 3)) {
      console.log(`  - [${result.similarity.toFixed(3)}] ${result.title}`);
    }
    console.log('');

    // Scenario 2.7: Extract and analyze tags
    console.log('[Scenario 2.7] Common tags in results');
    const tagCounts = new Map<string, number>();
    for (const result of diversitySearch.results) {
      if (result.tags) {
        for (const tag of result.tags) {
          tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
        }
      }
    }
    const topTags = Array.from(tagCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);
    console.log('Top 10 tags:');
    for (const [tag, count] of topTags) {
      console.log(`  - ${tag}: ${count}`);
    }
    console.log('');

    // Scenario 2.8: Empty result handling
    console.log('[Scenario 2.8] Handling no results');
    const noResults = await callSearch(client, 'xyznonexistent12345abcdef67890', 10, 0);
    if (noResults.total === 0) {
      console.log('No results found (expected for nonsense query)');
      console.log('Agent can suggest: "Try different keywords or broaden your search"');
    }
    console.log('');

    console.log('=== Semantic Search Deep Dive Complete ===');
    console.log('Key takeaways:');
    console.log('  - Start with broad queries, then narrow down');
    console.log('  - Use pagination for large result sets');
    console.log('  - Filter by similarity threshold for high-relevance results');
    console.log('  - Analyze source diversity and tags for comprehensive research');
    console.log('  - Always handle empty results gracefully');

  } finally {
    await client.close();
  }
}

async function callSearch(
  client: Client,
  query: string,
  limit: number,
  offset: number
): Promise<SearchResult> {
  const result = await client.callTool({
    name: 'search_context',
    arguments: { query, limit, offset },
  });
  return JSON.parse(result.content[0].text);
}

function displayTopResults(searchResult: SearchResult, count: number) {
  for (const result of searchResult.results.slice(0, count)) {
    console.log(`  - [${result.similarity.toFixed(2)}] ${result.title}`);
    console.log(`    Source: ${result.source} | Date: ${result.date}`);
    if (result.summary) {
      const preview = result.summary.length > 100
        ? result.summary.substring(0, 100) + '...'
        : result.summary;
      console.log(`    Summary: ${preview}`);
    }
  }
}

main().catch((error) => {
  console.error('Error:', error.message);
  process.exit(1);
});
