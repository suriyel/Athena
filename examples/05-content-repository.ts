/**
 * Example: ContentRepository (Feature #5)
 *
 * Demonstrates CRUD operations and query methods.
 * Note: Requires a running PostgreSQL with pgvector extension.
 * Run: npx tsx examples/05-content-repository.ts
 */
import { getDb, closeDb } from '../src/db/index.js';
import { ContentRepository } from '../src/repositories/index.js';
import { sql } from 'drizzle-orm';
import 'dotenv/config';

async function main() {
  console.log('=== ContentRepository Demo ===\n');

  const db = getDb();
  const repo = new ContentRepository(db);

  const testUrl = 'https://example.com/demo-content-repo';

  try {
    // Clean up any previous demo data
    await db.execute(
      sql`DELETE FROM contents WHERE url = ${testUrl}`
    );

    // 1. Insert a new content item
    console.log('--- Insert ---');
    const inserted = await repo.insert({
      title: 'Demo Article: AI Trends 2026',
      url: testUrl,
      source: 'demo',
      content: 'Artificial intelligence continues to transform...',
      date: new Date(),
      category: 'tech',
      tags: ['ai', 'trends'],
      author: 'Demo Author',
      language: 'en',
      summary: 'Overview of AI trends in 2026',
      sourceSpecific: { demo: true },
    });
    console.log('Inserted:', { id: inserted.id, title: inserted.title, url: inserted.url });

    // 2. Find by URL
    console.log('\n--- FindByUrl ---');
    const found = await repo.findByUrl(testUrl);
    console.log('Found:', found ? { id: found.id, title: found.title } : 'null');

    // 3. Find non-existent URL
    const notFound = await repo.findByUrl('https://nonexistent.example.com');
    console.log('Not found:', notFound);

    // 4. Find by source
    console.log('\n--- FindBySource ---');
    const bySource = await repo.findBySource('demo', 10, 0);
    console.log(`Found ${bySource.length} item(s) from source "demo"`);

    // 5. Find news (no filter)
    console.log('\n--- FindNews ---');
    const allNews = await repo.findNews(undefined, undefined, 10, 0);
    console.log(`All news: ${allNews.length} item(s)`);

    // 6. Count items with embeddings
    console.log('\n--- CountByQuery ---');
    const dummyEmbedding = new Array(1536).fill(0);
    const count = await repo.countByQuery(dummyEmbedding);
    console.log(`Items with embeddings: ${count}`);

    // Clean up
    await db.execute(
      sql`DELETE FROM contents WHERE url = ${testUrl}`
    );
    console.log('\nDemo data cleaned up.');
  } finally {
    await closeDb();
  }

  console.log('\nContentRepository demo complete.');
}

main().catch(console.error);
