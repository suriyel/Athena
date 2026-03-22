import { describe, it, expect, vi } from 'vitest';
import { OpenAIBlogAdapter } from './openai-blog-adapter.js';
import type { SourceConfig } from './types.js';

// Security: N/A — adapter scrapes public web pages, no auth

function makeConfig(overrides?: Record<string, unknown>): SourceConfig {
  return {
    id: 1,
    name: 'openai-blog',
    type: 'model_vendor',
    enabled: true,
    config: {
      url: 'https://openai.com/blog',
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

describe('OpenAIBlogAdapter', () => {
  // T04: adapter identity
  it('should have name "openai-blog" and type "model_vendor"', () => {
    const adapter = new OpenAIBlogAdapter(vi.fn());
    expect(adapter.name).toBe('openai-blog');
    expect(adapter.type).toBe('model_vendor');
  });

  // T01: happy path — 3 articles with model names and release types
  it('should extract 3 articles with model_name and release_type metadata', async () => {
    const html = makeHtml([
      makeArticle(
        'Introducing GPT-5',
        'https://openai.com/blog/gpt-5',
        'We are launching GPT-5, our most capable model yet.',
        'OpenAI',
        '2026-03-22',
      ),
      makeArticle(
        'GPT-4o improvements and updates',
        'https://openai.com/blog/gpt-4o-update',
        'We have improved GPT-4o with upgraded capabilities.',
        'OpenAI',
        '2026-03-21',
      ),
      makeArticle(
        'Sora research paper published',
        'https://openai.com/blog/sora-research',
        'Our research team has published findings on Sora.',
        'OpenAI',
        '2026-03-20',
      ),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new OpenAIBlogAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(3);

    expect(items[0].title).toBe('Introducing GPT-5');
    expect(items[0].url).toBe('https://openai.com/blog/gpt-5');
    expect(items[0].content).toBe(
      'We are launching GPT-5, our most capable model yet.',
    );
    expect(items[0].metadata.author).toBe('OpenAI');
    expect(items[0].metadata.date).toBe('2026-03-22');
    expect(items[0].metadata.model_name).toBe('GPT-5');
    expect(items[0].metadata.release_type).toBe('launch');

    expect(items[1].title).toBe('GPT-4o improvements and updates');
    expect(items[1].metadata.model_name).toBe('GPT-4o');
    expect(items[1].metadata.release_type).toBe('update');

    expect(items[2].title).toBe('Sora research paper published');
    expect(items[2].metadata.model_name).toBe('Sora');
    expect(items[2].metadata.release_type).toBe('research');
  });

  // T02: custom CSS selectors from config
  it('should use custom CSS selectors from config', async () => {
    const html = `<html><body>
      <div class="blog-entry">
        <h2 class="blog-title"><a href="https://openai.com/blog/custom">Custom Post</a></h2>
        <p class="blog-body">Custom content about GPT-4</p>
        <span class="blog-writer">Author Name</span>
        <span class="blog-date">2026-03-22</span>
      </div>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new OpenAIBlogAdapter(fetchFn);

    const config = makeConfig({
      selectors: {
        article: '.blog-entry',
        title: '.blog-title',
        content: '.blog-body',
        author: '.blog-writer',
        date: '.blog-date',
      },
    });

    const items = await adapter.fetch(config);

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Custom Post');
    expect(items[0].content).toBe('Custom content about GPT-4');
    expect(items[0].metadata.author).toBe('Author Name');
    expect(items[0].metadata.date).toBe('2026-03-22');
    expect(items[0].metadata.model_name).toBe('GPT-4');
  });

  // T03: minimal selectors, generic content — defaults for optional fields
  it('should return defaults for optional fields when selectors are minimal', async () => {
    const html = `<html><body>
      <article><h2 class="title"><a href="https://openai.com/blog/general">General company news</a></h2></article>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new OpenAIBlogAdapter(fetchFn);

    const config = makeConfig({ selectors: { title: '.title' } });
    const items = await adapter.fetch(config);

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('General company news');
    expect(items[0].content).toBe('');
    expect(items[0].metadata.author).toBeNull();
    expect(items[0].metadata.date).toBeNull();
    expect(items[0].metadata.model_name).toBeNull();
    expect(items[0].metadata.release_type).toBeNull();
  });

  // T05: config.config = null — throws
  it('should throw when config.config is null', async () => {
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: '' }),
    );
    const config: SourceConfig = {
      id: 1,
      name: 'openai-blog',
      type: 'model_vendor',
      enabled: true,
      config: null,
      createdAt: new Date(),
    };
    await expect(adapter.fetch(config)).rejects.toThrow(
      'OpenAI blog fetch failed: no selectors configured',
    );
  });

  // T06: selectors without title — throws
  it('should throw when selectors has no title', async () => {
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: '' }),
    );
    const config = makeConfig({ selectors: { content: '.body' } });
    await expect(adapter.fetch(config)).rejects.toThrow(
      'OpenAI blog fetch failed: no selectors configured',
    );
  });

  // T07: HTTP 503 — throws
  it('should throw for HTTP 503 response', async () => {
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        text: '',
      }),
    );
    await expect(adapter.fetch(makeConfig())).rejects.toThrow('503');
  });

  // T08: network error propagated
  it('should propagate network errors', async () => {
    const adapter = new OpenAIBlogAdapter(
      vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    );
    await expect(adapter.fetch(makeConfig())).rejects.toThrow('ECONNREFUSED');
  });

  // T09: empty HTML returns []
  it('should return empty array for empty HTML', async () => {
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: '' }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // T10: article missing title — skipped
  it('should skip articles with empty title', async () => {
    const html = `<html><body>
      <div class="post-card">
        <h3 class="post-title"><a href="https://openai.com/blog/good">Valid Article</a></h3>
      </div>
      <div class="post-card">
        <h3 class="post-title"><a href="https://openai.com/blog/empty"></a></h3>
      </div>
    </body></html>`;
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Valid Article');
  });

  // T11: article missing href — skipped
  it('should skip articles without href', async () => {
    const html = `<html><body>
      <div class="post-card"><h3 class="post-title">No Link Article</h3></div>
    </body></html>`;
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // T12: relative URL resolved
  it('should resolve relative URLs to absolute', async () => {
    const html = makeHtml([
      makeArticle(
        'GPT-5 Launch',
        '/blog/gpt-5',
        'Content about GPT-5',
        'OpenAI',
        '2026-03-22',
      ),
    ]);
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://openai.com/blog/gpt-5');
  });

  // T13: missing URL in config — uses default
  it('should use default URL when config has no url field', async () => {
    const fetchFn = makeFetchFn({
      ok: true,
      status: 200,
      text: makeHtml([]),
    });
    const adapter = new OpenAIBlogAdapter(fetchFn);
    const config = makeConfig();
    (config.config as any).url = undefined;
    await adapter.fetch(config);
    expect(fetchFn).toHaveBeenCalledWith(
      'https://openai.com/blog',
      expect.objectContaining({ headers: expect.any(Object) }),
    );
  });

  // T14: custom headers merged
  it('should merge custom headers from config', async () => {
    const fetchFn = makeFetchFn({
      ok: true,
      status: 200,
      text: makeHtml([]),
    });
    const adapter = new OpenAIBlogAdapter(fetchFn);
    const config = makeConfig({ headers: { 'X-Custom': 'test-value' } });
    await adapter.fetch(config);
    expect(fetchFn).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          'User-Agent': 'Mozilla/5.0 (compatible; Athena/1.0)',
          'X-Custom': 'test-value',
        }),
      }),
    );
  });

  // T15: config.config = undefined — throws
  it('should throw when config.config is undefined', async () => {
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: '' }),
    );
    const config: SourceConfig = {
      id: 1,
      name: 'openai-blog',
      type: 'model_vendor',
      enabled: true,
      config: undefined as any,
      createdAt: new Date(),
    };
    await expect(adapter.fetch(config)).rejects.toThrow(
      'OpenAI blog fetch failed: no selectors configured',
    );
  });

  // T16: explicit link selector
  it('should use explicit link selector when provided', async () => {
    const html = `<html><body>
      <div class="post-card">
        <h3 class="post-title">Title Text</h3>
        <a class="post-link" href="https://openai.com/blog/linked">Read More</a>
      </div>
    </body></html>`;
    const adapter = new OpenAIBlogAdapter(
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
    expect(items[0].url).toBe('https://openai.com/blog/linked');
  });

  // T17: invalid base URL fallback
  it('should handle invalid base URL gracefully', async () => {
    const html = `<html><body>
      <div class="post-card"><h3 class="post-title"><a href="/relative">Article</a></h3></div>
    </body></html>`;
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const config = makeConfig({ url: 'not-a-valid-url' });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('/relative');
  });

  // T18: selectors match nothing for optional fields
  it('should return null for author/date/model_name/release_type when selectors match nothing', async () => {
    const html = `<html><body>
      <div class="post-card"><h3 class="post-title"><a href="https://openai.com/blog/x">Title</a></h3></div>
    </body></html>`;
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].metadata.author).toBeNull();
    expect(items[0].metadata.date).toBeNull();
    expect(items[0].metadata.model_name).toBeNull();
    expect(items[0].metadata.release_type).toBeNull();
  });

  // T19: "o3" model detected in title
  it('should detect model_name "o3" from title', async () => {
    const html = makeHtml([
      makeArticle(
        'Introducing o3',
        'https://openai.com/blog/o3',
        'Our new reasoning model.',
        'OpenAI',
        '2026-03-22',
      ),
    ]);
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('o3');
  });

  // T20: model detected in content only, not title
  it('should detect model_name from content when not in title', async () => {
    const html = makeHtml([
      makeArticle(
        'Company update',
        'https://openai.com/blog/update',
        'Today we announce GPT-4o mini improvements to our platform.',
        'OpenAI',
        '2026-03-22',
      ),
    ]);
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('GPT-4o');
  });

  // T20b: DALL-E version extraction
  it('should extract DALL-E with version number from content', async () => {
    const html = makeHtml([
      makeArticle(
        'Introducing DALL-E 3',
        'https://openai.com/blog/dall-e-3',
        'Our latest image generation model.',
        'OpenAI',
        '2026-03-22',
      ),
    ]);
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('DALL-E 3');
  });

  // T21: no model name in text — returns null
  it('should return null model_name when no model pattern matches', async () => {
    const html = makeHtml([
      makeArticle(
        'Our approach to AI safety',
        'https://openai.com/blog/safety',
        'We believe in safe and responsible AI development.',
        'OpenAI',
        '2026-03-22',
      ),
    ]);
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBeNull();
  });

  // T22: "deprecation" release type detected
  it('should detect release_type "deprecation" from title', async () => {
    const html = makeHtml([
      makeArticle(
        'Deprecating GPT-3.5 Turbo',
        'https://openai.com/blog/deprecation',
        'We are sunsetting the older model.',
        'OpenAI',
        '2026-03-22',
      ),
    ]);
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBe('deprecation');
  });

  // T23: no release keywords — returns null
  it('should return null release_type when no keywords match', async () => {
    const html = makeHtml([
      makeArticle(
        'Team news',
        'https://openai.com/blog/team',
        'Our team is growing with new hires.',
        'OpenAI',
        '2026-03-22',
      ),
    ]);
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBeNull();
  });

  // T24: deprecation + launch keywords — deprecation wins (first pattern)
  it('should return "deprecation" when both deprecation and launch keywords present', async () => {
    const html = makeHtml([
      makeArticle(
        'Deprecating old models and launching new ones',
        'https://openai.com/blog/transition',
        'We are retiring old models and introducing replacements.',
        'OpenAI',
        '2026-03-22',
      ),
    ]);
    const adapter = new OpenAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBe('deprecation');
  });
});

// [integration] feature#27 — tests real HTTP connectivity to openai.com/blog
describe('OpenAIBlogAdapter real integration', () => {
  it('[integration] should make real HTTP request to openai.com/blog and handle response', async () => {
    const { fetch: realFetch, EnvHttpProxyAgent } = await import('undici');
    const dispatcher = new EnvHttpProxyAgent();
    const proxyFetch = (url: string, opts?: any) => realFetch(url, { ...opts, dispatcher });
    const adapter = new OpenAIBlogAdapter(proxyFetch as any);

    const config: SourceConfig = {
      id: 1, name: 'openai-blog', type: 'model_vendor', enabled: true,
      config: {
        url: 'https://openai.com/blog',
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
      expect(message).toMatch(/OpenAI blog fetch failed: HTTP \d{3}/);
    }
  }, 15000);
});
