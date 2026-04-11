/**
 * Scenario 07: AI Browser Adapter — Intelligent Content Extraction
 *
 * Demonstrates how the AIBrowserAdapter extends Athena's data collection
 * capabilities to JavaScript-heavy sites. Covers:
 * 1. Configuring the ai-browser adapter in source_configs
 * 2. Fetching articles from a dynamic page (Playwright + MiniMax AI)
 * 3. Goal-based extraction for non-article content
 * 4. Integrating extracted content into the Athena pipeline
 *
 * Prerequisites:
 * 1. MINIMAX_API_KEY environment variable set
 * 2. Playwright Chromium installed (npx playwright install chromium)
 * 3. DATABASE_URL configured
 * 4. DASHSCOPE_API_KEY configured
 *
 * Use case: Data engineer adding a JS-rendered news source to Athena
 *
 * Run: npx tsx examples/scenarios/07-ai-browser-intelligent-extraction.ts
 */

import { AIBrowserAdapter } from '../../src/adapters/ai-browser-adapter.js';
import type { SourceConfig } from '../../src/adapters/types.js';
import { SeedRunner } from '../../src/db/seed.js';
import { getDb, closeDb } from '../../src/db/connection.js';
import { logger } from '../../src/logger/index.js';

const API_KEY = process.env.MINIMAX_API_KEY || 'YOUR_MINIMAX_API_KEY';

/**
 * Demonstrates the standard adapter workflow: fetch articles from a URL
 * that requires JavaScript rendering.
 */
async function standardExtraction(adapter: AIBrowserAdapter) {
  console.log('=== Step 1: Standard Article Extraction ===\n');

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

  console.log('Target: https://news.ycombinator.com/');
  console.log('Method: Playwright renders the page, MiniMax AI extracts articles\n');

  const items = await adapter.fetch(config);
  console.log(`Extracted ${items.length} articles:\n`);

  for (const item of items.slice(0, 5)) {
    console.log(`  Title:  ${item.title}`);
    console.log(`  URL:    ${item.url}`);
    console.log(`  Summary: ${item.content.substring(0, 100)}${item.content.length > 100 ? '...' : ''}`);
    console.log();
  }

  return items;
}

/**
 * Demonstrates the extractWithGoal() method for non-article extraction.
 * This is useful for scraping structured data from arbitrary pages.
 */
async function goalBasedExtraction(adapter: AIBrowserAdapter) {
  console.log('=== Step 2: Goal-Based Extraction ===\n');

  console.log('Goal: "Extract the top 5 story titles and their point scores"');
  console.log('Target: https://news.ycombinator.com/\n');

  const results = await adapter.extractWithGoal(
    'Extract the top 5 story titles and their point scores as JSON objects with "title" and "score" fields',
    'https://news.ycombinator.com/',
  );

  console.log(`AI extracted ${results.length} structured items:\n`);
  for (const item of results.slice(0, 5)) {
    console.log(`  ${JSON.stringify(item)}`);
  }
  console.log();
}

/**
 * Demonstrates how the ai-browser adapter integrates with the seed system.
 * The adapter is one of the 11 built-in adapters seeded by SeedRunner.
 * It requires MINIMAX_API_KEY to be enabled.
 */
async function seedIntegration() {
  console.log('=== Step 3: Seed Integration ===\n');

  const db = getDb();
  const runner = new SeedRunner(db, logger);

  const defaults = runner.getAdapterDefaults();
  const aiBrowserConfig = defaults.find(a => a.name === 'ai-browser')!;

  console.log('ai-browser adapter in SeedRunner defaults:');
  console.log(`  name:           ${aiBrowserConfig.name}`);
  console.log(`  type:           ${aiBrowserConfig.type}`);
  console.log(`  requiredEnvVars: ${JSON.stringify(aiBrowserConfig.requiredEnvVars)}`);
  console.log(`  enabled:        ${runner.resolveEnabled(aiBrowserConfig)}`);
  console.log();

  if (!runner.resolveEnabled(aiBrowserConfig)) {
    console.log('  WARNING: ai-browser is DISABLED because MINIMAX_API_KEY is not set.');
    console.log('  Set MINIMAX_API_KEY in .env and run "npm run db:seed" to enable it.\n');
  } else {
    console.log('  ai-browser is ENABLED and ready for pipeline runs.\n');
  }

  await closeDb();
}

async function main() {
  console.log('=== AI Browser Adapter — Intelligent Extraction Scenario ===\n');

  const adapter = new AIBrowserAdapter(API_KEY, 'ai-browser');
  console.log(`Adapter: ${adapter.name} (type: ${adapter.type})\n`);

  try {
    // Step 1: Standard article extraction from a dynamic page
    const items = await standardExtraction(adapter);

    // Step 2: Goal-based extraction for structured data
    await goalBasedExtraction(adapter);

    // Step 3: Integration with seed system
    await seedIntegration();

    console.log('=== Scenario Complete ===');
    console.log('\nKey capabilities demonstrated:');
    console.log('  1. Playwright renders JavaScript-heavy pages');
    console.log('  2. MiniMax AI extracts structured article data');
    console.log('  3. Goal-based extraction for arbitrary data needs');
    console.log('  4. Integration with SeedRunner for configuration management');
    console.log('  5. Adapter is one of 11 built-in adapters');
    console.log('\nWhen to use AI Browser Adapter:');
    console.log('  - Target site requires JavaScript rendering (SPA, React, Vue)');
    console.log('  - HTML structure changes frequently, breaking CSS selectors');
    console.log('  - Content is loaded dynamically via AJAX or lazy loading');
    console.log('  - You need structured data extraction from arbitrary pages');

  } finally {
    await adapter.close();
    console.log('\nBrowser closed.');
  }
}

main().catch((err) => {
  console.error('Error:', err.message);
  console.error('\nTroubleshooting:');
  console.error('  1. Set MINIMAX_API_KEY in .env');
  console.error('  2. Install Playwright browsers: npx playwright install chromium');
  console.error('  3. Ensure Chromium is available at /usr/bin/chromium-browser');
  console.error('     or set PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH');
  process.exit(1);
});
