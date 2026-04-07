/**
 * AI + Browser Crawler Example
 *
 * Run with: npx tsx src/crawl/example.ts
 * Or after build: node dist/crawl/example.js
 *
 * Requires MINIMAX_API_KEY in environment or .env
 */

import { CrawlerService } from './index.js';

const MINIMAX_API_KEY = process.env.MINIMAX_API_KEY || 'your-api-key';

async function main() {
  const crawler = new CrawlerService(MINIMAX_API_KEY, 10);

  // Example 1: Crawl GitHub trending page
  console.log('=== Example 1: GitHub Trending ===');
  const result1 = await crawler.crawl({
    url: 'https://github.com/trending',
    goal: 'Extract all trending repositories with name, description, stars, and language',
    maxSteps: 8,
  });
  console.log('GitHub Trending Result:', JSON.stringify(result1, null, 2));

  // Example 2: Crawl Hacker News front page
  console.log('\n=== Example 2: Hacker News ===');
  const result2 = await crawler.crawl({
    url: 'https://news.ycombinator.com',
    goal: 'Extract all article titles and their links from the front page',
    maxSteps: 5,
  });
  console.log('HackerNews Result:', JSON.stringify(result2, null, 2));

  // Example 3: Interactive crawl with search
  console.log('\n=== Example 3: Interactive Search ===');
  const result3 = await crawler.crawl({
    url: 'https://www.google.com',
    goal: 'Search for "AI news" and extract the first page of search results with titles and URLs',
    maxSteps: 12,
  });
  console.log('Search Result:', JSON.stringify(result3, null, 2));
}

main().catch(console.error);
