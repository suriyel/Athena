/**
 * Example: EmbeddingService (Feature #7)
 *
 * Demonstrates embedding generation via DashScope API.
 * Requires DASHSCOPE_API_KEY in .env.
 * Run: npx tsx examples/07-embedding-service.ts
 */
import 'dotenv/config';
import { EmbeddingService } from '../src/services/index.js';
import { createLogger } from '../src/logger/index.js';

async function main() {
  console.log('=== EmbeddingService Demo ===\n');

  const apiKey = process.env.DASHSCOPE_API_KEY;
  if (!apiKey) {
    console.error('DASHSCOPE_API_KEY not set in .env');
    process.exit(1);
  }

  const svc = new EmbeddingService({
    apiKey,
    logger: createLogger({ level: 'info' }),
  });

  // 1. Check availability
  console.log('--- isAvailable ---');
  const available = await svc.isAvailable();
  console.log(`Service available: ${available}`);

  if (!available) {
    console.log('Service not available, exiting.');
    return;
  }

  // 2. Single embedding
  console.log('\n--- Single Embedding ---');
  const vec = await svc.generateEmbedding('Artificial intelligence is transforming software development');
  console.log(`Vector dimension: ${vec.length}`);
  console.log(`First 5 values: [${vec.slice(0, 5).map(v => v.toFixed(4)).join(', ')}]`);

  // 3. Batch embeddings
  console.log('\n--- Batch Embeddings ---');
  const texts = ['Hello world', 'Machine learning', 'TypeScript programming'];
  const vecs = await svc.generateBatchEmbeddings(texts);
  console.log(`Generated ${vecs.length} vectors for ${texts.length} texts`);
  for (let i = 0; i < vecs.length; i++) {
    console.log(`  "${texts[i]}" → dim=${vecs[i].length}`);
  }

  console.log('\nEmbeddingService demo complete.');
}

main().catch(console.error);
