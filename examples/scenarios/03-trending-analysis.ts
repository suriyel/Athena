/**
 * Scenario 03: Trending Analysis
 *
 * Demonstrates how to analyze GitHub trending repositories for the
 * growth patterns. Shows how to track repositories with high growth
 * rates, compare across topics, and identify rising stars.
 *
 * Prerequisites:
 * 1. Athena server running on localhost:3000
 * 2. Database populated with GitHub data (pipeline has run multiple days)
 * 3. star_history table has time-series data
 *
 * Use case: AI Agent tracking the competitive landscape
 *
 * Run: npx tsx examples/scenarios/03-trending-analysis.ts
 */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const ATHENA_URL = process.env.ATHENA_URL || 'http://localhost:3000/mcp';

interface TrendingRepo {
  name: string;
  description: string | null;
  url: string;
  stars: number;
  weeklyGrowth: number;
  topics: string[];
}

interface TrendingResult {
  results: TrendingRepo[];
  total: number;
}

async function main() {
  console.log('=== Trending Analysis ===\n');

  const client = new Client(
    { name: 'trending-analysis-client', version: '1.0.0' },
    { capabilities: {} }
  );

  const transport = new StreamableHTTPClientTransport(new URL(ATHENA_URL));
  await client.connect(transport);

  try {
    // Scenario 3.1: Fetch top trending repositories
    console.log('[Scenario 3.1] Fetching top 10 trending repositories...\n');
    const topTrendingResult = await client.callTool({
      name: 'get_trending',
      arguments: { limit: 10, offset: 0 },
    });
    const topTrending: TrendingResult = JSON.parse(topTrendingResult.content[0].text);

    console.log(`Total repositories: ${topTrending.total}\n`);
    console.log('Top 10 by weekly star growth:\n');
    topTrending.results.forEach((repo, index) => {
      console.log(`${index + 1}. ${repo.name}`);
      console.log(`   Stars: ${repo.stars.toLocaleString()} | Growth: +${repo.weeklyGrowth}/week`);
      console.log(`   Topics: ${repo.topics.slice(0, 3).join(', ') || (total: ${repo.topics.length})`);
      console.log(`   URL: ${repo.url}`);
    });

    // Scenario 3.2: Analyze growth patterns
    console.log('\n[Scenario 3.2] Analyzing growth patterns...\n');
    const growthCategories = {
      explosive: topTrending.results.filter(r => r.weeklyGrowth >= 500),
      strong: topTrending.results.filter(r => r.weeklyGrowth >= 100 && r.weeklyGrowth < 500),
      moderate: topTrending.results.filter(r => r.weeklyGrowth >= 50 && r.weeklyGrowth < 100),
      emerging: topTrending.results.filter(r => r.weeklyGrowth >= 10 && r.weeklyGrowth < 50),
    };

    console.log('Growth category distribution:');
    for (const [category, repos] of Object.entries(growthCategories)) {
      console.log(`  ${category}: ${repos.length} repositories`);
      if (repos.length > 0) {
        console.log(`    Example: ${repos[0].name} (+${repos[0].weeklyGrowth}/week)`);
      }
    }

    // Scenario 3.3: Topic analysis
    console.log('\n[Scenario 3.3] Topic analysis...\n');
    const allTopics = new Map<string, number>();
    topTrending.results.forEach(repo => {
      repo.topics.forEach(topic => {
        allTopics.set(topic, (allTopics.get(topic) || 0) + 1);
      });
    });

    const sortedTopics = Array.from(allTopics.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10);

    console.log('Top 10 topics in trending repositories:');
    sortedTopics.forEach(([topic, count], index) => {
      console.log(`${index + 1}. ${topic} (${count} repos)`);
    });

    // Scenario 3.4: Identify rising stars (lower absolute star count but high growth)
    console.log('\n[Scenario 3.4] Identifying rising stars (high growth rate, low absolute stars)...\n');
    const risingStars = topTrending.results
      .filter(r => r.weeklyGrowth >= 100 && r.stars < 5000)
      .sort((a, b) => b.weeklyGrowth - a.weeklyGrowth)
      .slice(0, 5);

    console.log('Rising stars (high growth, relatively unknown):');
    if (risingStars.length > 0) {
      risingStars.forEach((repo, index) => {
        console.log(`${index + 1}. ${repo.name}`);
        console.log(`   Stars: ${repo.stars} | Growth: +${repo.weeklyGrowth}/week (${((repo.weeklyGrowth / repo.stars) * 100).toFixed(1)}% growth rate)`);
      });
    } else {
      console.log('  No rising stars found in current dataset');
    }

    // Scenario 3.5: Pagination example
    console.log('\n[Scenario 3.5] Fetching next page (repos 11-15)...\n');
    const page2Result = await client.callTool({
      name: 'get_trending',
      arguments: { limit: 5, offset: 10 },
    });
    const page2: TrendingResult = JSON.parse(page2Result.content[0].text);
    console.log(`Page 2 (${page2.results.length} repos):`);
    page2.results.forEach((repo, index) => {
      console.log(`  ${index + 1}. ${repo.name} (+${repo.weeklyGrowth}/week)`);
    });

    // Scenario 3.6: Summary statistics
    console.log('\n[Scenario 3.6] Summary statistics...\n');
    const totalStars = topTrending.results.reduce((sum, r) => sum + r.stars, 0);
    const totalGrowth = topTrending.results.reduce((sum, r) => sum + r.weeklyGrowth, 0);
    const avgGrowth = totalGrowth / topTrending.results.length;
    const avgStars = totalStars / topTrending.results.length;

    console.log('Summary:');
    console.log(`  Total repositories: ${topTrending.total}`);
    console.log(`  Total stars (top 10): ${totalStars.toLocaleString()}`);
    console.log(`  Total weekly growth (top 10): +${totalGrowth}`);
    console.log(`  Average weekly growth: ${avgGrowth.toFixed(1)}/repo`);
    console.log(`  Average stars: ${avgStars.toFixed(0)}/repo`);
    console.log(`  Most diverse topics: ${sortedTopics.length}`);

    console.log('\n=== Trending Analysis Complete ===');
    console.log('\nNext steps:');
    console.log('  - Combine with semantic search to find related projects');
    console.log('  - Monitor specific repositories over time by adjusting date filters');
    console.log('  - Identify topic clusters for specialized research');

  } finally {
    console.log('\n[Cleanup] Closing connection...');
    await client.close();
  }
}

main().catch((error) => {
  console.error('Error:', error.message);
  console.error('\nTroubleshooting:');
  console.error('  1. Ensure Athena server is running: npm run dev');
  console.error('  2. Check that pipeline has run to collect GitHub data');
  console.error('  3. Verify star_history table has time-series data');
  process.exit(1);
});
