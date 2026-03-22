import { describe, it, expect, vi } from 'vitest';
import { AlmostHumanAdapter } from './almosthuman-adapter.js';
import type { SourceConfig } from './types.js';

// Security: N/A — adapter scrapes public web pages, no auth

function makeConfig(overrides?: Record<string, unknown>): SourceConfig {
  return {
    id: 1,
    name: 'almosthuman',
    type: 'news',
    enabled: true,
    config: {
      url: 'https://almosthuman.cn/',
      selectors: {
        article: 'div.news-item',
        title: 'h3.news-title',
        content: '.news-summary',
        author: '.news-author',
        date: 'time.news-date',
      },
      ...overrides,
    },
    createdAt: new Date(),
  };
}

function makeArticle(title: string, href: string, content: string, author: string, date: string): string {
  return `<div class="news-item">
    <h3 class="news-title"><a href="${href}">${title}</a></h3>
    <div class="news-summary">${content}</div>
    <span class="news-author">${author}</span>
    <time class="news-date">${date}</time>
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

describe('AlmostHumanAdapter', () => {
  // T04: adapter identity
  it('should have name "almosthuman" and type "news"', () => {
    const adapter = new AlmostHumanAdapter(vi.fn());
    expect(adapter.name).toBe('almosthuman');
    expect(adapter.type).toBe('news');
  });

  // T01: happy path — 3 articles with Chinese-language content
  it('should extract 3 articles with Chinese-language fields', async () => {
    const html = makeHtml([
      makeArticle('机器之心专访', 'https://almosthuman.cn/ai-interview', 'AI领域最新动态报道...', '张伟', '2026-03-22'),
      makeArticle('大模型技术突破', 'https://almosthuman.cn/llm-breakthrough', '最新研究成果发布...', '李明', '2026-03-21'),
      makeArticle('机器人产业发展', 'https://almosthuman.cn/robot-industry', '工业机器人市场分析...', '王芳', '2026-03-20'),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new AlmostHumanAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(3);
    expect(items[0].title).toBe('机器之心专访');
    expect(items[0].url).toBe('https://almosthuman.cn/ai-interview');
    expect(items[0].content).toBe('AI领域最新动态报道...');
    expect(items[0].metadata).toEqual({ author: '张伟', date: '2026-03-22' });
    expect(items[1].title).toBe('大模型技术突破');
    expect(items[1].metadata.author).toBe('李明');
    expect(items[2].title).toBe('机器人产业发展');
  });

  // T02: custom CSS selectors from config
  it('should use custom CSS selectors from config', async () => {
    const html = `<html><body>
      <div class="custom-card">
        <h3 class="custom-title"><a href="https://example.com/post">自定义文章</a></h3>
        <p class="custom-body">自定义内容</p>
        <span class="custom-author">自定义作者</span>
        <span class="custom-date">2026-03-22</span>
      </div>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new AlmostHumanAdapter(fetchFn);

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
    expect(items[0].title).toBe('自定义文章');
    expect(items[0].content).toBe('自定义内容');
    expect(items[0].metadata.author).toBe('自定义作者');
    expect(items[0].metadata.date).toBe('2026-03-22');
  });

  // T03: minimal selectors — only title
  it('should return defaults for optional fields when selectors are minimal', async () => {
    const html = `<html><body>
      <article><h2 class="title"><a href="https://example.com/a">简短标题</a></h2></article>
    </body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new AlmostHumanAdapter(fetchFn);

    const config = makeConfig({ selectors: { title: '.title' } });
    const items = await adapter.fetch(config);

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('简短标题');
    expect(items[0].content).toBe('');
    expect(items[0].metadata.author).toBeNull();
    expect(items[0].metadata.date).toBeNull();
  });

  // T05: config.config = null — throws
  it('should throw when config.config is null', async () => {
    const adapter = new AlmostHumanAdapter(makeFetchFn({ ok: true, status: 200, text: '' }));
    const config: SourceConfig = { id: 1, name: 'almosthuman', type: 'news', enabled: true, config: null, createdAt: new Date() };
    await expect(adapter.fetch(config)).rejects.toThrow('no selectors configured');
  });

  // T06: selectors without title — throws
  it('should throw when selectors has no title', async () => {
    const adapter = new AlmostHumanAdapter(makeFetchFn({ ok: true, status: 200, text: '' }));
    const config = makeConfig({ selectors: { content: '.body' } });
    await expect(adapter.fetch(config)).rejects.toThrow('no selectors configured');
  });

  // T07: HTTP 503 — throws
  it('should throw for HTTP 503 response', async () => {
    const adapter = new AlmostHumanAdapter(makeFetchFn({ ok: false, status: 503, statusText: 'Service Unavailable', text: '' }));
    await expect(adapter.fetch(makeConfig())).rejects.toThrow('503');
  });

  // T08: network error propagated
  it('should propagate network errors', async () => {
    const adapter = new AlmostHumanAdapter(vi.fn().mockRejectedValue(new Error('ECONNREFUSED')));
    await expect(adapter.fetch(makeConfig())).rejects.toThrow('ECONNREFUSED');
  });

  // T09: empty HTML returns []
  it('should return empty array for empty HTML', async () => {
    const adapter = new AlmostHumanAdapter(makeFetchFn({ ok: true, status: 200, text: '' }));
    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // T10: article missing title — skipped
  it('should skip articles with empty title', async () => {
    const html = `<html><body>
      <div class="news-item">
        <h3 class="news-title"><a href="https://example.com/good">有效文章</a></h3>
      </div>
      <div class="news-item">
        <h3 class="news-title"><a href="https://example.com/empty"></a></h3>
      </div>
    </body></html>`;
    const adapter = new AlmostHumanAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('有效文章');
  });

  // T11: article missing href — skipped
  it('should skip articles without href', async () => {
    const html = `<html><body>
      <div class="news-item"><h3 class="news-title">无链接</h3></div>
    </body></html>`;
    const adapter = new AlmostHumanAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // T12: relative URL resolved
  it('should resolve relative URLs to absolute', async () => {
    const html = makeHtml([makeArticle('相对路径', '/2026/ai-post', '内容', '作者', '2026-03-22')]);
    const adapter = new AlmostHumanAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://almosthuman.cn/2026/ai-post');
  });

  // T13: missing URL in config — uses default
  it('should use default URL when config has no url field', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: makeHtml([]) });
    const adapter = new AlmostHumanAdapter(fetchFn);
    const config = makeConfig();
    (config.config as any).url = undefined;
    await adapter.fetch(config);
    expect(fetchFn).toHaveBeenCalledWith('https://almosthuman.cn/', expect.objectContaining({ headers: expect.any(Object) }));
  });

  // T14: custom headers merged
  it('should merge custom headers from config', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: makeHtml([]) });
    const adapter = new AlmostHumanAdapter(fetchFn);
    const config = makeConfig({ headers: { 'X-Custom': 'test-value' } });
    await adapter.fetch(config);
    expect(fetchFn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      headers: expect.objectContaining({ 'User-Agent': 'Mozilla/5.0 (compatible; Athena/1.0)', 'X-Custom': 'test-value' }),
    }));
  });

  // T15: config.config = undefined — throws
  it('should throw when config.config is undefined', async () => {
    const adapter = new AlmostHumanAdapter(makeFetchFn({ ok: true, status: 200, text: '' }));
    const config: SourceConfig = { id: 1, name: 'almosthuman', type: 'news', enabled: true, config: undefined as any, createdAt: new Date() };
    await expect(adapter.fetch(config)).rejects.toThrow('no selectors configured');
  });

  // T16: explicit link selector
  it('should use explicit link selector when provided', async () => {
    const html = `<html><body>
      <div class="news-item">
        <h3 class="news-title">标题</h3>
        <a class="news-link" href="https://example.com/linked">阅读更多</a>
      </div>
    </body></html>`;
    const adapter = new AlmostHumanAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const config = makeConfig({ selectors: { article: '.news-item', title: '.news-title', link: '.news-link' } });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://example.com/linked');
  });

  // T17: invalid base URL fallback
  it('should handle invalid base URL gracefully', async () => {
    const html = `<html><body>
      <div class="news-item"><h3 class="news-title"><a href="/relative">文章</a></h3></div>
    </body></html>`;
    const adapter = new AlmostHumanAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const config = makeConfig({ url: 'not-a-valid-url' });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('/relative');
  });

  // T18: selectors match nothing for optional fields
  it('should return null for author/date when selectors match nothing', async () => {
    const html = `<html><body>
      <div class="news-item"><h3 class="news-title"><a href="https://example.com/x">标题</a></h3></div>
    </body></html>`;
    const adapter = new AlmostHumanAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].metadata.author).toBeNull();
    expect(items[0].metadata.date).toBeNull();
  });
});

// [integration] feature#25 — fetches real almosthuman.cn page
describe('AlmostHumanAdapter real integration', () => {
  it('[integration] should fetch and parse real almosthuman.cn page', async () => {
    const { fetch: realFetch, EnvHttpProxyAgent } = await import('undici');
    const dispatcher = new EnvHttpProxyAgent();
    const proxyFetch = (url: string, opts?: any) => realFetch(url, { ...opts, dispatcher });
    const adapter = new AlmostHumanAdapter(proxyFetch as any);

    const config: SourceConfig = {
      id: 1, name: 'almosthuman', type: 'news', enabled: true,
      config: {
        url: 'https://almosthuman.cn/',
        selectors: {
          article: 'article',
          title: 'h2',
          date: 'time',
        },
      },
      createdAt: new Date(),
    };
    const items = await adapter.fetch(config);

    // almosthuman.cn may return articles or empty depending on availability
    expect(Array.isArray(items)).toBe(true);
    for (const item of items) {
      expect(item.title).toBeTruthy();
      expect(item.url).toBeTruthy();
      expect(typeof item.content).toBe('string');
      expect(item.metadata).toBeDefined();
    }
  }, 15000);
});
