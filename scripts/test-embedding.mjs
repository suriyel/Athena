import 'dotenv/config';
import { EmbeddingService } from '../src/services/embedding-service.js';

const embeddingService = new EmbeddingService({
  apiKey: process.env.DASHSCOPE_API_KEY,
  logger: console,
});

const text = 'This is a test article about AI and machine learning';

console.log('Testing DashScope embedding API...');
console.log('API Key:', process.env.DASHSCOPE_API_KEY ? 'set (' + process.env.DASHSCOPE_API_KEY.slice(0,8) + '...)' : 'NOT SET');

const start = Date.now();
try {
  const embedding = await embeddingService.generateEmbedding(text);
  console.log('SUCCESS! Embedding dimension:', embedding.length);
  console.log('Time:', Date.now() - start, 'ms');
} catch (err) {
  console.log('FAILED:', err.message);
  console.log('Time:', Date.now() - start, 'ms');
}

process.exit(0);
