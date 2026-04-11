/**
 * Example: AIBrowserAdapter (Feature #38)
 *
 * Demonstrates the AI-powered browser adapter that uses Playwright for
 * JavaScript rendering and MiniMax AI API for semantic content extraction.
 * This adapter is useful for sites with dynamic content or unstable HTML
 * structures where CSS selector-based adapters are unreliable.
 *
 * Prerequisites:
 * - MINIMAX_API_KEY environment variable must be set
 * - Playwright browsers installed (npx playwright install chromium)
 * - Chromium available at /usr/bin/chromium-browser or PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH set
 *
 * Run: npx tsx examples/38-ai-browser-adapter.ts
 */

import { AIBrowserAdapter } from '../src/adapters/ai-browser-adapter.js';
import type { SourceConfig } from '../src/adapters/types.js';

const API_KEY = process.env.MINIMAX_API_KEY || 'YOUR_MINIMAX_API_KEY';

async function main() {
  console.log('=== AIBrowserAdapter Demo ===\n');

  // Step 1: Create adapter instance with MiniMax API key
  const adapter = new AIBrowserAdapter(API_KEY, 'ai-browser');
  console.log(`Adapter name: ${adapter.name}, type: ${adapter.type}\n`);

  try {
    // Step 2: Fetch articles from a URL with dynamic content
    // The adapter will:
    //   1. Launch headless Chromium via Playwright
    //   2. Navigate to the URL and wait for networkidle
    //   3. Scroll the page to trigger lazy-loaded content
    //   4. Extract page text (article containers, links)
    //   5. Send content to MiniMax AI for structured extraction
    const config: SourceConfig = {
      id: 1,
      name: 'ai-browser',
      type: 'news',
      enabled: true,
      config: {
        url: 'https://news.ycombinator.com/',
      },
      createdAt: new Date(),
    };

    console.log('Fetching https://news.ycombinator.com/ via Playwright + AI...\n');
    const items = await adapter.fetch(config);

    console.log(`Extracted ${items.length} articles:\n`);
    for (const item of items.slice(0, 5)) {
      console.log(`  Title:  ${item.title}`);
      console.log(`  URL:    ${item.url}`);
      console.log(`  Summary: ${item.content.substring(0, 80)}${item.content.length > 80 ? '...' : ''}`);
      console.log(`  Author: ${item.metadata.author ?? 'N/A'}, Date: ${item.metadata.date ?? 'N/A'}`);
      console.log();
    }

    // Step 3: Fetch with custom wait settings for SPA-heavy pages
    const spaConfig: SourceConfig = {
      id: 2,
      name: 'ai-browser-spa',
      type: 'news',
      enabled: true,
      config: {
        url: 'https://news.ycombinator.com/',
        waitForSelector: '.athing',   // Wait for a specific element
        waitForTimeout: 5000,         // Or wait a fixed time (ms)
      },
      createdAt: new Date(),
    };

    console.log('--- Fetching with custom wait settings ---');
    console.log('Waiting for selector: .athing\n');
    const spaItems = await adapter.fetch(spaConfig);
    console.log(`Extracted ${spaItems.length} articles with explicit wait.\n`);

    // Step 4: Goal-based extraction (advanced)
    // extractWithGoal() allows arbitrary extraction instructions
    console.log('--- Goal-based extraction ---');
    const products = await adapter.extractWithGoal(
      'Extract the title and score of each story on this page',
      'https://news.ycombinator.com/',
    );
    console.log(`Goal-based extraction returned ${products.length} items:`);
    for (const product of products.slice(0, 3)) {
      console.log(`  ${JSON.stringify(product)}`);
    }
    console.log();

    // Step 5: Error handling — missing URL
    console.log('--- Error: missing URL ---');
    try {
      await adapter.fetch({
        ...config,
        config: {},
      });
    } catch (err: any) {
      console.log(`Error: ${err.message}`);
    }

  } finally {
    // Cleanup: close the browser instance
    await adapter.close();
    console.log('\nBrowser closed.');
  }

  console.log('=== Demo Complete ===');
}

main().catch(console.error);
