/**
 * Example: TrendingRepository (Feature #6)
 *
 * Demonstrates star time-series recording and growth calculation.
 * Note: Requires a running PostgreSQL with star_history table.
 * Run: npx tsx examples/06-trending-repository.ts
 */
import { getDb, closeDb } from '../src/db/index.js';
import { TrendingRepository } from '../src/repositories/index.js';
import { sql } from 'drizzle-orm';
import 'dotenv/config';

async function main() {
  console.log('=== TrendingRepository Demo ===\n');

  const db = getDb();
  const repo = new TrendingRepository(db);

  const testUrl = 'https://github.com/demo/trending-test';

  try {
    // Ensure content row exists for FK
    await db.execute(sql`DELETE FROM star_history WHERE repo_url = ${testUrl}`);
    await db.execute(sql`DELETE FROM contents WHERE url = ${testUrl}`);
    await db.execute(sql`INSERT INTO contents (title, url, source, content, date) VALUES ('Demo Repo', ${testUrl}, 'github', 'A demo repo', NOW())`);

    // 1. Record daily star counts
    console.log('--- Record Star Counts ---');
    await repo.recordStarCount(testUrl, 100);
    console.log('Recorded: 100 stars for today');

    // 2. Get growth (single data point = 0)
    console.log('\n--- Get Growth ---');
    const growth = await repo.getGrowth(testUrl, 7);
    console.log(`7-day growth: ${growth}`);

    // 3. Find trending
    console.log('\n--- Find Trending ---');
    const trending = await repo.findTrending(10, 0);
    console.log(`Trending repos: ${trending.length}`);
    for (const t of trending) {
      console.log(`  ${t.repoUrl}: +${t.weeklyGrowth} stars (${t.latestStars} total)`);
    }

    // Clean up
    await db.execute(sql`DELETE FROM star_history WHERE repo_url = ${testUrl}`);
    await db.execute(sql`DELETE FROM contents WHERE url = ${testUrl}`);
    console.log('\nDemo data cleaned up.');
  } finally {
    await closeDb();
  }

  console.log('\nTrendingRepository demo complete.');
}

main().catch(console.error);
