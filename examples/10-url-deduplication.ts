/**
 * Example: URL Deduplication (Feature #10)
 *
 * Demonstrates how UrlDeduplicationService checks for duplicate URLs
 * before storing content items, preventing redundant data.
 * Run: npx tsx examples/10-url-deduplication.ts
 */
import { UrlDeduplicationService } from '../src/services/url-dedup-service.js';
import type { ContentRepository, ContentItem } from '../src/repositories/content-repository.js';
import type { NormalizedItem } from '../src/services/normalizer.js';
import pino from 'pino';

// In-memory store simulating ContentRepository
const store = new Map<string, ContentItem>();

const mockRepo: ContentRepository = {
  async findByUrl(url: string) {
    return store.get(url) ?? null;
  },
  async insert(item: any) {
    const record: ContentItem = {
      id: crypto.randomUUID(),
      title: item.title,
      url: item.url,
      source: item.source,
      content: item.content,
      date: item.date,
      category: item.category ?? null,
      tags: item.tags ?? [],
      author: item.author ?? null,
      language: item.language ?? null,
      summary: item.summary ?? null,
      sourceSpecific: item.sourceSpecific ?? null,
      embedding: null,
      embeddingStatus: 'pending',
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    store.set(record.url, record);
    return record;
  },
} as unknown as ContentRepository;

const logger = pino({ level: 'info' });

async function main() {
  console.log('=== URL Deduplication Demo ===\n');

  const service = new UrlDeduplicationService(mockRepo, logger);

  // 1. Check a new URL — not a duplicate
  console.log('1. Check new URL:');
  const check1 = await service.checkDuplicate('https://example.com/new-article');
  console.log(`   isDuplicate: ${check1.isDuplicate}\n`);

  // 2. Store an item via processItem
  console.log('2. Store new item:');
  const item: NormalizedItem = {
    title: 'AI Breakthrough 2026',
    url: 'https://example.com/ai-breakthrough',
    source: 'hackernews',
    content: 'Researchers announce major advancement...',
    date: new Date('2026-03-22'),
    category: 'news',
    tags: ['ai', 'research'],
    author: 'Jane Doe',
    language: 'en',
    summary: 'Major AI breakthrough announced',
    sourceSpecific: { publisher: 'TechNews' },
  };
  const result1 = await service.processItem(item);
  console.log(`   stored: ${result1.stored}, id: ${result1.id}\n`);

  // 3. Attempt to store the same URL again — duplicate detected
  console.log('3. Attempt duplicate URL:');
  const result2 = await service.processItem(item);
  console.log(`   stored: ${result2.stored}, reason: ${result2.reason}\n`);

  // 4. Check empty URL (boundary case)
  console.log('4. Check empty URL (boundary):');
  const check2 = await service.checkDuplicate('');
  console.log(`   isDuplicate: ${check2.isDuplicate}`);

  console.log('\n=== Demo Complete ===');
}

main().catch(console.error);
