import { describe, it, expect, vi } from 'vitest';
import { AnthropicBlogAdapter } from './anthropic-blog-adapter.js';
import type { SourceConfig } from './types.js';

// Security: N/A — adapter scrapes public web pages, no auth

function makeConfig(overrides?: Record<string, unknown>): SourceConfig {
  return {
    id: 1,
    name: 'anthropic-blog',
    type: 'model_vendor',
    enabled: true,
    config: {
      url: 'https://www.anthropic.com/blog',
      selectors: {
        article: 'div.post-card',
        title: 'h3.post-title',
        content: '.post-summary',
        author: '.post-author',
        date: 'time.post-date',
      },
      ...overrides,
    },
    createdAt: new Date(),
  };
}

function makeArticle(
  title: string,
  href: string,
  content: string,
  author: string,
  date: string,
): string {
  return `<div class="post-card">
    <h3 class="post-title"><a href="${href}">${title}</a></h3>
    <div class="post-summary">${content}</div>
    <span class="post-author">${author}</span>
    <time class="post-date">${date}</time>
  </div>`;
}

function makeHtml(articles: string[]): string {
  return `<html><body>${articles.join('\n')}</body></html>`;
}

function makeFetchFn(response: {
  ok: boolean;
  status: number;
  statusText?: string;
  text: string;
}) {
  return vi.fn().mockResolvedValue({
    ok: response.ok,
    status: response.status,
    statusText: response.statusText ?? '',
    text: () => Promise.resolve(response.text),
  });
}

describe('AnthropicBlogAdapter', () => {
  // [unit] identity
  it('should have name "anthropic-blog" and type "model_vendor"', () => {
    const adapter = new AnthropicBlogAdapter(vi.fn());
    expect(adapter.name).toBe('anthropic-blog');
    expect(adapter.type).toBe('model_vendor');
  });

  // [unit] Test A: happy path — 2 articles with full extraction
  it('should extract 2 articles with title, url, content, and metadata', async () => {
    const html = makeHtml([
      makeArticle(
        'Introducing Claude 3.5 Sonnet',
        'https://www.anthropic.com/blog/claude-3-5-sonnet',
        'We are launching Claude 3.5 Sonnet, our most capable model.',
        'Anthropic',
        '2026-03-22',
      ),
      makeArticle(
        'Claude 3 Opus deprecation notice',
        'https://www.anthropic.com/blog/claude-3-opus-deprecation',
        'We are retiring Claude 3 Opus from our API.',
        'Anthropic',
        '2026-03-21',
      ),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new AnthropicBlogAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(2);

    expect(items[0].title).toBe('Introducing Claude 3.5 Sonnet');
    expect(items[0].url).toBe('https://www.anthropic.com/blog/claude-3-5-sonnet');
    expect(items[0].content).toBe(
      'We are launching Claude 3.5 Sonnet, our most capable model.',
    );
    expect(items[0].metadata.author).toBe('Anthropic');
    expect(items[0].metadata.date).toBe('2026-03-22');
    expect(items[0].metadata.model_name).toBe('Claude 3.5 Sonnet');
    expect(items[0].metadata.release_type).toBe('launch');

    expect(items[1].title).toBe('Claude 3 Opus deprecation notice');
    expect(items[1].metadata.model_name).toBe('Claude 3 Opus');
    expect(items[1].metadata.release_type).toBe('deprecation');
  });

  // [unit] Test B: Claude 3.5 Sonnet launch detection
  it('should detect Claude 3.5 Sonnet model_name and launch release_type', async () => {
    const html = makeHtml([
      makeArticle(
        'Introducing Claude 3.5 Sonnet',
        '/blog/claude-3-5-sonnet',
        'Now available to all users.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new AnthropicBlogAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(1);
    expect(items[0].metadata.model_name).toBe('Claude 3.5 Sonnet');
    expect(items[0].metadata.release_type).toBe('launch');
  });

  // [unit] Test C: custom URL and headers
  it('should use custom URL and merge custom headers', async () => {
    const fetchFn = makeFetchFn({
      ok: true,
      status: 200,
      text: makeHtml([]),
    });
    const adapter = new AnthropicBlogAdapter(fetchFn);
    const config = makeConfig({
      url: 'https://custom.anthropic.com/blog',
      headers: { 'X-Custom': 'test-value' },
    });

    await adapter.fetch(config);

    expect(fetchFn).toHaveBeenCalledWith(
      'https://custom.anthropic.com/blog',
      expect.objectContaining({
        headers: expect.objectContaining({
          'User-Agent': 'Mozilla/5.0 (compatible; Athena/1.0)',
          'X-Custom': 'test-value',
        }),
      }),
    );
  });

  // [unit] Test D: config.config = null — throws
  it('should throw when config.config is null', async () => {
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: '' }),
    );
    const config: SourceConfig = {
      id: 1,
      name: 'anthropic-blog',
      type: 'model_vendor',
      enabled: true,
      config: null,
      createdAt: new Date(),
    };
    await expect(adapter.fetch(config)).rejects.toThrow(
      'Anthropic blog fetch failed: no selectors configured',
    );
  });

  // [unit] Test E: selectors without title — throws
  it('should throw when selectors has no title', async () => {
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: '' }),
    );
    const config = makeConfig({ selectors: { content: '.body' } });
    await expect(adapter.fetch(config)).rejects.toThrow(
      'Anthropic blog fetch failed: no selectors configured',
    );
  });

  // [unit] Test F: HTTP 503 — throws with status
  it('should throw for HTTP 503 response', async () => {
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        text: '',
      }),
    );
    await expect(adapter.fetch(makeConfig())).rejects.toThrow(
      'Anthropic blog fetch failed: HTTP 503 Service Unavailable',
    );
  });

  // [unit] Test G: article missing title — skipped
  it('should skip articles with empty title', async () => {
    const html = `<html><body>
      <div class="post-card">
        <h3 class="post-title"><a href="https://www.anthropic.com/blog/good">Valid Article</a></h3>
      </div>
      <div class="post-card">
        <h3 class="post-title"><a href="https://www.anthropic.com/blog/empty"></a></h3>
      </div>
    </body></html>`;
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Valid Article');
  });

  // [unit] Test H: article missing href — skipped
  it('should skip articles without href', async () => {
    const html = `<html><body>
      <div class="post-card"><h3 class="post-title">No Link Article</h3></div>
    </body></html>`;
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // [unit] Test I: no articles matching selector — empty array
  it('should return empty array when no articles match selector', async () => {
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: '<html><body></body></html>' }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // [unit] Test J: relative URL resolved
  it('should resolve relative URLs to absolute', async () => {
    const html = makeHtml([
      makeArticle(
        'Claude 4 Launch',
        '/blog/claude-4',
        'Content about Claude 4',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://www.anthropic.com/blog/claude-4');
  });

  // [unit] Test K: absolute URL passthrough
  it('should pass through absolute URLs unchanged', async () => {
    const html = makeHtml([
      makeArticle(
        'External Post',
        'https://example.com/post',
        'External content',
        'Author',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].url).toBe('https://example.com/post');
  });

  // [unit] Test L: missing optional fields default to null/empty
  it('should return defaults for optional fields when selectors match nothing', async () => {
    const html = `<html><body>
      <div class="post-card"><h3 class="post-title"><a href="https://www.anthropic.com/blog/x">Title</a></h3></div>
    </body></html>`;
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].content).toBe('');
    expect(items[0].metadata.author).toBeNull();
    expect(items[0].metadata.date).toBeNull();
  });

  // [unit] Test M: Claude 3 Opus with deprecation
  it('should detect Claude 3 Opus model_name and deprecation release_type', async () => {
    const html = makeHtml([
      makeArticle(
        'Deprecating Claude 3 Opus',
        '/blog/deprecation',
        'We are sunsetting Claude 3 Opus.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Claude 3 Opus');
    expect(items[0].metadata.release_type).toBe('deprecation');
  });

  // [unit] Test N: no model/release matches — returns null
  it('should return null model_name and release_type when no patterns match', async () => {
    const html = makeHtml([
      makeArticle(
        'Our approach to AI safety',
        '/blog/safety',
        'We believe in safe and responsible AI development.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBeNull();
    expect(items[0].metadata.release_type).toBeNull();
  });

  // [unit] Test O: invalid baseUrl — fallback to empty origin
  it('should handle invalid base URL gracefully', async () => {
    const html = `<html><body>
      <div class="post-card"><h3 class="post-title"><a href="/relative">Article</a></h3></div>
    </body></html>`;
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const config = makeConfig({ url: 'not-a-valid-url' });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('/relative');
  });

  // [unit] Test P: generic "Claude" match (no version)
  it('should match generic "Claude" when no specific version pattern matches', async () => {
    const html = makeHtml([
      makeArticle(
        'Claude can now help with coding',
        '/blog/claude-coding',
        'Our AI assistant helps developers.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Claude');
  });

  // [unit] network error propagated
  it('should propagate network errors', async () => {
    const adapter = new AnthropicBlogAdapter(
      vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    );
    await expect(adapter.fetch(makeConfig())).rejects.toThrow('ECONNREFUSED');
  });

  // [unit] config.config = undefined — throws
  it('should throw when config.config is undefined', async () => {
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: '' }),
    );
    const config: SourceConfig = {
      id: 1,
      name: 'anthropic-blog',
      type: 'model_vendor',
      enabled: true,
      config: undefined as any,
      createdAt: new Date(),
    };
    await expect(adapter.fetch(config)).rejects.toThrow(
      'Anthropic blog fetch failed: no selectors configured',
    );
  });

  // [unit] explicit link selector
  it('should use explicit link selector when provided', async () => {
    const html = `<html><body>
      <div class="post-card">
        <h3 class="post-title">Title Text</h3>
        <a class="post-link" href="https://www.anthropic.com/blog/linked">Read More</a>
      </div>
    </body></html>`;
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const config = makeConfig({
      selectors: {
        article: '.post-card',
        title: '.post-title',
        link: '.post-link',
      },
    });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://www.anthropic.com/blog/linked');
  });

  // [unit] default URL used when config has no url
  it('should use default URL when config has no url field', async () => {
    const fetchFn = makeFetchFn({
      ok: true,
      status: 200,
      text: makeHtml([]),
    });
    const adapter = new AnthropicBlogAdapter(fetchFn);
    const config = makeConfig();
    (config.config as any).url = undefined;
    await adapter.fetch(config);
    expect(fetchFn).toHaveBeenCalledWith(
      'https://www.anthropic.com/blog',
      expect.objectContaining({ headers: expect.any(Object) }),
    );
  });

  // [unit] Claude 2.1 model detection
  it('should detect Claude 2.1 model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Claude 2.1 is here',
        '/blog/claude-2-1',
        'Improvements to our previous model.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Claude 2.1');
  });

  // [unit] Claude 4 model detection
  it('should detect Claude 4 model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Announcing Claude 4',
        '/blog/claude-4',
        'Our most advanced model yet.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Claude 4');
  });

  // [unit] research release type
  it('should detect research release_type', async () => {
    const html = makeHtml([
      makeArticle(
        'New AI research findings',
        '/blog/research',
        'Our research paper on constitutional AI.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBe('research');
  });

  // [unit] update release type
  it('should detect update release_type', async () => {
    const html = makeHtml([
      makeArticle(
        'Claude improvements and updates',
        '/blog/updates',
        'We have upgraded the model capabilities.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBe('update');
  });

  // [unit] trim whitespace on content field
  it('should trim whitespace from content field', async () => {
    const html = `<html><body>
      <div class="post-card">
        <h3 class="post-title"><a href="/blog/x">Title</a></h3>
        <div class="post-summary">  content with spaces  </div>
      </div>
    </body></html>`;
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].content).toBe('content with spaces');
  });

  // [unit] trim whitespace on author field
  it('should trim whitespace from author field', async () => {
    const html = `<html><body>
      <div class="post-card">
        <h3 class="post-title"><a href="/blog/x">Title</a></h3>
        <span class="post-author">  Author Name  </span>
      </div>
    </body></html>`;
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.author).toBe('Author Name');
  });

  // [unit] date field with whitespace — date selector not provided should default to null
  it('should return null date when date selector matches empty text', async () => {
    const html = `<html><body>
      <div class="post-card">
        <h3 class="post-title"><a href="/blog/x">Title</a></h3>
        <time class="post-date">  </time>
      </div>
    </body></html>`;
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.date).toBeNull();
  });

  // [unit] no date selector — date should be null
  it('should return null date when no date selector configured', async () => {
    const html = `<html><body>
      <div class="post-card">
        <h3 class="post-title"><a href="/blog/x">Title</a></h3>
        <time class="post-date">2026-03-22</time>
      </div>
    </body></html>`;
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const config = makeConfig({
      selectors: { article: '.post-card', title: '.post-title' },
    });
    const items = await adapter.fetch(config);
    expect(items[0].metadata.date).toBeNull();
  });

  // [unit] Claude 3 Sonnet model detection
  it('should detect Claude 3 Sonnet model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Claude 3 Sonnet is available',
        '/blog/c3s',
        'Announcing Claude 3 Sonnet.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Claude 3 Sonnet');
  });

  // [unit] Claude 3 Haiku model detection
  it('should detect Claude 3 Haiku model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Claude 3 Haiku update',
        '/blog/c3h',
        'Our fastest model.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Claude 3 Haiku');
  });

  // [unit] Claude 2 model detection
  it('should detect Claude 2 model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Claude 2 released',
        '/blog/c2',
        'Next gen AI.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Claude 2');
  });

  // [unit] Claude 3.5 Haiku model detection
  it('should detect Claude 3.5 Haiku model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Introducing Claude 3.5 Haiku',
        '/blog/c35h',
        'Fastest model in the 3.5 family.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Claude 3.5 Haiku');
  });

  // [unit] Claude 3.5 Opus model detection
  it('should detect Claude 3.5 Opus model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Claude 3.5 Opus preview',
        '/blog/c35o',
        'Our most powerful model.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Claude 3.5 Opus');
  });

  // [unit] default article selector used when selectors.article is falsy
  it('should use default "article" selector when selectors.article is empty', async () => {
    const html = `<html><body>
      <article>
        <h3 class="post-title"><a href="/blog/art">Article Title</a></h3>
      </article>
    </body></html>`;
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const config = makeConfig({
      selectors: { article: '', title: '.post-title' },
    });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Article Title');
  });

  // [unit] HTTP error with missing statusText
  it('should handle HTTP error when statusText is undefined', async () => {
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: false, status: 500, text: '' }),
    );
    await expect(adapter.fetch(makeConfig())).rejects.toThrow(
      'Anthropic blog fetch failed: HTTP 500',
    );
  });

  // [unit] Claude model name with hyphen separator
  it('should detect Claude-3 Sonnet with hyphen separator', async () => {
    const html = makeHtml([
      makeArticle(
        'Claude-3 Sonnet released',
        '/blog/c3s-h',
        'With hyphen separator.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Claude 3 Sonnet');
  });

  // [unit] Claude model name with space-hyphen variants
  it('should detect Claude-3-Haiku with hyphen separators', async () => {
    const html = makeHtml([
      makeArticle(
        'Claude-3-Haiku is fast',
        '/blog/c3h-h',
        'Fastest ever.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Claude 3 Haiku');
  });

  // [unit] Claude-2 with hyphen
  it('should detect Claude-2 with hyphen separator', async () => {
    const html = makeHtml([
      makeArticle(
        'Claude-2 launched today',
        '/blog/c2-h',
        'Second generation.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Claude 2');
  });

  // [unit] Claude 2.1 with dot notation
  it('should detect Claude 2.1 with dot notation (no space before 1)', async () => {
    const html = makeHtml([
      makeArticle(
        'Claude2.1 update',
        '/blog/c21d',
        'Version 2.1 released.',
        'Anthropic',
        '2026-03-22',
      ),
    ]);
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Claude 2.1');
  });

  // [unit] link fallback: no explicit link selector, title has no <a>, use container <a>
  it('should fallback to container <a> when title has no <a> and no link selector', async () => {
    const html = `<html><body>
      <div class="post-card">
        <h3 class="post-title">Title Without Link</h3>
        <a href="https://example.com/fallback">Read</a>
      </div>
    </body></html>`;
    const adapter = new AnthropicBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const config = makeConfig({
      selectors: { article: '.post-card', title: '.post-title' },
    });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://example.com/fallback');
  });
});

// [integration] feature#28 — tests real HTTP connectivity to anthropic.com/blog
describe('AnthropicBlogAdapter real integration', () => {
  it('[integration] should make real HTTP request to anthropic.com/blog and handle response', async () => {
    const { fetch: realFetch, EnvHttpProxyAgent } = await import('undici');
    const dispatcher = new EnvHttpProxyAgent();
    const proxyFetch = (url: string, opts?: any) => realFetch(url, { ...opts, dispatcher });
    const adapter = new AnthropicBlogAdapter(proxyFetch as any);

    const config: SourceConfig = {
      id: 1, name: 'anthropic-blog', type: 'model_vendor', enabled: true,
      config: {
        url: 'https://www.anthropic.com/blog',
        selectors: {
          article: 'article',
          title: 'h2',
          date: 'time',
        },
      },
      createdAt: new Date(),
    };

    try {
      const items = await adapter.fetch(config);
      // If request succeeds (200), verify parsed items
      expect(Array.isArray(items)).toBe(true);
      for (const item of items) {
        expect(item.title).toBeTruthy();
        expect(item.url).toBeTruthy();
        expect(typeof item.content).toBe('string');
        expect(item.metadata).toBeDefined();
        expect('model_name' in item.metadata).toBe(true);
        expect('release_type' in item.metadata).toBe(true);
      }
    } catch (error: unknown) {
      // If site blocks request (403/429), verify adapter throws correct error format
      const message = (error as Error).message;
      expect(message).toMatch(/Anthropic blog fetch failed: HTTP \d{3}/);
    }
  }, 15000);
});
