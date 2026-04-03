import { describe, it, expect, vi, beforeEach } from 'vitest';
import { normalizeItem } from './normalizer.js';
import type { NormalizedItem } from './normalizer.js';
import type { RawItem } from '../adapters/types.js';

// Security: N/A — internal utility with no user-facing input

// --- Test helpers ---

function makeRawItem(overrides: Partial<RawItem> = {}): RawItem {
  return {
    title: 'Test Title',
    url: 'https://example.com/test',
    content: 'Test content body',
    metadata: {},
    ...overrides,
  };
}

function makeMockLogger() {
  return {
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  } as any;
}

describe('normalizeItem', () => {
  let mockLogger: ReturnType<typeof makeMockLogger>;

  beforeEach(() => {
    mockLogger = makeMockLogger();
  });

  // === Happy path tests ===

  // T01: GitHub RawItem with full metadata → NormalizedItem with github source-specific fields
  it('should normalize a GitHub RawItem with all fields populated (VS-1)', () => {
    const raw = makeRawItem({
      title: 'awesome-repo',
      url: 'https://github.com/owner/repo',
      content: 'A great repository',
      metadata: {
        stars: 100,
        forks: 20,
        topics: ['ai'],
        category: 'oss',
        tags: ['ml', 'python'],
        author: 'dev1',
        language: 'en',
        summary: 'A repo for AI',
        date: '2026-01-01',
      },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.title).toBe('awesome-repo');
    expect(result.url).toBe('https://github.com/owner/repo');
    expect(result.source).toBe('github');
    expect(result.content).toBe('A great repository');
    expect(result.date).toEqual(new Date('2026-01-01'));
    expect(result.category).toBe('oss');
    expect(result.tags).toEqual(['ai']); // github source uses metadata.topics (not metadata.tags)
    expect(result.author).toBe('dev1');
    expect(result.language).toBe('en');
    expect(result.summary).toBe('A repo for AI');
    expect(result.sourceSpecific).toEqual({
      stars: 100,
      forks: 20,
      open_issues: null,
      topics: ['ai'],
    });
  });

  // T02: News RawItem → NormalizedItem with news source-specific fields
  it('should normalize a news RawItem with publisher and section (FR-008 AC-2)', () => {
    const raw = makeRawItem({
      title: 'AI Article',
      url: 'https://news.com/article',
      content: 'Article body',
      metadata: {
        publisher: 'NYT',
        section: 'tech',
        category: 'news',
        tags: ['ai'],
        author: 'reporter',
        language: 'en',
        summary: 'Summary',
        date: '2026-02-01',
      },
    });

    const result = normalizeItem(raw, 'news', mockLogger);

    expect(result.source).toBe('news');
    expect(result.sourceSpecific).toEqual({
      publisher: 'NYT',
      section: 'tech',
    });
    expect(result.category).toBe('news');
    expect(result.author).toBe('reporter');
  });

  // T03: Model vendor RawItem → NormalizedItem with model_vendor source-specific fields (VS-3)
  it('should normalize a model vendor RawItem with model_name and release_type (VS-3)', () => {
    const raw = makeRawItem({
      title: 'GPT-5 Release',
      url: 'https://openai.com/blog/gpt5',
      content: 'GPT-5 is released',
      metadata: {
        model_name: 'GPT-5',
        release_type: 'major',
        category: 'model',
        tags: ['llm'],
        author: 'OpenAI',
        language: 'en',
        summary: 'GPT-5 release notes',
        date: '2026-03-01',
      },
    });

    const result = normalizeItem(raw, 'model_vendor', mockLogger);

    expect(result.source).toBe('model_vendor');
    expect(result.sourceSpecific).toEqual({
      model_name: 'GPT-5',
      release_type: 'major',
    });
    expect(result.title).toBe('GPT-5 Release');
  });

  // T12: Partial metadata — present fields preserved, missing author → null with warning
  it('should preserve present metadata fields and default missing author to null (VS-2)', () => {
    const raw = makeRawItem({
      metadata: {
        category: 'tech',
        language: 'zh',
        tags: ['ai'],
        date: '2026-01-15',
      },
    });

    const result = normalizeItem(raw, 'news', mockLogger);

    expect(result.category).toBe('tech');
    expect(result.language).toBe('zh');
    expect(result.tags).toEqual(['ai']);
    expect(result.author).toBeNull();
    expect(result.summary).toBe('');
  });

  // === Negative tests ===

  // T04: Missing author → null + warning logged (VS-2, FR-008 AC-4)
  it('should set author to null and log warning when author is missing', () => {
    const raw = makeRawItem({
      metadata: { date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.author).toBeNull();
    // Verify specific warn call for author with correct context
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'author', url: 'https://example.com/test' },
      'Missing optional field in raw item'
    );
  });

  // T05: Unknown source type → throws Error
  it('should throw Error for unknown source type', () => {
    const raw = makeRawItem();

    expect(() => normalizeItem(raw, 'unknown_source' as any, mockLogger)).toThrow(
      'Unknown source type: unknown_source'
    );
  });

  // T06: Empty metadata for news → all defaults applied, warnings logged
  it('should apply all defaults when metadata is empty', () => {
    const raw = makeRawItem({ metadata: {} });

    const result = normalizeItem(raw, 'news', mockLogger);

    expect(result.category).toBe('');
    expect(result.tags).toEqual([]);
    expect(result.author).toBeNull();
    expect(result.language).toBe('');
    expect(result.summary).toBe('');
    expect(result.sourceSpecific).toEqual({
      publisher: null,
      section: null,
    });
    // Verify specific warnings for each missing field
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'date', url: 'https://example.com/test' },
      'Missing optional field in raw item'
    );
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'category', url: 'https://example.com/test' },
      'Missing optional field in raw item'
    );
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'tags', url: 'https://example.com/test' },
      'Missing optional field in raw item'
    );
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'author', url: 'https://example.com/test' },
      'Missing optional field in raw item'
    );
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'language', url: 'https://example.com/test' },
      'Missing optional field in raw item'
    );
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'summary', url: 'https://example.com/test' },
      'Missing optional field in raw item'
    );
  });

  // T07: Invalid date string → fallback to current date, warning logged
  it('should fall back to current date when metadata.date is invalid', () => {
    const before = new Date();
    const raw = makeRawItem({
      metadata: { date: 'not-a-date' },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    const after = new Date();
    expect(result.date.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(result.date.getTime()).toBeLessThanOrEqual(after.getTime());
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'date', url: 'https://example.com/test', value: 'not-a-date' },
      'Invalid date in raw item, falling back to current time'
    );
  });

  // T10: Empty string source → throws Error
  it('should throw Error for empty string source', () => {
    const raw = makeRawItem();

    expect(() => normalizeItem(raw, '' as any, mockLogger)).toThrow('Unknown source type: ');
  });

  // T11: Non-array tags for non-github source → default to []
  it('should default tags to empty array when metadata.tags is not an array (news source)', () => {
    const raw = makeRawItem({
      metadata: { tags: 'not-an-array', date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'news', mockLogger);

    expect(result.tags).toEqual([]);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'tags', url: 'https://example.com/test', value: 'not-an-array' },
      'Invalid type for tags in raw item'
    );
  });

  // T06b: Missing individual string fields → each gets its default with specific warning
  it('should default category to empty string when missing and log warning with field name', () => {
    const raw = makeRawItem({
      metadata: {
        date: '2026-01-01',
        tags: ['a'],
        author: 'test',
        language: 'en',
        summary: 'sum',
        // category intentionally omitted
      },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.category).toBe('');
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'category', url: 'https://example.com/test' },
      'Missing optional field in raw item'
    );
  });

  // T06c: Missing language → defaults to empty string
  it('should default language to empty string when missing', () => {
    const raw = makeRawItem({
      metadata: {
        date: '2026-01-01',
        tags: ['a'],
        author: 'test',
        category: 'tech',
        summary: 'sum',
      },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.language).toBe('');
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'language', url: 'https://example.com/test' },
      'Missing optional field in raw item'
    );
  });

  // T06d: Non-string category → defaults to empty string
  it('should default category to empty string when non-string type', () => {
    const raw = makeRawItem({
      metadata: {
        date: '2026-01-01',
        category: 42,
        tags: ['a'],
        author: 'test',
        language: 'en',
        summary: 'sum',
      },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.category).toBe('');
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'category', url: 'https://example.com/test', value: 42 },
      'Invalid type for field in raw item'
    );
  });

  // T13: Null date → fallback to current date
  it('should fall back to current date when metadata.date is null', () => {
    const before = new Date();
    const raw = makeRawItem({
      metadata: { date: null },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    const after = new Date();
    expect(result.date.getTime()).toBeGreaterThanOrEqual(before.getTime());
    expect(result.date.getTime()).toBeLessThanOrEqual(after.getTime());
  });

  // T15: Non-string author → set to null
  it('should set author to null when metadata.author is non-string', () => {
    const raw = makeRawItem({
      metadata: { author: 123, date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.author).toBeNull();
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'author', url: 'https://example.com/test', value: 123 },
      'Invalid type for author in raw item'
    );
  });

  // === Boundary tests ===

  // T08: Empty metadata for GitHub → sourceSpecific defaults
  it('should default github sourceSpecific fields when metadata is empty', () => {
    const raw = makeRawItem({ metadata: {} });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.sourceSpecific).toEqual({
      stars: null,
      forks: null,
      open_issues: null,
      topics: [],
    });
  });

  // T09: Stars=0 boundary — zero is not treated as missing
  it('should preserve stars=0 and forks=0 as valid values, not null', () => {
    const raw = makeRawItem({
      metadata: { stars: 0, forks: 0, date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.sourceSpecific).toEqual({
      stars: 0,
      forks: 0,
      open_issues: null,
      topics: [],
    });
  });

  // T14: Empty tags array → accepted without warning
  it('should accept empty tags array without logging a warning', () => {
    const raw = makeRawItem({
      metadata: {
        tags: [],
        category: 'test',
        author: 'me',
        language: 'en',
        summary: 'sum',
        date: '2026-01-01',
      },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.tags).toEqual([]);
    const tagsWarning = mockLogger.warn.mock.calls.some(
      (call: any[]) => JSON.stringify(call).includes('tags')
    );
    expect(tagsWarning).toBe(false);
  });
});

// Feature #32: Trending classification (FR-002b)
// Tests that GitHub topics from metadata.topics flow into NormalizedItem.tags
describe('normalizeItem — Feature #32 trending classification', () => {
  let mockLogger: ReturnType<typeof makeMockLogger>;

  beforeEach(() => {
    mockLogger = makeMockLogger();
  });

  function warnCalledWithField(logger: ReturnType<typeof makeMockLogger>, field: string): boolean {
    return logger.warn.mock.calls.some((call: any[]) => call[0]?.field === field);
  }

  // T-32-01: github source with topics → tags = topics (FR-002b AC-1)
  it('should map metadata.topics to tags for github source (T-32-01)', () => {
    const raw = makeRawItem({
      metadata: { topics: ['machine-learning', 'python'], date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.tags).toEqual(['machine-learning', 'python']);
    expect(warnCalledWithField(mockLogger, 'tags')).toBe(false);
    expect(warnCalledWithField(mockLogger, 'topics')).toBe(false);
  });

  // T-32-02/09: github source with empty topics array → tags = [], no warning (FR-002b AC-2)
  it('should return empty tags and no warning when metadata.topics is empty array (T-32-02)', () => {
    const raw = makeRawItem({
      metadata: { topics: [], date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.tags).toEqual([]);
    expect(warnCalledWithField(mockLogger, 'tags')).toBe(false);
    expect(warnCalledWithField(mockLogger, 'topics')).toBe(false);
  });

  // T-32-03: github source — tags and sourceSpecific.topics both sourced from metadata.topics
  it('should have consistent tags and sourceSpecific.topics from metadata.topics (T-32-03)', () => {
    const raw = makeRawItem({
      metadata: { topics: ['nlp'], date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.tags).toEqual(['nlp']);
    expect((result.sourceSpecific as any).topics).toEqual(['nlp']);
  });

  // T-32-04: news source still uses metadata.tags (regression guard)
  it('should still use metadata.tags for news source (T-32-04)', () => {
    const raw = makeRawItem({
      metadata: { tags: ['ai', 'llm'], date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'news', mockLogger);

    expect(result.tags).toEqual(['ai', 'llm']);
  });

  // T-32-05: model_vendor source still uses metadata.tags (regression guard)
  it('should still use metadata.tags for model_vendor source (T-32-05)', () => {
    const raw = makeRawItem({
      metadata: { tags: ['llm'], date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'model_vendor', mockLogger);

    expect(result.tags).toEqual(['llm']);
  });

  // T-32-06: github source with non-array metadata.topics → tags = [], warn with field='topics'
  it('should return empty tags and warn topics field when metadata.topics is non-array (T-32-06)', () => {
    const raw = makeRawItem({
      metadata: { topics: 'not-an-array', date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.tags).toEqual([]);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { field: 'topics', url: 'https://example.com/test', value: 'not-an-array' },
      'Invalid type for topics in raw item'
    );
  });

  // T-32-07: github source with no metadata.topics key → tags = [], no warning emitted
  it('should return empty tags with no warning when metadata.topics is absent (T-32-07)', () => {
    const raw = makeRawItem({
      metadata: { date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.tags).toEqual([]);
    expect(warnCalledWithField(mockLogger, 'topics')).toBe(false);
    expect(warnCalledWithField(mockLogger, 'tags')).toBe(false);
  });

  // T-32-08: github source with metadata.topics = null → tags = [], no warning
  it('should return empty tags with no warning when metadata.topics is null (T-32-08)', () => {
    const raw = makeRawItem({
      metadata: { topics: null, date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.tags).toEqual([]);
    expect(warnCalledWithField(mockLogger, 'topics')).toBe(false);
    expect(warnCalledWithField(mockLogger, 'tags')).toBe(false);
  });

  // T-32-10: github source with single topic → tags = ['python']
  it('should return single-element tags array from single metadata.topics entry (T-32-10)', () => {
    const raw = makeRawItem({
      metadata: { topics: ['python'], date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.tags).toEqual(['python']);
  });

  // T-32-11: github source with both metadata.topics and metadata.tags → topics takes precedence
  it('should use metadata.topics over metadata.tags for github source when both present (T-32-11)', () => {
    const raw = makeRawItem({
      metadata: { topics: ['a'], tags: ['b'], date: '2026-01-01' },
    });

    const result = normalizeItem(raw, 'github', mockLogger);

    expect(result.tags).toEqual(['a']);
    expect(result.tags).not.toContain('b');
  });

  // T-32-12: unknown source still throws (regression guard)
  it('should throw for unknown source type (T-32-12)', () => {
    const raw = makeRawItem();

    expect(() => normalizeItem(raw, 'unknown' as any, mockLogger)).toThrow('Unknown source type: unknown');
  });
});

// [real] feature #9 — pure function exercised with real logger (no mocks)
describe('normalizeItem [real]', () => {
  it('should normalize a GitHub RawItem using the real logger without errors', () => {
    const raw: RawItem = {
      title: 'real-test-repo',
      url: 'https://github.com/test/real',
      content: 'Real test content',
      metadata: {
        stars: 42,
        forks: 5,
        topics: ['testing'],
        category: 'test',
        tags: ['vitest'],
        author: 'tester',
        language: 'en',
        summary: 'A real test',
        date: '2026-03-22',
      },
    };

    const result = normalizeItem(raw, 'github');

    expect(result.source).toBe('github');
    expect(result.title).toBe('real-test-repo');
    expect(result.sourceSpecific).toEqual({
      stars: 42,
      forks: 5,
      open_issues: null,
      topics: ['testing'],
    });
    expect(result.date).toEqual(new Date('2026-03-22'));
    expect(result.author).toBe('tester');
  });
});
