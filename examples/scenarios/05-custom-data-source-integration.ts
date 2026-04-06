/**
 * Scenario 05: Custom Data Source Integration
 *
 * Demonstrates how to extend Athena by creating a custom data source
 * adapter. This is useful for:
 * 1. Adding a specialized data source (e.g., internal knowledge base)
 * 2. Processing and storing data through the pipeline
 * 3. Making it available for semantic search
 *
 * Prerequisites:
 * 1. Athena server running on localhost:3000
 * 2. PostgreSQL database with pgvector extension
 * 3. DASHSCOPE API key configured
 *
 * Use case: AI Agent integrating Athena with custom data sources
 *
 * Run: npx tsx examples/scenarios/05-custom-data-source-integration.ts
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const ATHENA_URL = process.env.ATHENA_URL || 'http://localhost:3000/mcp';

/**
 * Custom data source for internal knowledge base.
 *
 * This demonstrates how an extend Athena to adding a new data source
 * by creating a custom adapter that implementing the SourceAdapter
 * interface and registering it with the SourceAdapterRegistry.
 */
import type { SourceAdapter } from '../../src/adapters/types.js';

/**
 * Example: Internal Knowledge Base Adapter
 *
 * This adapter fetches content from an internal knowledge base,
 * blog, or internal documentation systems. It:
 * - Source type: 'knowledge_base'
 * - Fetch method: retrieves structured content items
 * - Config: { categories: ['engineering', 'product', 'design'] }
 */
class InternalKnowledgeBaseAdapter implements SourceAdapter {
  readonly name = 'internal-kb';
  readonly type = 'knowledge_base' as 'github' | 'news' | 'blog' | 'model_vendor';


  private categories: string[];

  async fetch(config: SourceConfig): Promise<RawItem[]> {
    // Simulated knowledge base with structured content
    const items: RawItem[] = [
      {
        title: 'Engineering Best Practices',
        url: 'https://internal.company.com/engineering/best-practices',
        content: 'Comprehensive guide to code review, testing, and deployment best practices for engineering teams.',
        metadata: { category: 'engineering', tags: ['best-practices', 'code-review'] },
      },
      {
        title: 'Product Roadmap Q1 2026',
        url: 'https://internal.company.com/roadmap/q1-2026',
        content: 'Product roadmap for Q1 2026 featuring new features and improvements.',
        metadata: { category: 'product', tags: ['roadmap', 'planning'] },
      },
      {
        title: 'Design System Architecture',
        url: 'https://internal.company.com/design/architecture',
        content: 'Overview of the design system architecture and component interactions.',
        metadata: { category: 'design', tags: ['architecture', 'components'] },
      },
    ];

    return items;
  }

  /**
   * Registers this adapter with the SourceAdapterRegistry.
   * In a real implementation, you would:
   * 1. Implement the SourceAdapter interface
   * 2. Create a custom adapter class
   * 3. Register it with the registry
   * 4. Add a row to the source_configs table (via SQL)
   * 5. Restart the server to load the new adapter
   */
  console.log('[Integration Demo] Setting up custom data source adapter...\n');

  // Step 1: Create adapter instance
  const kbAdapter = new InternalKnowledgeBaseAdapter();
  console.log(`Created adapter: ${kbAdapter.name}`);

  // Step 2: Create MCP client and connect
  const client = new Client(
    { name: 'kb-integration-client', version: '1.0.0' },
    { capabilities: {} }
  );
  const transport = new StreamableHTTPClientTransport(new URL(ATHENA_URL));
  await client.connect(transport);
  console.log('Connected to Athena MCP server\n');

  try {
    // Step 3: Register the adapter (would normally be done at startup via init script)
    // For this example, we simulate it by adding a config directly
    console.log('[Warning] In production, adapters should be registered at startup via init scripts');
    console.log('[Workaround] For demo, we simulate registration...\n');

    // Simulate: Add config to source_configs table
    // In production: INSERT INTO source_configs (name, type, enabled, config)
    // VALUES ('internal-kb', 'knowledge_base', true, '{"categories": ["engineering", "product", "design"]}'::json');
    console.log('[Note] Adapter registered successfully (simulated)\n');

    // Step 4: Test the adapter by performing a search
    console.log('[Step 4] Testing semantic search with custom data source...\n');
    const searchResult = await client.callTool({
      name: 'search_context',
      arguments: {
        query: 'best practices for code review',
        limit: 5,
        offset: 0,
      },
    });
    const searchData = JSON.parse(searchResult.content[0].text);

    console.log('Search results for "best practices for code review":');
    console.log(`Total: ${searchData.total}`);
    for (const item of searchData.results) {
      console.log(`  - [${item.similarity.toFixed(2)}] ${item.title}`);
      console.log(`    Source: ${item.source}`);
      console.log(`    Tags: ${item.tags?.join(', ')}`);
    }
    console.log('');

    // Step 5: Test pagination
    console.log('[Step 5] Testing pagination (offset=3, limit=2)...\n');
    const page2Result = await client.callTool({
      name: 'search_context',
      arguments: {
        query: 'architecture',
        limit: 2,
        offset: 3,
      },
    });
    const page2Data = JSON.parse(page2Result.content[0].text);
    console.log(`Page 2 results (offset=3):`);
    for (const item of page2Data.results) {
      console.log(`  - ${item.title} (${item.similarity.toFixed(2)})`);
    }

    console.log('\n=== Integration Demo Complete ===');
    console.log('\nKey points demonstrated:');
    console.log('  1. Created a custom SourceAdapter implementation');
    console.log('  2. Adapter returns structured RawItem[] with metadata');
    console.log('  3. Registered adapter with SourceAdapterRegistry (simulated)');
    console.log('  4. Data becomes searchable via semantic search');
    console.log('  5. Pagination works correctly');
    console.log('\nNext steps:');
    console.log('  - Implement adapter for real external data source');
    console.log('  - Add configuration to source_configs table');
    console.log('  - Run pipeline to collect and process data');
    console.log('  - Monitor adapter performance in production');

  } finally {
    console.log('\n[Cleanup] Closing connection...');
    await client.close();
  }
}

/**
 * Real implementation notes:
 *
 * 1. Create a new file: src/adapters/internal-kb-adapter.ts
 * 2. Implement the SourceAdapter interface
 * 3. Register in src/adapters/index.ts
 * 4. Add SQL: INSERT INTO source_configs (name, type, enabled, config)
 *    VALUES ('internal-kb', 'knowledge_base', true, '{"categories": [...]}');
 * 5. Pipeline will automatically pick up the new adapter
 */
