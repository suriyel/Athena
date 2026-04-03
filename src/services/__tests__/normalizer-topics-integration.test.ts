import { describe, it, expect } from 'vitest';
import { normalizeItem } from '../normalizer.js';

// [integration] feature#32 — normalizeItem github topics → ContentRepository.insert → contents.tags persisted
describe('normalizeItem topics integration', () => {
  it('[integration] feature#32 should persist github topics as contents.tags via ContentRepository (T-32-13)', async () => {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      throw new Error('DATABASE_URL is required for this integration test — set it in .env');
    }

    const { getDb, closeDb, resetDb } = await import('../../db/connection.js');
    const { ContentRepository } = await import('../../repositories/content-repository.js');

    resetDb();
    const db = getDb(dbUrl);
    const contentRepo = new ContentRepository(db);

    const testUrl = 'https://test.example.com/normalizer-topics-32-intg';

    try {
      // Clean up any leftover data
      const { sql } = await import('drizzle-orm');
      await db.execute(sql`DELETE FROM contents WHERE url = ${testUrl}`);

      // Normalize a github RawItem with topics (as GitHubApiAdapter would produce)
      const rawItem = {
        title: 'TestOrg/TopicsRepo',
        url: testUrl,
        content: 'A repo about reinforcement learning',
        metadata: {
          topics: ['rl', 'reinforcement-learning'],
          category: 'github',
          date: new Date().toISOString(),
          language: 'python',
          summary: 'RL research repo',
          stars: 500,
          forks: 50,
          open_issues: 10,
        },
      };

      const normalized = normalizeItem(rawItem, 'github');

      // Verify normalizeItem itself maps topics → tags
      expect(normalized.tags).toEqual(['rl', 'reinforcement-learning']);

      // Insert via ContentRepository
      const inserted = await contentRepo.insert({
        title: normalized.title,
        url: normalized.url,
        source: normalized.source,
        content: normalized.content,
        date: normalized.date,
        category: normalized.category,
        tags: normalized.tags,
        author: normalized.author,
        language: normalized.language,
        summary: normalized.summary,
        sourceSpecific: normalized.sourceSpecific,
        embeddingStatus: 'pending',
      });

      // Verify tags persisted correctly in DB
      expect(inserted.tags).toEqual(['rl', 'reinforcement-learning']);

      // Read back to confirm DB round-trip
      const found = await contentRepo.findByUrl(testUrl);
      expect(found).not.toBeNull();
      expect(found!.tags).toEqual(['rl', 'reinforcement-learning']);
    } finally {
      const { sql } = await import('drizzle-orm');
      await db.execute(sql`DELETE FROM contents WHERE url = ${testUrl}`);
      await closeDb();
    }
  });
});
