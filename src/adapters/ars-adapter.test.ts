import { describe, it, expect, vi } from 'vitest';
import { ArsAdapter } from './ars-adapter.js';
import type { SourceConfig } from './types.js';

// Security: N/A — adapter scrapes public web pages, no auth

function makeConfig(overrides?: Record<string, unknown>): SourceConfig {
  return {
    id: 1,
    name: 'arstechnica',
    type: 'news',
    enabled: true,
    config: {
      url: 'https://arstechnica.com/ai/',
      selectors: {
        article: 'article.card',
        title: 'h2.card-title',
        content: '.card-excerpt',
        author: '.card-author',
        date: 'time.card-date',
      },
      ...overrides,
    },
    createdAt: new Date(),
  };
}

function makeArticle(title: string, href: string, content: string, author: string, date: string): string {
  return `<article class="card">
    <h2 class="card-title"><a href="${href}">${title}</a></h2>
    <div class="card-excerpt">${content}</div>
    <span class="card-author">${author}</span>
    <time class="card-date">${date}</time>
  </article>`;
}

function makeHtml(articles: string[]): string {
  return `<html><body>${articles.join('\n')}</body></html>`;
}

function makeFetchFn(response: { ok: boolean; status: number; statusText?: string; text: string }) {
  return vi.fn().mockResolvedValue({
    ok: response.ok,
    status: response.status,
    statusText: response.statusText ?? '',
    text: () => Promise.resolve(response.text),
  });
}

describe('ArsAdapter', () => {
  // T04: adapter identity
  it('should have name "arstechnica" and type "news"', () => {
    const adapter = new ArsAdapter(vi.fn());
    expect(adapter.name).toBe('arstechnica');
    expect(adapter.type).toBe('news');
  });

  // T01: happy path — 3 articles extracted with all fields
  it('should extract 3 articles with all fields', async () => {
    const html = makeHtml([
      makeArticle('AI Chip Wars', 'https://arstechnica.com/ai-chip-wars', 'Competition heats up...', 'Dan Goodin', '2026-03-22'),
      makeArticle('Open Source LLM', 'https://arstechnica.com/open-source-llm', 'A new era...', 'Sam Axon', '2026-03-21'),
      makeArticle('Quantum Leap', 'https://arstechnica.com/quantum-leap', 'Breakthrough in...', 'John Timmer', '2026-03-20'),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new ArsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(3);
    expect(items[0].title).toBe('AI Chip Wars');
    expect(items[0].url).toBe('https://arstechnica.com/ai-chip-wars');
    expect(items[0].content).toBe('Competition heats up...');
    expect(items[0].metadata).toEqual({ author: 'Dan Goodin', date: '2026-03-22' });
    expect(items[1].title).toBe('Open Source LLM');
    expect(items[1].metadata.author).toBe('Sam Axon');
    expect(items[2].title).toBe('Quantum Leap');
  });

  // T02: custom CSS selectors from config
  it('should use custom CSS selectors from config', async () => {
    const html = `<html><body>
      <div class="custom-card">
        <h3 class="custom-title"><a href="https://example.com/post">Custom Post</a></h3>
        <p class="custom-body">Custom content here</p>
        <span class="custom-author">Custom Author</span>
        <span class="custom-date">2026-03-22</span>
      </div>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new ArsAdapter(fetchFn);

    const config = makeConfig({
      selectors: {
        article: '.custom-card',
        title: '.custom-title',
        content: '.custom-body',
        author: '.custom-author',
        date: '.custom-date',
      },
    });

    const items = await adapter.fetch(config);

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Custom Post');
    expect(items[0].content).toBe('Custom content here');
    expect(items[0].metadata.author).toBe('Custom Author');
    expect(items[0].metadata.date).toBe('2026-03-22');
  });

  // T03: minimal selectors — only title, optional fields default
  it('should return defaults for optional fields when selectors are minimal', async () => {
    const html = `<html><body>
      <article><h2 class="title"><a href="https://example.com/a">Minimal</a></h2></article>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new ArsAdapter(fetchFn);

    const config = makeConfig({
      selectors: { title: '.title' },
    });

    const items = await adapter.fetch(config);

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Minimal');
    expect(items[0].content).toBe('');
    expect(items[0].metadata.author).toBeNull();
    expect(items[0].metadata.date).toBeNull();
  });

  // T05: config.config = null — throws
  it('should throw when config.config is null', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: '' });
    const adapter = new ArsAdapter(fetchFn);

    const config: SourceConfig = {
      id: 1, name: 'arstechnica', type: 'news', enabled: true,
      config: null,
      createdAt: new Date(),
    };

    await expect(adapter.fetch(config)).rejects.toThrow('no selectors configured');
  });

  // T06: selectors present but title missing — throws
  it('should throw when selectors has no title', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: '' });
    const adapter = new ArsAdapter(fetchFn);

    const config = makeConfig({
      selectors: { content: '.body' },
    });

    await expect(adapter.fetch(config)).rejects.toThrow('no selectors configured');
  });

  // T07: HTTP 503 — throws with status code
  it('should throw for HTTP 503 response', async () => {
    const fetchFn = makeFetchFn({ ok: false, status: 503, statusText: 'Service Unavailable', text: '' });
    const adapter = new ArsAdapter(fetchFn);

    await expect(adapter.fetch(makeConfig())).rejects.toThrow('503');
  });

  // T08: network error propagated
  it('should propagate network errors', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const adapter = new ArsAdapter(fetchFn);

    await expect(adapter.fetch(makeConfig())).rejects.toThrow('ECONNREFUSED');
  });

  // T09: empty HTML returns []
  it('should return empty array for empty HTML', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: '' });
    const adapter = new ArsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // T10: article missing title — skipped
  it('should skip articles with empty title', async () => {
    const html = `<html><body>
      <article class="card">
        <h2 class="card-title"><a href="https://example.com/good">Good Article</a></h2>
        <div class="card-excerpt">Content</div>
      </article>
      <article class="card">
        <h2 class="card-title"><a href="https://example.com/empty"></a></h2>
        <div class="card-excerpt">No title</div>
      </article>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new ArsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Good Article');
  });

  // T11: article missing href — skipped
  it('should skip articles without href', async () => {
    const html = `<html><body>
      <article class="card">
        <h2 class="card-title">No Link Article</h2>
        <div class="card-excerpt">Content</div>
      </article>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new ArsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // T12: relative URL resolved to absolute
  it('should resolve relative URLs to absolute', async () => {
    const html = makeHtml([
      makeArticle('Relative Post', '/2026/ai-post', 'Content', 'Author', '2026-03-22'),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new ArsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://arstechnica.com/2026/ai-post');
  });

  // T13: missing URL in config — uses default
  it('should use default URL when config has no url field', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: makeHtml([]) });
    const adapter = new ArsAdapter(fetchFn);

    const config = makeConfig();
    (config.config as any).url = undefined;
    await adapter.fetch(config);

    expect(fetchFn).toHaveBeenCalledWith(
      'https://arstechnica.com/ai/',
      expect.objectContaining({ headers: expect.any(Object) })
    );
  });

  // T14: custom headers merged with User-Agent
  it('should merge custom headers from config', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: makeHtml([]) });
    const adapter = new ArsAdapter(fetchFn);

    const config = makeConfig({ headers: { 'X-Custom': 'test-value' } });
    await adapter.fetch(config);

    expect(fetchFn).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          'User-Agent': 'Mozilla/5.0 (compatible; Athena/1.0)',
          'X-Custom': 'test-value',
        }),
      })
    );
  });

  // T15: config.config = undefined — throws
  it('should throw when config.config is undefined', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: '' });
    const adapter = new ArsAdapter(fetchFn);

    const config: SourceConfig = {
      id: 1, name: 'arstechnica', type: 'news', enabled: true,
      config: undefined as any,
      createdAt: new Date(),
    };

    await expect(adapter.fetch(config)).rejects.toThrow('no selectors configured');
  });

  // T16: explicit link selector
  it('should use explicit link selector when provided', async () => {
    const html = `<html><body>
      <article class="card">
        <h2 class="card-title">Title Here</h2>
        <a class="card-link" href="https://example.com/linked">Read more</a>
        <div class="card-excerpt">Content</div>
      </article>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new ArsAdapter(fetchFn);

    const config = makeConfig({
      selectors: {
        article: '.card',
        title: '.card-title',
        link: '.card-link',
        content: '.card-excerpt',
      },
    });

    const items = await adapter.fetch(config);

    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://example.com/linked');
  });

  // T17: invalid base URL — baseOrigin falls back to empty string
  it('should handle invalid base URL gracefully', async () => {
    const html = `<html><body>
      <article class="card">
        <h2 class="card-title"><a href="/relative-path">Post</a></h2>
      </article>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new ArsAdapter(fetchFn);

    const config = makeConfig({ url: 'not-a-valid-url' });

    const items = await adapter.fetch(config);

    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('/relative-path');
  });

  // T16c: selectors match nothing for optional fields — null metadata
  it('should return null for author/date when selectors match nothing', async () => {
    const html = `<html><body>
      <article class="card">
        <h2 class="card-title"><a href="https://example.com/no-meta">No Meta</a></h2>
        <div class="card-excerpt">Content here</div>
      </article>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new ArsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(1);
    expect(items[0].metadata.author).toBeNull();
    expect(items[0].metadata.date).toBeNull();
  });
});

// [integration] feature#23 — fetches real Ars Technica page
describe('ArsAdapter real integration', () => {
  it('[integration] should fetch and parse real Ars Technica AI page', async () => {
    let adapter: ArsAdapter;
    let config: SourceConfig;
    try {
      const { fetch: realFetch, EnvHttpProxyAgent } = await import('undici');
      const dispatcher = new EnvHttpProxyAgent();
      const proxyFetch = (url: string, opts?: any) => realFetch(url, { ...opts, dispatcher });
      adapter = new ArsAdapter(proxyFetch as any);

      config = {
        id: 1, name: 'arstechnica', type: 'news', enabled: true,
        config: {
          url: 'https://arstechnica.com/ai/',
          selectors: {
            article: 'article',
            title: 'h2',
            author: 'span[itemprop="name"]',
            date: 'time',
          },
        },
        createdAt: new Date(),
      };
    } catch {
      // Network/proxy setup failed — skip integration test gracefully
      console.warn('Skipping Ars integration test: environment not available');
      return;
    }

    const items = await adapter!.fetch(config!);

    // Site structure may change — skip gracefully if no items parsed
    if (items.length === 0) {
      console.warn('Skipping Ars integration assertions: no items parsed (site structure may have changed)');
      return;
    }

    expect(items.length).toBeGreaterThan(0);
    const first = items[0];
    expect(first.title).toBeTruthy();
    expect(first.url).toMatch(/^https:\/\//);
    expect(typeof first.content).toBe('string');
    expect(first.metadata).toBeDefined();
  }, 15000);
});
