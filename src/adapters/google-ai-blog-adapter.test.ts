import { describe, it, expect, vi } from 'vitest';
import { GoogleAIBlogAdapter } from './google-ai-blog-adapter.js';
import type { SourceConfig } from './types.js';

// Security: N/A — adapter scrapes public web pages, no auth

function makeConfig(overrides?: Record<string, unknown>): SourceConfig {
  return {
    id: 1,
    name: 'google-ai-blog',
    type: 'model_vendor',
    enabled: true,
    config: {
      url: 'https://blog.google/technology/ai/',
      selectors: {
        article: 'div.feed-article',
        title: 'h3.feed-article-title',
        content: '.feed-article-desc',
        author: '.feed-article-author',
        date: 'time.feed-article-date',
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
  return `<div class="feed-article">
    <h3 class="feed-article-title"><a href="${href}">${title}</a></h3>
    <div class="feed-article-desc">${content}</div>
    <span class="feed-article-author">${author}</span>
    <time class="feed-article-date">${date}</time>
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

describe('GoogleAIBlogAdapter', () => {
  // [unit] T04: adapter identity
  it('should have name "google-ai-blog" and type "model_vendor"', () => {
    const adapter = new GoogleAIBlogAdapter(vi.fn());
    expect(adapter.name).toBe('google-ai-blog');
    expect(adapter.type).toBe('model_vendor');
  });

  // [unit] T01: happy path — 3 articles with model names and release types
  it('should extract 3 articles with title, url, content, and enriched metadata', async () => {
    const html = makeHtml([
      makeArticle(
        'Introducing Gemini 2.0',
        'https://blog.google/technology/ai/gemini-2',
        'We are launching Gemini 2.0, our next generation model.',
        'Google DeepMind',
        '2026-03-20',
      ),
      makeArticle(
        'Gemini 1.5 Pro update',
        'https://blog.google/technology/ai/gemini-1-5-pro-update',
        'We have improved Gemini 1.5 Pro with new capabilities.',
        'Google',
        '2026-03-19',
      ),
      makeArticle(
        'PaLM 2 research paper',
        'https://blog.google/technology/ai/palm-2-research',
        'Our latest research findings on PaLM 2.',
        'Google Research',
        '2026-03-18',
      ),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new GoogleAIBlogAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(3);

    expect(items[0].title).toBe('Introducing Gemini 2.0');
    expect(items[0].url).toBe('https://blog.google/technology/ai/gemini-2');
    expect(items[0].content).toBe('We are launching Gemini 2.0, our next generation model.');
    expect(items[0].metadata.author).toBe('Google DeepMind');
    expect(items[0].metadata.date).toBe('2026-03-20');
    expect(items[0].metadata.model_name).toBe('Gemini 2.0');
    expect(items[0].metadata.release_type).toBe('launch');

    expect(items[1].title).toBe('Gemini 1.5 Pro update');
    expect(items[1].metadata.model_name).toBe('Gemini 1.5 Pro');
    expect(items[1].metadata.release_type).toBe('update');

    expect(items[2].title).toBe('PaLM 2 research paper');
    expect(items[2].metadata.model_name).toBe('PaLM 2');
    expect(items[2].metadata.release_type).toBe('research');
  });

  // [unit] T02: custom CSS selectors
  it('should parse items using custom CSS selectors from config', async () => {
    const html = `<html><body>
      <div class="blog-post">
        <h2 class="blog-title"><a href="https://example.com/post">Custom Title</a></h2>
        <p class="blog-body">Custom content about Gemini.</p>
      </div>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new GoogleAIBlogAdapter(fetchFn);
    const config = makeConfig({
      selectors: {
        article: '.blog-post',
        title: '.blog-title',
        content: '.blog-body',
      },
    });

    const items = await adapter.fetch(config);

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Custom Title');
    expect(items[0].content).toBe('Custom content about Gemini.');
  });

  // [unit] T03: minimal selectors — only title, generic content
  it('should return defaults for optional fields with minimal selectors', async () => {
    const html = `<html><body>
      <article>
        <h3 class="title"><a href="/post">General company news</a></h3>
      </article>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new GoogleAIBlogAdapter(fetchFn);
    const config = makeConfig({
      selectors: { article: 'article', title: '.title' },
    });

    const items = await adapter.fetch(config);

    expect(items).toHaveLength(1);
    expect(items[0].content).toBe('');
    expect(items[0].metadata.author).toBeNull();
    expect(items[0].metadata.date).toBeNull();
    expect(items[0].metadata.model_name).toBeNull();
    expect(items[0].metadata.release_type).toBeNull();
  });

  // [unit] T05: config.config = null — throws
  it('should throw when config.config is null', async () => {
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: '' }),
    );
    const config: SourceConfig = {
      id: 1,
      name: 'google-ai-blog',
      type: 'model_vendor',
      enabled: true,
      config: null,
      createdAt: new Date(),
    };
    await expect(adapter.fetch(config)).rejects.toThrow(
      'Google AI blog fetch failed: no selectors configured',
    );
  });

  // [unit] T15: config.config = undefined — throws
  it('should throw when config.config is undefined', async () => {
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: '' }),
    );
    const config: SourceConfig = {
      id: 1,
      name: 'google-ai-blog',
      type: 'model_vendor',
      enabled: true,
      config: undefined as any,
      createdAt: new Date(),
    };
    await expect(adapter.fetch(config)).rejects.toThrow(
      'Google AI blog fetch failed: no selectors configured',
    );
  });

  // [unit] T06: selectors without title — throws
  it('should throw when selectors has no title', async () => {
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: '' }),
    );
    const config = makeConfig({ selectors: { content: '.body' } });
    await expect(adapter.fetch(config)).rejects.toThrow(
      'Google AI blog fetch failed: no selectors configured',
    );
  });

  // [unit] T07: HTTP 503 — throws with status
  it('should throw for HTTP 503 response', async () => {
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        text: '',
      }),
    );
    await expect(adapter.fetch(makeConfig())).rejects.toThrow(
      'Google AI blog fetch failed: HTTP 503 Service Unavailable',
    );
  });

  // [unit] T08: network error propagated
  it('should propagate network errors', async () => {
    const adapter = new GoogleAIBlogAdapter(
      vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    );
    await expect(adapter.fetch(makeConfig())).rejects.toThrow('ECONNREFUSED');
  });

  // [unit] T09: empty HTML — returns empty array
  it('should return empty array for empty HTML', async () => {
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: '<html><body></body></html>' }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // [unit] T10: article with empty title — skipped
  it('should skip articles with empty title', async () => {
    const html = `<html><body>
      <div class="feed-article">
        <h3 class="feed-article-title"><a href="https://blog.google/good">Valid Article</a></h3>
      </div>
      <div class="feed-article">
        <h3 class="feed-article-title"><a href="https://blog.google/empty"></a></h3>
      </div>
    </body></html>`;
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Valid Article');
  });

  // [unit] T11: article missing href — skipped
  it('should skip articles without href', async () => {
    const html = `<html><body>
      <div class="feed-article"><h3 class="feed-article-title">No Link Article</h3></div>
    </body></html>`;
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // [unit] T12: relative URL resolved with base origin
  it('should resolve relative URLs to absolute', async () => {
    const html = makeHtml([
      makeArticle(
        'Gemini 2.0 Flash',
        '/technology/ai/gemini-2',
        'Content about Gemini 2.0 Flash',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://blog.google/technology/ai/gemini-2');
  });

  // [unit] T13: missing URL uses default
  it('should use default URL when config has no url field', async () => {
    const fetchFn = makeFetchFn({
      ok: true,
      status: 200,
      text: makeHtml([]),
    });
    const adapter = new GoogleAIBlogAdapter(fetchFn);
    const config = makeConfig();
    (config.config as any).url = undefined;
    await adapter.fetch(config);
    expect(fetchFn).toHaveBeenCalledWith(
      'https://blog.google/technology/ai/',
      expect.objectContaining({ headers: expect.any(Object) }),
    );
  });

  // [unit] T14: custom headers merged
  it('should merge custom headers with User-Agent', async () => {
    const fetchFn = makeFetchFn({
      ok: true,
      status: 200,
      text: makeHtml([]),
    });
    const adapter = new GoogleAIBlogAdapter(fetchFn);
    const config = makeConfig({
      headers: { 'X-Custom': 'test-value' },
    });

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

  // [unit] T16: explicit link selector
  it('should use explicit link selector when provided', async () => {
    const html = `<html><body>
      <div class="feed-article">
        <h3 class="feed-article-title">Title Text</h3>
        <a class="feed-link" href="https://blog.google/linked">Read More</a>
      </div>
    </body></html>`;
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const config = makeConfig({
      selectors: {
        article: '.feed-article',
        title: '.feed-article-title',
        link: '.feed-link',
      },
    });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://blog.google/linked');
  });

  // [unit] T17: invalid base URL — graceful
  it('should handle invalid base URL gracefully', async () => {
    const html = `<html><body>
      <div class="feed-article"><h3 class="feed-article-title"><a href="/relative">Article</a></h3></div>
    </body></html>`;
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const config = makeConfig({ url: 'not-a-valid-url' });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('/relative');
  });

  // [unit] T18: unmatched optional selectors — null
  it('should return null for unmatched optional selectors', async () => {
    const html = `<html><body>
      <div class="feed-article"><h3 class="feed-article-title"><a href="https://blog.google/x">Title</a></h3></div>
    </body></html>`;
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].content).toBe('');
    expect(items[0].metadata.author).toBeNull();
    expect(items[0].metadata.date).toBeNull();
    expect(items[0].metadata.model_name).toBeNull();
    expect(items[0].metadata.release_type).toBeNull();
  });

  // [unit] T19: Gemma 2 model detection
  it('should detect Gemma 2 model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Introducing Gemma 2',
        '/technology/ai/gemma-2',
        'Our open model family.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Gemma 2');
  });

  // [unit] T20: model name detected in content only
  it('should detect model name from content when not in title', async () => {
    const html = makeHtml([
      makeArticle(
        'Company update',
        '/technology/ai/update',
        'We have improved Gemini 2.0 Flash capabilities significantly.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Gemini 2.0 Flash');
  });

  // [unit] T21: no model name — null
  it('should return null model_name when no patterns match', async () => {
    const html = makeHtml([
      makeArticle(
        'Our approach to responsible AI',
        '/technology/ai/responsible',
        'We believe in safe AI development.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBeNull();
  });

  // [unit] T22: deprecation release type
  it('should detect deprecation release_type', async () => {
    const html = makeHtml([
      makeArticle(
        'Deprecating Bard in favor of Gemini',
        '/technology/ai/bard-deprecation',
        'We are retiring the Bard brand.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBe('deprecation');
  });

  // [unit] T23: no release keywords — null
  it('should return null release_type when no keywords match', async () => {
    const html = makeHtml([
      makeArticle(
        'Team news',
        '/technology/ai/team',
        'Our engineering team is growing.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBeNull();
  });

  // [unit] T24: deprecation + launch keywords — deprecation wins
  it('should prioritize deprecation over launch when both keywords present', async () => {
    const html = makeHtml([
      makeArticle(
        'Deprecating old models and launching Gemini 2.0',
        '/technology/ai/transition',
        'We are retiring old models and introducing Gemini 2.0.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBe('deprecation');
  });

  // [unit] T25: Gemini Ultra detection
  it('should detect Gemini Ultra model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Gemini Ultra capabilities',
        '/technology/ai/gemini-ultra',
        'Our most powerful model.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Gemini Ultra');
  });

  // [unit] T26: Bard detection
  it('should detect Bard model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Bard gets new features',
        '/technology/ai/bard-update',
        'Improvements to Bard.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Bard');
  });

  // [unit] T27: generic Gemini catch-all
  it('should match generic "Gemini" when no specific version matches', async () => {
    const html = makeHtml([
      makeArticle(
        'Gemini is here',
        '/technology/ai/gemini',
        'Our AI model.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Gemini');
  });

  // [unit] T28: Gemini Nano detection
  it('should detect Gemini Nano model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Gemini Nano on-device AI',
        '/technology/ai/gemini-nano',
        'On-device inference.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Gemini Nano');
  });

  // [unit] T29: Gemma 3 detection
  it('should detect Gemma 3 model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Gemma 3 open model release',
        '/technology/ai/gemma-3',
        'Latest open model.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Gemma 3');
  });

  // [unit] T30: content whitespace trimmed
  it('should trim whitespace from content field', async () => {
    const html = `<html><body>
      <div class="feed-article">
        <h3 class="feed-article-title"><a href="/x">Title</a></h3>
        <div class="feed-article-desc">  content with spaces  </div>
      </div>
    </body></html>`;
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].content).toBe('content with spaces');
  });

  // [unit] T31: whitespace-only date — null
  it('should return null date when date selector matches only whitespace', async () => {
    const html = `<html><body>
      <div class="feed-article">
        <h3 class="feed-article-title"><a href="/x">Title</a></h3>
        <time class="feed-article-date">  </time>
      </div>
    </body></html>`;
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.date).toBeNull();
  });

  // [unit] T32: absolute URL passthrough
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
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].url).toBe('https://example.com/post');
  });

  // [unit] T33: empty article selector — falls back to "article"
  it('should use default "article" selector when selectors.article is empty', async () => {
    const html = `<html><body>
      <article>
        <h3 class="feed-article-title"><a href="/art">Article Title</a></h3>
      </article>
    </body></html>`;
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const config = makeConfig({
      selectors: { article: '', title: '.feed-article-title' },
    });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Article Title');
  });

  // [unit] T34: HTTP 500 with missing statusText
  it('should handle HTTP error when statusText is undefined', async () => {
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: false, status: 500, text: '' }),
    );
    await expect(adapter.fetch(makeConfig())).rejects.toThrow(
      'Google AI blog fetch failed: HTTP 500',
    );
  });

  // [unit] additional: Gemini 1.5 Flash detection
  it('should detect Gemini 1.5 Flash model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Gemini 1.5 Flash is now available',
        '/technology/ai/gemini-flash',
        'Our fastest model.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Gemini 1.5 Flash');
  });

  // [unit] additional: Gemini 1.5 (generic) detection
  it('should detect Gemini 1.5 model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Gemini 1.5 update',
        '/technology/ai/gemini-1-5',
        'Multi-modal improvements.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Gemini 1.5');
  });

  // [unit] additional: Gemini 2.0 Pro detection
  it('should detect Gemini 2.0 Pro model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Announcing Gemini 2.0 Pro',
        '/technology/ai/gemini-2-pro',
        'Pro-tier performance.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Gemini 2.0 Pro');
  });

  // [unit] additional: PaLM (generic) detection
  it('should detect PaLM model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'PaLM powers new features',
        '/technology/ai/palm',
        'Language model advances.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('PaLM');
  });

  // [unit] additional: Gemma (generic) detection
  it('should detect generic Gemma model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Gemma open models',
        '/technology/ai/gemma',
        'Open-weight models for everyone.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Gemma');
  });

  // [unit] additional: link fallback — container <a> when title has no <a>
  it('should fallback to container <a> when title has no <a> and no link selector', async () => {
    const html = `<html><body>
      <div class="feed-article">
        <h3 class="feed-article-title">Title Without Link</h3>
        <a href="https://example.com/fallback">Read</a>
      </div>
    </body></html>`;
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const config = makeConfig({
      selectors: { article: '.feed-article', title: '.feed-article-title' },
    });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://example.com/fallback');
  });

  // [unit] additional: launch release type
  it('should detect launch release_type', async () => {
    const html = makeHtml([
      makeArticle(
        'Introducing our new AI system',
        '/technology/ai/new-system',
        'We are rolling out our latest innovations.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBe('launch');
  });

  // [unit] additional: update release type
  it('should detect update release_type', async () => {
    const html = makeHtml([
      makeArticle(
        'Model improvements',
        '/technology/ai/improvements',
        'We have upgraded our model capabilities.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBe('update');
  });

  // [unit] additional: research release type
  it('should detect research release_type', async () => {
    const html = makeHtml([
      makeArticle(
        'New AI research',
        '/technology/ai/research-paper',
        'Our latest research paper on scaling.',
        'Google',
        '2026-03-22',
      ),
    ]);
    const adapter = new GoogleAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: html }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBe('research');
  });
});

// [integration] feature#29 — tests real HTTP connectivity to blog.google
describe('GoogleAIBlogAdapter real integration', () => {
  it('[integration] should make real HTTP request to blog.google and handle response', async () => {
    const { fetch: realFetch, EnvHttpProxyAgent } = await import('undici');
    const dispatcher = new EnvHttpProxyAgent();
    const proxyFetch = (url: string, opts?: any) => realFetch(url, { ...opts, dispatcher });
    const adapter = new GoogleAIBlogAdapter(proxyFetch as any);

    const config: SourceConfig = {
      id: 1, name: 'google-ai-blog', type: 'model_vendor', enabled: true,
      config: {
        url: 'https://blog.google/technology/ai/',
        selectors: {
          article: 'article',
          title: 'h3',
          date: 'time',
        },
      },
      createdAt: new Date(),
    };

    try {
      const items = await adapter.fetch(config);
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
      const message = (error as Error).message;
      expect(message).toMatch(/Google AI blog fetch failed: HTTP \d{3}/);
    }
  }, 15000);
});
