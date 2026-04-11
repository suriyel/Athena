import 'dotenv/config';
import { EmbeddingService } from '../src/services/embedding-service.js';

const svc = new EmbeddingService({ apiKey: process.env.DASHSCOPE_API_KEY, logger: console });

async function test() {
  const r = await svc.generateEmbedding('Test article content for embedding');
  console.log('Embedding length:', r.length, 'First 5:', r.slice(0, 5));
  process.exit(0);
}

test().catch(e => { console.error(e.message); process.exit(1); });
