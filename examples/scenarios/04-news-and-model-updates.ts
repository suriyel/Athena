/**
 * Scenario 04: News and Model Updates Monitoring
 *
 * Demonstrates how to track tech news and AI model vendor updates
 * using the get_news MCP tool. Shows filtering by type and source,
 * pagination for large datasets, and monitoring specific vendors.
 *
 * Prerequisites:
 * 1. Athena server running on localhost:3000
 * 2. Database populated with news data (pipeline has run multiple times)
 * 3. contents table has news and model_vendor entries
 *
 * Use case: AI Agent monitoring AI ecosystem developments
 *
 * Run: npx tsx examples/scenarios/04-news-and-model-updates.ts
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const ATHENA_URL = process.env.ATHENA_URL || 'http://localhost:3000/mcp';

interface NewsItem {
  title: string;
  url: string;
  source: string;
  summary: string | null;
  date: string;
  tags: string[];
}

interface NewsResult {
  items: NewsItem[];
  total: number;
}

async function main() {
  console.log('=== News and Model Updates Monitoring ===\n');

  const client = new Client(
    { name: 'news-monitor-client', version: '1.0.0' },
    { capabilities: {} }
  );

  const transport = new StreamableHTTPClientTransport(new URL(ATHENA_URL));
  await client.connect(transport);

  try {
    // Scenario 4.1: Fetch latest tech news
    console.log('[Scenario 4.1] Fetching latest tech news (all sources)...\n');
    const latestNewsResult = await client.callTool({
      name: 'get_news',
      arguments: { limit: 10, offset: 0 },
    });
    const latestNews: NewsResult = JSON.parse(latestNewsResult.content[0].text);

    console.log(`Total news items: ${latestNews.total}\n`);
    console.log('Latest 10 news items:\n');
    latestNews.items.forEach((item, index) => {
      console.log(`${index + 1}. [${item.source}] ${item.title}`);
      console.log(`   Date: ${item.date}`);
      if (item.summary) {
        const summary = item.summary.length > 150
          ? item.summary.substring(0, 150) + '...'
          : item.summary;
        console.log(`   Summary: ${summary}`);
      }
    });

    // Scenario 4.2: Fetch model updates only
    console.log('\n[Scenario 4.2] Fetching model vendor updates...\n');
    const modelUpdatesResult = await client.callTool({
      name: 'get_news',
      arguments: {
        type: 'model_updates',
        limit: 10,
        offset: 0,
      },
    });
    const modelUpdates: NewsResult = JSON.parse(modelUpdatesResult.content[0].text);

    console.log(`Total model updates: ${modelUpdates.total}\n`);
    console.log('Latest model vendor updates:\n');
    modelUpdates.items.forEach((item, index) => {
      console.log(`${index + 1}. [${item.source}] ${item.title}`);
      console.log(`   URL: ${item.url}`);
      console.log(`   Tags: ${item.tags.slice(0, 5).join(', ')}`);
    });

    // Scenario 4.3: Filter by specific vendor (OpenAI)
    console.log('\n[Scenario 4.3] Fetching OpenAI updates specifically...\n');
    const openaiUpdatesResult = await client.callTool({
      name: 'get_news',
      arguments: {
        type: 'model_updates',
        source: 'openai',
        limit: 5,
        offset: 0,
      },
    });
    const openaiUpdates: NewsResult = JSON.parse(openaiUpdatesResult.content[0].text);

    console.log(`OpenAI updates: ${openaiUpdates.total}\n`);
    openaiUpdates.items.forEach((item, index) => {
      console.log(`${index + 1}. ${item.title}`);
      console.log(`   Date: ${item.date}`);
      console.log(`   URL: ${item.url}`);
    });

    // Scenario 4.4: Compare updates across vendors
    console.log('\n[Scenario 4.4] Comparing updates across vendors...\n');
    const vendors = ['openai', 'anthropic', 'google', 'meta'];
    const vendorUpdates = new Map<string, NewsItem[]>();

    for (const vendor of vendors) {
      try {
        const result = await client.callTool({
          name: 'get_news',
          arguments: {
            type: 'model_updates',
            source: vendor,
            limit: 3,
            offset: 0,
          },
        });
        const updates: NewsResult = JSON.parse(result.content[0].text);
        vendorUpdates.set(vendor, updates.items);
      } catch (error: any) {
        console.log(`  ${vendor}: No updates found or error`);
      }
    }

    console.log('Recent updates by vendor:\n');
    for (const [vendor, items] of vendorUpdates.entries()) {
      console.log(`${vendor.toUpperCase()}:`);
      if (items.length > 0) {
        items.forEach(item => {
          console.log(`  - ${item.title}`);
        });
      } else {
        console.log('  No recent updates');
      }
    }

    // Scenario 4.5: Tag-based filtering
    console.log('\n[Scenario 4.5] Analyzing news by tags...\n');
    const allTags = new Map<string, number>();
    latestNews.items.forEach(item => {
      item.tags.forEach(tag => {
        allTags.set(tag, (allTags.get(tag) || 0) + 1);
      });
    });

    const sortedTags = Array.from(allTags.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);

    console.log('Top 10 news tags:');
    sortedTags.forEach(([tag, count], index) => {
      console.log(`${index + 1}. ${tag} (${count} items)`);
    });

    // Scenario 4.6: Pagination example
    console.log('\n[Scenario 4.6] Pagination example (items 11-15)...\n');
    const page2Result = await client.callTool({
      name: 'get_news',
      arguments: { limit: 5, offset: 10 },
    });
    const page2: NewsResult = JSON.parse(page2Result.content[0].text);

    console.log(`Page 2 (${page2.items.length} items):\n`);
    page2.items.forEach((item, index) => {
      console.log(`  ${index + 11}. [${item.source}] ${item.title}`);
    });

    // Scenario 4.7: Time-based analysis
    console.log('\n[Scenario 4.7] Time-based analysis...\n');
    const today = new Date();
    const recentItems = latestNews.items.filter(item => {
      const itemDate = new Date(item.date);
      const daysDiff = Math.floor((today.getTime() - itemDate.getTime()) / (1000 * 60 * 60 * 24));
      return daysDiff <= 7;
    });

    console.log(`Items from last 7 days: ${recentItems.length}/${latestNews.items.length}`);
    if (recentItems.length > 0) {
      console.log('Most recent:');
      console.log(`  ${recentItems[0].title} (${recentItems[0].date})`);
    }

    console.log('\n=== News and Model Updates Monitoring Complete ===');
    console.log('\nNext steps:');
    console.log('  - Set up alerts for specific vendors or tags');
    console.log('  - Combine with semantic search to find related developments');
    console.log('  - Track news sentiment and trends over time');

  } finally {
    console.log('\n[Cleanup] Closing connection...');
    await client.close();
  }
}

main().catch((error) => {
  console.error('Error:', error.message);
  console.error('\nTroubleshooting');
  console.error('  1. Ensure Athena server is running: npm run dev');
  console.error('  2. Check that pipeline has run to collect news data');
  console.error('  3. Verify contents table has news entries');
  process.exit(1);
});
