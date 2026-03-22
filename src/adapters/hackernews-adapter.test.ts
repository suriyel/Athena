import { describe, it, expect, vi } from 'vitest';
import { HackerNewsAdapter } from './hackernews-adapter.js';
import type { SourceConfig } from './types.js';

// Security: N/A — adapter scrapes public web page, no auth

function makeConfig(overrides?: Record<string, unknown>): SourceConfig {
  return {
    id: 1,
    name: 'hackernews',
    type: 'news',
    enabled: true,
    config: overrides ?? null,
    createdAt: new Date(),
  };
}

function makeStoryRow(id: number, title: string, href: string, siteStr: string, score: number, comments: number): string {
  const commentText = comments === 0 ? 'discuss' : `${comments}\u00a0comments`;
  return `
    <tr class="athing" id="${id}">
      <td class="title" valign="top" align="right"><span class="rank">${id}.</span></td>
      <td class="votelinks" valign="top"><center><a id="up_${id}" class="clicky" href="vote?id=${id}&amp;how=up"><div class="votearrow" title="upvote"></div></a></center></td>
      <td class="title"><span class="titleline"><a href="${href}">${title}</a><span class="sitebit comhead"> (<a href="from?site=${siteStr}"><span class="sitestr">${siteStr}</span></a>)</span></span></td>
    </tr>
    <tr>
      <td colspan="2"></td>
      <td class="subtext">
        <span class="subline">
          <span class="score" id="score_${id}">${score} points</span>
          by <a href="user?id=someone" class="hnuser">someone</a>
          <span class="age" title="2026-03-22T12:00:00"><a href="item?id=${id}">1 hour ago</a></span>
          <span id="unv_${id}"></span> |
          <a href="item?id=${id}">${commentText}</a>
        </span>
      </td>
    </tr>`;
}

function makeHNHtml(stories: string[]): string {
  return `<html><body><table class="itemlist">${stories.join('\n')}</table></body></html>`;
}

function makeFetchFn(response: { ok: boolean; status: number; statusText?: string; text: string }) {
  return vi.fn().mockResolvedValue({
    ok: response.ok,
    status: response.status,
    statusText: response.statusText ?? '',
    text: () => Promise.resolve(response.text),
  });
}

describe('HackerNewsAdapter', () => {
  // Test N: adapter identity
  it('should have name "hackernews" and type "news"', () => {
    const adapter = new HackerNewsAdapter(vi.fn());
    expect(adapter.name).toBe('hackernews');
    expect(adapter.type).toBe('news');
  });

  // Test A: happy path — 3 stories extracted
  it('should parse 3 stories from valid HN HTML', async () => {
    const html = makeHNHtml([
      makeStoryRow(100, 'Story One', 'https://example.com/one', 'example.com', 150, 42),
      makeStoryRow(101, 'Story Two', 'https://example.org/two', 'example.org', 75, 10),
      makeStoryRow(102, 'Story Three', 'https://test.io/three', 'test.io', 200, 88),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(3);
    expect(items[0].title).toBe('Story One');
    expect(items[0].url).toBe('https://example.com/one');
    expect(items[0].content).toBe('example.com');
    expect(items[0].metadata).toEqual({ score: 150, commentCount: 42 });
    expect(items[1].title).toBe('Story Two');
    expect(items[1].metadata).toEqual({ score: 75, commentCount: 10 });
    expect(items[2].title).toBe('Story Three');
    expect(items[2].url).toBe('https://test.io/three');
  });

  // Test B: external URL preserved
  it('should preserve external URLs as-is', async () => {
    const html = makeHNHtml([
      makeStoryRow(200, 'External Article', 'https://blog.example.com/post', 'blog.example.com', 50, 5),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items[0].url).toBe('https://blog.example.com/post');
  });

  // Test C: internal item?id= link gets HN base prepended
  it('should prepend HN base URL for item?id= links', async () => {
    const html = makeHNHtml([
      makeStoryRow(300, 'Ask HN: Something', 'item?id=300', '', 30, 15),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items[0].url).toBe('https://news.ycombinator.com/item?id=300');
  });

  // Test D: custom URL from config
  it('should use custom URL from config', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: makeHNHtml([]) });
    const adapter = new HackerNewsAdapter(fetchFn);

    await adapter.fetch(makeConfig({ url: 'https://news.ycombinator.com/news?p=2' }));

    expect(fetchFn).toHaveBeenCalledWith(
      'https://news.ycombinator.com/news?p=2',
      expect.objectContaining({ headers: expect.any(Object) })
    );
  });

  // Test M: default URL when config has no url
  it('should use default URL when config has no url field', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: makeHNHtml([]) });
    const adapter = new HackerNewsAdapter(fetchFn);

    await adapter.fetch(makeConfig({}));

    expect(fetchFn).toHaveBeenCalledWith(
      'https://news.ycombinator.com/',
      expect.objectContaining({ headers: expect.any(Object) })
    );
  });

  // Test E: network error propagated
  it('should propagate network errors', async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error('getaddrinfo ENOTFOUND'));
    const adapter = new HackerNewsAdapter(fetchFn);

    await expect(adapter.fetch(makeConfig())).rejects.toThrow('getaddrinfo ENOTFOUND');
  });

  // Test F: HTTP 503 throws
  it('should throw error for HTTP 503 response', async () => {
    const fetchFn = makeFetchFn({ ok: false, status: 503, statusText: 'Service Unavailable', text: '' });
    const adapter = new HackerNewsAdapter(fetchFn);

    await expect(adapter.fetch(makeConfig())).rejects.toThrow('503');
  });

  // Test G: HTTP 429 throws with statusText
  it('should throw error for HTTP 429 with status text', async () => {
    const fetchFn = makeFetchFn({ ok: false, status: 429, statusText: 'Too Many Requests', text: '' });
    const adapter = new HackerNewsAdapter(fetchFn);

    await expect(adapter.fetch(makeConfig())).rejects.toThrow('429');
    await expect(adapter.fetch(makeConfig())).rejects.toThrow('Too Many Requests');
  });

  // Test H: empty HTML returns []
  it('should return empty array for empty HTML', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: '' });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toEqual([]);
  });

  // Test I: HTML without .athing returns []
  it('should return empty array for HTML without .athing rows', async () => {
    const html = '<html><body><table><tr><td>No stories here</td></tr></table></body></html>';
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toEqual([]);
  });

  // Test J: row with missing title link skipped
  it('should skip rows with missing title link', async () => {
    const html = `<html><body><table class="itemlist">
      <tr class="athing" id="500">
        <td class="title"><span class="titleline"></span></td>
      </tr>
      <tr><td class="subtext"><span class="subline"></span></td></tr>
    </table></body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toEqual([]);
  });

  // Test K: missing score defaults to 0
  it('should default score to 0 when .score span is missing', async () => {
    const html = `<html><body><table class="itemlist">
      <tr class="athing" id="600">
        <td class="title"><span class="titleline"><a href="https://example.com/no-score">No Score Story</a><span class="sitebit comhead"> (<span class="sitestr">example.com</span>)</span></span></td>
      </tr>
      <tr><td class="subtext"><span class="subline"><a href="item?id=600">discuss</a></span></td></tr>
    </table></body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(1);
    expect(items[0].metadata.score).toBe(0);
  });

  // Test L: "discuss" link means 0 comments
  it('should return commentCount 0 for "discuss" text', async () => {
    const html = makeHNHtml([
      makeStoryRow(700, 'New Post', 'https://example.com/new', 'example.com', 5, 0),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items[0].metadata.commentCount).toBe(0);
  });

  // Test N: User-Agent header is sent
  it('should send User-Agent header in fetch request', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: makeHNHtml([]) });
    const adapter = new HackerNewsAdapter(fetchFn);

    await adapter.fetch(makeConfig());

    expect(fetchFn).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Athena/1.0)' },
      })
    );
  });

  // Test O: whitespace in title is trimmed
  it('should trim whitespace from title', async () => {
    const html = `<html><body><table class="itemlist">
      <tr class="athing" id="800">
        <td class="title"><span class="titleline"><a href="https://example.com/ws">  Whitespace Title  </a><span class="sitebit comhead"> (<span class="sitestr">example.com</span>)</span></span></td>
      </tr>
      <tr><td class="subtext"><span class="subline"><span class="score" id="score_800">10 points</span><a href="item?id=800">5\u00a0comments</a></span></td></tr>
    </table></body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items[0].title).toBe('Whitespace Title');
    expect(items[0].title).not.toMatch(/^\s/);
    expect(items[0].title).not.toMatch(/\s$/);
  });

  // Test P: row with href but no title text is skipped
  it('should skip rows where title link text is empty', async () => {
    const html = `<html><body><table class="itemlist">
      <tr class="athing" id="810">
        <td class="title"><span class="titleline"><a href="https://example.com/empty"></a></span></td>
      </tr>
      <tr><td class="subtext"><span class="subline"></span></td></tr>
    </table></body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toEqual([]);
  });

  // Test Q: row with title but no href is skipped
  it('should skip rows where title link has no href', async () => {
    const html = `<html><body><table class="itemlist">
      <tr class="athing" id="820">
        <td class="title"><span class="titleline"><a>Title Without Href</a></span></td>
      </tr>
      <tr><td class="subtext"><span class="subline"></span></td></tr>
    </table></body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toEqual([]);
  });

  // Test R: malformed non-http, non-item URL is skipped
  it('should skip rows with malformed non-http non-item URLs', async () => {
    const html = `<html><body><table class="itemlist">
      <tr class="athing" id="830">
        <td class="title"><span class="titleline"><a href="ftp://example.com/file">FTP Link</a></span></td>
      </tr>
      <tr><td class="subtext"><span class="subline"></span></td></tr>
    </table></body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toEqual([]);
  });

  // Test S: empty sitestr defaults to empty string content
  it('should set content to empty string when .sitestr is missing', async () => {
    const html = `<html><body><table class="itemlist">
      <tr class="athing" id="840">
        <td class="title"><span class="titleline"><a href="item?id=840">Ask HN: No Site</a></span></td>
      </tr>
      <tr><td class="subtext"><span class="subline"><span class="score" id="score_840">20 points</span><a href="item?id=840">discuss</a></span></td></tr>
    </table></body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items[0].content).toBe('');
  });

  // Test T: comment count parsed correctly when text says "N comments"
  it('should correctly parse comment count from "N comments" text', async () => {
    const html = makeHNHtml([
      makeStoryRow(850, 'Comments Test', 'https://example.com/ct', 'example.com', 100, 237),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items[0].metadata.commentCount).toBe(237);
  });

  // Test U: HTTP error message includes status text
  it('should include status text in error message for non-ok response', async () => {
    const fetchFn = makeFetchFn({ ok: false, status: 403, statusText: 'Forbidden', text: '' });
    const adapter = new HackerNewsAdapter(fetchFn);

    await expect(adapter.fetch(makeConfig())).rejects.toThrow('Forbidden');
  });

  // Test V: HTTP error message includes empty statusText fallback
  it('should handle missing statusText in error message', async () => {
    const fetchFn = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: () => Promise.resolve(''),
    });
    const adapter = new HackerNewsAdapter(fetchFn);

    await expect(adapter.fetch(makeConfig())).rejects.toThrow('HTTP 500');
  });

  // Test W: score whitespace is trimmed before parsing
  it('should handle whitespace in score text', async () => {
    const html = `<html><body><table class="itemlist">
      <tr class="athing" id="860">
        <td class="title"><span class="titleline"><a href="https://example.com/ws-score">Score WS</a><span class="sitebit comhead"> (<span class="sitestr">example.com</span>)</span></span></td>
      </tr>
      <tr><td class="subtext"><span class="subline"><span class="score" id="score_860">  42 points  </span><a href="item?id=860">  7\u00a0comments  </a></span></td></tr>
    </table></body></html>`;
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new HackerNewsAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items[0].metadata.score).toBe(42);
    expect(items[0].metadata.commentCount).toBe(7);
  });
});

// [integration] feature#20 — fetches real HN page
describe('HackerNewsAdapter real integration', () => {
  it('[integration] should fetch and parse real news.ycombinator.com page', async () => {
    const { fetch: realFetch, EnvHttpProxyAgent } = await import('undici');
    const dispatcher = new EnvHttpProxyAgent();
    const proxyFetch = (url: string, opts?: any) => realFetch(url, { ...opts, dispatcher });
    const adapter = new HackerNewsAdapter(proxyFetch as any);

    const config = makeConfig({ url: 'https://news.ycombinator.com/' });
    const items = await adapter.fetch(config);

    // HN front page typically has 30 stories
    expect(items.length).toBeGreaterThan(0);
    expect(items.length).toBeLessThanOrEqual(30);

    // Verify shape of first item
    const first = items[0];
    expect(first.title).toBeTruthy();
    expect(first.url).toMatch(/^https?:\/\//);
    expect(typeof first.content).toBe('string');
    expect(typeof first.metadata.score).toBe('number');
    expect(typeof first.metadata.commentCount).toBe('number');
  }, 15000);
});
