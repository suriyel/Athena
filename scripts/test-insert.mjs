import 'dotenv/config';
import { getDb } from '../src/db/connection.js';
import { contents } from '../src/db/schema.js';

const db = getDb();

// Test insert with a sample embedding (space-separated format)
const testEmbedding = Array(1536).fill(0).map(() => Math.random());
const embeddingStr = `[${testEmbedding.join(' ')}]`; // space-separated

try {
  await db.insert(contents).values({
    title: 'Test Article',
    url: 'https://test.example.com/' + Date.now(),
    source: 'test',
    content: 'Test content',
    date: new Date(),
    embedding: embeddingStr,
    embeddingStatus: 'completed',
  });
  console.log('INSERT succeeded with embedding:', embeddingStr.slice(0, 80));
} catch (err) {
  console.log('INSERT FAILED:', err.message);
  console.log('Code:', err.code);
}

process.exit(0);
