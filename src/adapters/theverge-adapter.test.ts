import { describe, it, expect, vi } from 'vitest';
import { TheVergeAdapter } from './theverge-adapter.js';
import type { SourceConfig } from './types.js';

// Security: N/A — adapter scrapes public web pages, no auth

function makeConfig(overrides?: Record<string, unknown>): SourceConfig {
  return {
    id: 1,
    name: 'theverge',
    type: 'news',
    enabled: true,
    config: {
      url: 'https://www.theverge.com/ai-artificial-intelligence',
      selectors: {
        article: 'div.article-card',
        title: 'h2.article-title',
        content: '.article-excerpt',
        author: '.article-author',
        date: 'time.article-date',
      },
      ...overrides,
    },
    createdAt: new Date(),
  };
}

function makeArticle(title: string, href: string, content: string, author: string, date: string): string {
  return `<div class="article-card">
    <h2 class="article-title"><a href="${href}">${title}</a></h2>
    <div class="article-excerpt">${content}</div>
    <span class="article-author">${author}</span>
    <time class="article-date">${date}</time>
  </div>`;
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

describe('TheVergeAdapter', () => {
  // T04: adapter identity
  it('should have name "theverge" and type "news"', () => {
    const adapter = new TheVergeAdapter(vi.fn());
    expect(adapter.name).toBe('theverge');
    expect(adapter.type).toBe('news');
  });

  // T01: happy path — 3 articles extracted with all fields
  it('should extract 3 articles with all fields', async () => {
    const html = makeHtml([
      makeArticle('AI Gets Smarter', 'https://www.theverge.com/ai-gets-smarter', 'AI advances rapidly...', 'Alice Johnson', '2026-03-22'),
      makeArticle('Tech Roundup', 'https://www.theverge.com/tech-roundup', 'Weekly tech news...', 'Bob Smith', '2026-03-21'),
      makeArticle('Robot Arms Race', 'https://www.theverge.com/robot-arms', 'Robots in the wild...', 'Charlie Lee', '2026-03-20'),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new TheVergeAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(3);
    expect(items[0].title).toBe('AI Gets Smarter');
    expect(items[0].url).toBe('https://www.theverge.com/ai-gets-smarter');
    expect(items[0].content).toBe('AI advances rapidly...');
    expect(items[0].metadata).toEqual({ author: 'Alice Johnson', date: '2026-03-22' });
    expect(items[1].title).toBe('Tech Roundup');
    expect(items[1].metadata.author).toBe('Bob Smith');
    expect(items[2].title).toBe('Robot Arms Race');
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
    const adapter = new TheVergeAdapter(fetchFn);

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
    const adapter = new TheVergeAdapter(fetchFn);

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
    const adapter = new TheVergeAdapter(fetchFn);

    const config: SourceConfig = {
      id: 1, name: 'theverge', type: 'news', enabled: true,
      config: null,
      createdAt: new Date(),
    };

    await expect(adapter.fetch(config)).rejects.toThrow('no selectors configured');
  });

  // T06: selectors present but title missing — throws
  it('should throw when selectors has no title', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: '' });
    const adapter = new TheVergeAdapter(fetchFn);

    const config = makeConfig({
      selectors: { content: '.body' },
    });

    await expect(adapter.fetch(config)).rejects.toThrow('no selectors configured');
  });

  // T07: HTTP 503 — throws with status code
  it('should throw for HTTP 503 response', async () => {
    const fetchFn = makeFetchFn({ ok: false, status: 503, statusText: 'Service Unavailable', text: '' });
    const adapter = new TheVergeAdapter(fetchFn);

    await expect(adapter.fetch(makeConfig())).rejects.toThrow('503');
  });

  // T08: network error propagated
  it('should propagate network errors', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error('ECONNREFUSED'));
    const adapter = new TheVergeAdapter(fetchFn);

    await expect(adapter.fetch(makeConfig())).rejects.toThrow('ECONNREFUSED');
  });

  // T09: empty HTML returns []
  it('should return empty array for empty HTML', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: '' });
    const adapter = new TheVergeAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // T10: article missing title — skipped
  it('should skip articles with empty title', async () => {
    const html = `<html><body>
      <div class="article-card">
        <h2 class="article-title"><a href="https://example.com/good">Good Article</a></h2>
        <div class="article-excerpt">Content</div>
      </div>
      <div class="article-card">
        <h2 class="article-title"><a href="https://example.com/empty"></a></h2>
        <div class="article-excerpt">No title</div>
      </div>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new TheVergeAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Good Article');
  });

  // T11: article missing href — skipped
  it('should skip articles without href', async () => {
    const html = `<html><body>
      <div class="article-card">
        <h2 class="article-title">No Link Article</h2>
        <div class="article-excerpt">Content</div>
      </div>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new TheVergeAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // T12: relative URL resolved to absolute
  it('should resolve relative URLs to absolute', async () => {
    const html = makeHtml([
      makeArticle('Relative Post', '/2026/ai-post', 'Content', 'Author', '2026-03-22'),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new TheVergeAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://www.theverge.com/2026/ai-post');
  });

  // T13: missing URL in config — uses default
  it('should use default URL when config has no url field', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: makeHtml([]) });
    const adapter = new TheVergeAdapter(fetchFn);

    const config = makeConfig();
    (config.config as any).url = undefined;
    await adapter.fetch(config);

    expect(fetchFn).toHaveBeenCalledWith(
      'https://www.theverge.com/ai-artificial-intelligence',
      expect.objectContaining({ headers: expect.any(Object) })
    );
  });

  // T14: custom headers merged with User-Agent
  it('should merge custom headers from config', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: makeHtml([]) });
    const adapter = new TheVergeAdapter(fetchFn);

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
    const adapter = new TheVergeAdapter(fetchFn);

    const config: SourceConfig = {
      id: 1, name: 'theverge', type: 'news', enabled: true,
      config: undefined as any,
      createdAt: new Date(),
    };

    await expect(adapter.fetch(config)).rejects.toThrow('no selectors configured');
  });

  // T16a: explicit link selector
  it('should use explicit link selector when provided', async () => {
    const html = `<html><body>
      <div class="article-card">
        <h2 class="article-title">Title Here</h2>
        <a class="article-link" href="https://example.com/linked">Read more</a>
        <div class="article-excerpt">Content</div>
      </div>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new TheVergeAdapter(fetchFn);

    const config = makeConfig({
      selectors: {
        article: '.article-card',
        title: '.article-title',
        link: '.article-link',
        content: '.article-excerpt',
      },
    });

    const items = await adapter.fetch(config);

    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://example.com/linked');
  });

  // T16b: invalid base URL — baseOrigin falls back to empty string
  it('should handle invalid base URL gracefully', async () => {
    const html = `<html><body>
      <div class="article-card">
        <h2 class="article-title"><a href="/relative-path">Post</a></h2>
      </div>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new TheVergeAdapter(fetchFn);

    const config = makeConfig({ url: 'not-a-valid-url' });

    const items = await adapter.fetch(config);

    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('/relative-path');
  });

  // T16: selectors match nothing for optional fields — null metadata
  it('should return null for author/date when selectors match nothing', async () => {
    const html = `<html><body>
      <div class="article-card">
        <h2 class="article-title"><a href="https://example.com/no-meta">No Meta</a></h2>
        <div class="article-excerpt">Content here</div>
      </div>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new TheVergeAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(1);
    expect(items[0].metadata.author).toBeNull();
    expect(items[0].metadata.date).toBeNull();
  });
});

// [integration] feature#22 — fetches real The Verge page
describe('TheVergeAdapter real integration', () => {
  it('[integration] should fetch and parse real The Verge AI page', async () => {
    const { fetch: realFetch, EnvHttpProxyAgent } = await import('undici');
    const dispatcher = new EnvHttpProxyAgent();
    const proxyFetch = (url: string, opts?: any) => realFetch(url, { ...opts, dispatcher });
    const adapter = new TheVergeAdapter(proxyFetch as any);

    const config: SourceConfig = {
      id: 1, name: 'theverge', type: 'news', enabled: true,
      config: {
        url: 'https://www.theverge.com/ai-artificial-intelligence',
        selectors: {
          article: 'div.duet--content-cards--content-card',
          title: 'a',
          content: 'p.duet--article--dangerously-set-cms-markup',
          date: 'time',
        },
      },
      createdAt: new Date(),
    };
    const items = await adapter.fetch(config);

    expect(items.length).toBeGreaterThan(0);
    const first = items[0];
    expect(first.title).toBeTruthy();
    expect(first.url).toMatch(/^https:\/\//);
    expect(typeof first.content).toBe('string');
    expect(first.metadata).toBeDefined();
  }, 15000);
});
