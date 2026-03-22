import { describe, it, expect, vi } from 'vitest';
import { TechCrunchAdapter } from './techcrunch-adapter.js';
import type { SourceConfig } from './types.js';

// Security: N/A — adapter scrapes public web pages, no auth

function makeConfig(overrides?: Record<string, unknown>): SourceConfig {
  return {
    id: 1,
    name: 'techcrunch',
    type: 'news',
    enabled: true,
    config: {
      url: 'https://techcrunch.com/category/artificial-intelligence/',
      selectors: {
        article: 'article.post-card',
        title: 'h2.post-title',
        content: '.post-excerpt',
        author: '.post-author',
        date: 'time.post-date',
      },
      ...overrides,
    },
    createdAt: new Date(),
  };
}

function makeArticle(title: string, href: string, content: string, author: string, date: string): string {
  return `<article class="post-card">
    <h2 class="post-title"><a href="${href}">${title}</a></h2>
    <div class="post-excerpt">${content}</div>
    <span class="post-author">${author}</span>
    <time class="post-date">${date}</time>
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

describe('TechCrunchAdapter', () => {
  // T14: adapter identity
  it('should have name "techcrunch" and type "news"', () => {
    const adapter = new TechCrunchAdapter(vi.fn());
    expect(adapter.name).toBe('techcrunch');
    expect(adapter.type).toBe('news');
  });

  // T1: happy path — 3 articles extracted with all fields
  it('should extract 3 articles with all fields', async () => {
    const html = makeHtml([
      makeArticle('AI Revolution', 'https://techcrunch.com/ai-revolution', 'AI is transforming...', 'Jane Doe', '2026-03-22'),
      makeArticle('Startup Funding', 'https://techcrunch.com/startup-funding', 'VC landscape...', 'John Smith', '2026-03-21'),
      makeArticle('Robot Update', 'https://techcrunch.com/robot-update', 'Robots advancing...', 'Alice', '2026-03-20'),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new TechCrunchAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(3);
    expect(items[0].title).toBe('AI Revolution');
    expect(items[0].url).toBe('https://techcrunch.com/ai-revolution');
    expect(items[0].content).toBe('AI is transforming...');
    expect(items[0].metadata).toEqual({ author: 'Jane Doe', date: '2026-03-22' });
    expect(items[1].title).toBe('Startup Funding');
    expect(items[1].metadata.author).toBe('John Smith');
    expect(items[2].title).toBe('Robot Update');
  });

  // T2: custom selectors from config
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
    const adapter = new TechCrunchAdapter(fetchFn);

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
  });

  // T3: minimal selectors — only title, optional fields default
  it('should return defaults for optional fields when selectors are minimal', async () => {
    const html = `<html><body>
      <article><h2 class="title"><a href="https://example.com/a">Minimal</a></h2></article>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new TechCrunchAdapter(fetchFn);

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

  // T4: missing selectors in config — throws
  it('should throw when selectors are missing from config', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: '' });
    const adapter = new TechCrunchAdapter(fetchFn);

    const config: SourceConfig = {
      id: 1, name: 'techcrunch', type: 'news', enabled: true,
      config: { url: 'https://techcrunch.com/' },
      createdAt: new Date(),
    };

    await expect(adapter.fetch(config)).rejects.toThrow('no selectors configured');
  });

  // T5: selectors present but title missing — throws
  it('should throw when selectors.title is missing', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: '' });
    const adapter = new TechCrunchAdapter(fetchFn);

    const config = makeConfig({
      selectors: { content: '.body' },
    });

    await expect(adapter.fetch(config)).rejects.toThrow('no selectors configured');
  });

  // T6: HTTP 503 — throws
  it('should throw for HTTP 503 response', async () => {
    const fetchFn = makeFetchFn({ ok: false, status: 503, statusText: 'Service Unavailable', text: '' });
    const adapter = new TechCrunchAdapter(fetchFn);

    await expect(adapter.fetch(makeConfig())).rejects.toThrow('503');
  });

  // T7: network error propagated
  it('should propagate network errors', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const adapter = new TechCrunchAdapter(fetchFn);

    await expect(adapter.fetch(makeConfig())).rejects.toThrow('ECONNREFUSED');
  });

  // T8: empty HTML returns []
  it('should return empty array for empty HTML', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: '' });
    const adapter = new TechCrunchAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // T9: article missing title — skipped
  it('should skip articles with empty title', async () => {
    const html = `<html><body>
      <article class="post-card">
        <h2 class="post-title"><a href="https://example.com/good">Good Article</a></h2>
        <div class="post-excerpt">Content</div>
      </article>
      <article class="post-card">
        <h2 class="post-title"><a href="https://example.com/empty"></a></h2>
        <div class="post-excerpt">No title</div>
      </article>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new TechCrunchAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Good Article');
  });

  // T10: article missing href — skipped
  it('should skip articles without href', async () => {
    const html = `<html><body>
      <article class="post-card">
        <h2 class="post-title">No Link Article</h2>
        <div class="post-excerpt">Content</div>
      </article>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new TechCrunchAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // T11: no URL in config — uses default
  it('should use default URL when config has no url field', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: makeHtml([]) });
    const adapter = new TechCrunchAdapter(fetchFn);

    const config = makeConfig();
    (config.config as any).url = undefined;
    await adapter.fetch(config);

    expect(fetchFn).toHaveBeenCalledWith(
      'https://techcrunch.com/category/artificial-intelligence/',
      expect.objectContaining({ headers: expect.any(Object) })
    );
  });

  // T12: relative URL resolved to absolute
  it('should resolve relative URLs to absolute', async () => {
    const html = makeHtml([
      makeArticle('Relative Post', '/2026/03/relative-post', 'Content', 'Author', '2026-03-22'),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new TechCrunchAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(1);
    expect(items[0].url).toMatch(/^https?:\/\//);
    expect(items[0].url).toContain('/2026/03/relative-post');
  });

  // T13: selector matches nothing — null metadata
  it('should return null for author/date when selectors match nothing', async () => {
    const html = `<html><body>
      <article class="post-card">
        <h2 class="post-title"><a href="https://example.com/no-meta">No Meta</a></h2>
        <div class="post-excerpt">Content here</div>
      </article>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new TechCrunchAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(1);
    expect(items[0].metadata.author).toBeNull();
    expect(items[0].metadata.date).toBeNull();
  });

  // T15: config.config = null throws (no selectors)
  it('should throw when config.config is null', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: '' });
    const adapter = new TechCrunchAdapter(fetchFn);

    const config: SourceConfig = {
      id: 1, name: 'techcrunch', type: 'news', enabled: true,
      config: null,
      createdAt: new Date(),
    };

    await expect(adapter.fetch(config)).rejects.toThrow('no selectors configured');
  });

  // T16: config headers merged with User-Agent
  it('should merge custom headers from config', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: makeHtml([]) });
    const adapter = new TechCrunchAdapter(fetchFn);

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
});

// [integration] feature#21 — fetches real TechCrunch page
describe('TechCrunchAdapter real integration', () => {
  it('[integration] should fetch and parse real TechCrunch AI page', async () => {
    const { fetch: realFetch, EnvHttpProxyAgent } = await import('undici');
    const dispatcher = new EnvHttpProxyAgent();
    const proxyFetch = (url: string, opts?: any) => realFetch(url, { ...opts, dispatcher });
    const adapter = new TechCrunchAdapter(proxyFetch as any);

    const config: SourceConfig = {
      id: 1, name: 'techcrunch', type: 'news', enabled: true,
      config: {
        url: 'https://techcrunch.com/category/artificial-intelligence/',
        selectors: {
          article: 'li.wp-block-post',
          title: 'h3',
          author: 'a[href*="/author/"]',
          date: 'time',
        },
      },
      createdAt: new Date(),
    };
    const items = await adapter.fetch(config);

    // TechCrunch AI page should have articles
    expect(items.length).toBeGreaterThan(0);
    const first = items[0];
    expect(first.title).toBeTruthy();
    expect(first.url).toMatch(/^https:\/\/techcrunch\.com\//);
    expect(first.metadata.author).toBeTruthy();
    expect(first.metadata.date).toBeTruthy();
  }, 15000);
});
