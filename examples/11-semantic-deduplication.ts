/**
 * Example: Semantic Deduplication (Feature #11)
 *
 * Demonstrates how SemanticDeduplicationService detects content
 * with high cosine similarity against existing embeddings.
 * Run: npx tsx examples/11-semantic-deduplication.ts
 */
import { SemanticDeduplicationService } from '../src/services/semantic-dedup-service.js';
import type { ContentRepository, ContentItemWithSimilarity } from '../src/repositories/content-repository.js';
import pino from 'pino';

// Simulated embeddings for demonstration
const articleAEmbedding = [0.8, 0.6, 0.0, 0.0];
const similarToA = [0.78, 0.62, 0.01, 0.0]; // very similar to A
const differentFromA = [0.0, 0.0, 0.9, 0.4]; // very different from A

// Simple cosine similarity calculation
function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0, magA = 0, magB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
}

// Mock repo that computes real cosine similarity
const storedEmbedding = articleAEmbedding;
const mockRepo: ContentRepository = {
  async semanticSearch(embedding: number[]) {
    const sim = cosineSimilarity(embedding, storedEmbedding);
    return [{
      id: 'existing-001',
      title: 'AI Research Paper',
      url: 'https://example.com/ai-paper',
      source: 'hackernews',
      content: 'Original article content',
      date: new Date('2026-03-20'),
      category: 'news',
      tags: ['ai'],
      author: 'Researcher',
      language: 'en',
      summary: 'AI research summary',
      sourceSpecific: null,
      embedding: storedEmbedding,
      embeddingStatus: 'completed',
      createdAt: new Date(),
      updatedAt: new Date(),
      similarity: sim,
    } as ContentItemWithSimilarity];
  },
} as unknown as ContentRepository;

const logger = pino({ level: 'info' });

async function main() {
  console.log('=== Semantic Deduplication Demo ===\n');

  const service = new SemanticDeduplicationService(mockRepo, 0.85, logger);

  // 1. Check similar content (should be duplicate)
  const sim1 = cosineSimilarity(similarToA, articleAEmbedding);
  console.log(`1. Similar content (cosine similarity: ${sim1.toFixed(4)}):`);
  const result1 = await service.checkSemantic(similarToA);
  console.log(`   isDuplicate: ${result1.isDuplicate}, similarity: ${result1.similarity?.toFixed(4)}\n`);

  // 2. Check different content (should NOT be duplicate)
  const sim2 = cosineSimilarity(differentFromA, articleAEmbedding);
  console.log(`2. Different content (cosine similarity: ${sim2.toFixed(4)}):`);
  const result2 = await service.checkSemantic(differentFromA);
  console.log(`   isDuplicate: ${result2.isDuplicate}\n`);

  // 3. Custom threshold (0.99 — very strict)
  console.log('3. Custom threshold 0.99 (strict):');
  const strictService = new SemanticDeduplicationService(mockRepo, 0.99, logger);
  const result3 = await strictService.checkSemantic(similarToA);
  console.log(`   isDuplicate: ${result3.isDuplicate} (${sim1.toFixed(4)} < 0.99 threshold)\n`);

  console.log('=== Demo Complete ===');
}

main().catch(console.error);
