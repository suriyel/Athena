import { describe, it, expect, vi } from 'vitest';
import { MetaAIBlogAdapter } from './meta-ai-blog-adapter.js';
import type { SourceConfig } from './types.js';

// Security: N/A — adapter scrapes public web pages, no auth

function makeConfig(overrides?: Record<string, unknown>): SourceConfig {
  return {
    id: 1,
    name: 'meta-ai-blog',
    type: 'model_vendor',
    enabled: true,
    config: {
      url: 'https://ai.meta.com/blog/',
      selectors: {
        article: 'div.blog-post',
        title: 'h3.blog-post-title',
        content: '.blog-post-desc',
        author: '.blog-post-author',
        date: 'time.blog-post-date',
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
  return `<div class="blog-post">
    <h3 class="blog-post-title"><a href="${href}">${title}</a></h3>
    <div class="blog-post-desc">${content}</div>
    <span class="blog-post-author">${author}</span>
    <time class="blog-post-date">${date}</time>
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

describe('MetaAIBlogAdapter', () => {
  // [unit] Test A: Two articles, full field extraction including model_name and release_type
  it('should extract 2 articles with title, url, content, and enriched metadata', async () => {
    const html = makeHtml([
      makeArticle(
        'Introducing Llama 4',
        'https://ai.meta.com/blog/llama-4',
        'We are launching Llama 4, our next generation open model.',
        'Meta AI Team',
        '2026-03-20',
      ),
      makeArticle(
        'Llama 3.1 update available',
        'https://ai.meta.com/blog/llama-3-1-update',
        'We have improved Llama 3.1 with new capabilities.',
        'Meta AI',
        '2026-03-19',
      ),
    ]);
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: html });
    const adapter = new MetaAIBlogAdapter(fetchFn);

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(2);

    expect(items[0].title).toBe('Introducing Llama 4');
    expect(items[0].url).toBe('https://ai.meta.com/blog/llama-4');
    expect(items[0].content).toBe('We are launching Llama 4, our next generation open model.');
    expect(items[0].metadata.author).toBe('Meta AI Team');
    expect(items[0].metadata.date).toBe('2026-03-20');
    expect(items[0].metadata.model_name).toBe('Llama 4');
    expect(items[0].metadata.release_type).toBe('launch');

    expect(items[1].title).toBe('Llama 3.1 update available');
    expect(items[1].metadata.model_name).toBe('Llama 3.1');
    expect(items[1].metadata.release_type).toBe('update');
  });

  // [unit] Test B: Llama 4 Scout detection (model pattern priority)
  it('should detect Llama 4 Scout model_name when specific variant present', async () => {
    const html = makeHtml([
      makeArticle(
        'Announcing Llama 4 Scout',
        'https://ai.meta.com/blog/llama-4-scout',
        'Llama 4 Scout is now available for everyone.',
        'Meta',
        '2026-03-20',
      ),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].metadata.model_name).toBe('Llama 4 Scout');
    expect(items[0].metadata.release_type).toBe('launch');
  });

  // [unit] Test C: Custom URL and custom headers merged with User-Agent
  it('should use custom URL and merge custom headers with User-Agent', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: makeHtml([]) });
    const adapter = new MetaAIBlogAdapter(fetchFn);
    const config = makeConfig({
      url: 'https://ai.meta.com/research/',
      headers: { 'X-Custom': 'test' },
    });

    await adapter.fetch(config);

    expect(fetchFn).toHaveBeenCalledWith(
      'https://ai.meta.com/research/',
      expect.objectContaining({
        headers: expect.objectContaining({
          'User-Agent': 'Mozilla/5.0 (compatible; Athena/1.0)',
          'X-Custom': 'test',
        }),
      }),
    );
  });

  // [unit] Test D: Default URL used when config has no url
  it('should use default URL when config has no url field', async () => {
    const fetchFn = makeFetchFn({ ok: true, status: 200, text: makeHtml([]) });
    const adapter = new MetaAIBlogAdapter(fetchFn);
    const config = makeConfig();
    (config.config as any).url = undefined;
    await adapter.fetch(config);
    expect(fetchFn).toHaveBeenCalledWith(
      'https://ai.meta.com/blog/',
      expect.objectContaining({ headers: expect.any(Object) }),
    );
  });

  // [unit] Test E: Relative URL resolved to absolute using base origin
  it('should resolve relative URLs to absolute using base origin', async () => {
    const html = makeHtml([
      makeArticle(
        'Llama 3.2 release',
        '/blog/llama-3-2',
        'Content about Llama 3.2',
        'Meta',
        '2026-03-22',
      ),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://ai.meta.com/blog/llama-3-2');
  });

  // [unit] Test F: Absolute URL passed through unchanged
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
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://example.com/post');
  });

  // [unit] Test G: config.config = null → throws no selectors error
  it('should throw when config.config is null', async () => {
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: '' }));
    const config: SourceConfig = {
      id: 1,
      name: 'meta-ai-blog',
      type: 'model_vendor',
      enabled: true,
      config: null,
      createdAt: new Date(),
    };
    await expect(adapter.fetch(config)).rejects.toThrow(
      'Meta AI blog fetch failed: no selectors configured',
    );
  });

  // [unit] Test H: config.config = undefined → throws no selectors error
  it('should throw when config.config is undefined', async () => {
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: '' }));
    const config: SourceConfig = {
      id: 1,
      name: 'meta-ai-blog',
      type: 'model_vendor',
      enabled: true,
      config: undefined as any,
      createdAt: new Date(),
    };
    await expect(adapter.fetch(config)).rejects.toThrow(
      'Meta AI blog fetch failed: no selectors configured',
    );
  });

  // [unit] Test I: selectors without title → throws no selectors error
  it('should throw when selectors has no title', async () => {
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: '' }));
    const config = makeConfig({ selectors: { content: '.body' } });
    await expect(adapter.fetch(config)).rejects.toThrow(
      'Meta AI blog fetch failed: no selectors configured',
    );
  });

  // [unit] Test J: HTTP 503 response → throws with status code
  it('should throw for HTTP 503 response', async () => {
    const adapter = new MetaAIBlogAdapter(
      makeFetchFn({ ok: false, status: 503, statusText: 'Service Unavailable', text: '' }),
    );
    await expect(adapter.fetch(makeConfig())).rejects.toThrow(
      'Meta AI blog fetch failed: HTTP 503 Service Unavailable',
    );
  });

  // [unit] Test K: fetchFn rejects with ECONNREFUSED → error propagates
  it('should propagate network errors', async () => {
    const adapter = new MetaAIBlogAdapter(
      vi.fn().mockRejectedValue(new Error('ECONNREFUSED')),
    );
    await expect(adapter.fetch(makeConfig())).rejects.toThrow('ECONNREFUSED');
  });

  // [unit] Test L: HTTP 500 with undefined statusText → throws with status
  it('should handle HTTP error when statusText is undefined', async () => {
    const adapter = new MetaAIBlogAdapter(
      makeFetchFn({ ok: false, status: 500, text: '' }),
    );
    await expect(adapter.fetch(makeConfig())).rejects.toThrow(
      /Meta AI blog fetch failed: HTTP 500/,
    );
  });

  // [unit] Test M: Empty title article → skipped
  it('should skip articles with empty title', async () => {
    const html = `<html><body>
      <div class="blog-post">
        <h3 class="blog-post-title"><a href="https://ai.meta.com/valid">Valid Article</a></h3>
      </div>
      <div class="blog-post">
        <h3 class="blog-post-title"><a href="https://ai.meta.com/empty"></a></h3>
      </div>
    </body></html>`;
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Valid Article');
  });

  // [unit] Test N: No href article → skipped
  it('should skip articles without href', async () => {
    const html = `<html><body>
      <div class="blog-post"><h3 class="blog-post-title">No Link Article</h3></div>
    </body></html>`;
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // [unit] Test O: Empty HTML → returns []
  it('should return empty array for empty HTML', async () => {
    const adapter = new MetaAIBlogAdapter(
      makeFetchFn({ ok: true, status: 200, text: '<html><body></body></html>' }),
    );
    const items = await adapter.fetch(makeConfig());
    expect(items).toEqual([]);
  });

  // [unit] Test P: Missing optional selectors → null/empty defaults
  it('should return defaults for optional fields with minimal selectors', async () => {
    const html = `<html><body>
      <article>
        <h3 class="title"><a href="/post">General company news</a></h3>
      </article>
    </body></html>`;
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const config = makeConfig({ selectors: { article: 'article', title: '.title' } });

    const items = await adapter.fetch(config);

    expect(items).toHaveLength(1);
    expect(items[0].content).toBe('');
    expect(items[0].metadata.author).toBeNull();
    expect(items[0].metadata.date).toBeNull();
    expect(items[0].metadata.model_name).toBeNull();
    expect(items[0].metadata.release_type).toBeNull();
  });

  // [unit] Test Q: Whitespace-only date → metadata.date is null
  it('should return null date when date selector matches only whitespace', async () => {
    const html = `<html><body>
      <div class="blog-post">
        <h3 class="blog-post-title"><a href="/x">Title</a></h3>
        <time class="blog-post-date">  </time>
      </div>
    </body></html>`;
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.date).toBeNull();
  });

  // [unit] Test R: Invalid baseUrl → graceful fallback, no crash
  it('should handle invalid base URL gracefully', async () => {
    const html = `<html><body>
      <div class="blog-post"><h3 class="blog-post-title"><a href="/relative">Article</a></h3></div>
    </body></html>`;
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const config = makeConfig({ url: 'not-a-valid-url' });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('/relative');
  });

  // [unit] Test S: Empty article selector → falls back to 'article' default
  it('should use default "article" selector when selectors.article is empty', async () => {
    const html = `<html><body>
      <article>
        <h3 class="blog-post-title"><a href="/art">Article Title</a></h3>
      </article>
    </body></html>`;
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const config = makeConfig({ selectors: { article: '', title: '.blog-post-title' } });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('Article Title');
  });

  // [unit] Test T: Llama 4 Maverick pattern priority over Llama 4
  it('should detect Llama 4 Maverick before generic Llama 4', async () => {
    const html = makeHtml([
      makeArticle(
        'Introducing Llama 4 Maverick',
        '/blog/llama-4-maverick',
        'Our efficient multimodal model.',
        'Meta',
        '2026-03-20',
      ),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Llama 4 Maverick');
  });

  // [unit] Test U: Generic Llama catch-all returns matched text
  it('should match generic Llama when no versioned pattern matches', async () => {
    const html = makeHtml([
      makeArticle(
        'Llama makes AI open',
        '/blog/llama-open',
        'Open source AI.',
        'Meta',
        '2026-03-20',
      ),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Llama');
  });

  // [unit] Test V: No model name → null
  it('should return null model_name when no patterns match', async () => {
    const html = makeHtml([
      makeArticle(
        'Our commitment to responsible AI',
        '/blog/responsible',
        'We believe in safe AI development.',
        'Meta',
        '2026-03-20',
      ),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBeNull();
  });

  // [unit] Test W: Deprecation keyword priority over launch
  it('should prioritize deprecation over launch when both keywords present', async () => {
    const html = makeHtml([
      makeArticle(
        'Deprecating Llama 2 and launching Llama 3',
        '/blog/transition',
        'We are retiring old models and introducing Llama 3.',
        'Meta',
        '2026-03-20',
      ),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBe('deprecation');
  });

  // [unit] Test X: No release keywords → null
  it('should return null release_type when no keywords match', async () => {
    const html = makeHtml([
      makeArticle(
        'Team news',
        '/blog/team',
        'Our engineering team is growing.',
        'Meta',
        '2026-03-20',
      ),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBeNull();
  });

  // [unit] Test Y: Llama 3.x version variants detected correctly
  it('should detect Llama 3.x version variants correctly', async () => {
    const variants = [
      ['Llama 3.3 release', 'Llama 3.3'],
      ['Llama 3.2 multimodal update', 'Llama 3.2'],
      ['Llama 3.1 improvements', 'Llama 3.1'],
      ['Llama 3 is here', 'Llama 3'],
    ];
    for (const [title, expectedModel] of variants) {
      const html = makeHtml([
        makeArticle(title, '/blog/post', 'Content', 'Meta', '2026-03-20'),
      ]);
      const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
      const items = await adapter.fetch(makeConfig());
      expect(items[0].metadata.model_name).toBe(expectedModel);
    }
  });

  // [unit] Test Z: SAM 2 and Imagine model patterns
  it('should detect SAM 2 and Imagine model names', async () => {
    const htmlSam2 = makeHtml([
      makeArticle(
        'SAM 2 video segmentation',
        '/blog/sam-2',
        'Segment anything in video.',
        'Meta',
        '2026-03-20',
      ),
    ]);
    const adapterSam2 = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: htmlSam2 }));
    const itemsSam2 = await adapterSam2.fetch(makeConfig());
    expect(itemsSam2[0].metadata.model_name).toBe('SAM 2');

    const htmlImagine = makeHtml([
      makeArticle(
        'Imagine text to image model',
        '/blog/imagine',
        'Generate images from text.',
        'Meta',
        '2026-03-20',
      ),
    ]);
    const adapterImagine = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: htmlImagine }));
    const itemsImagine = await adapterImagine.fetch(makeConfig());
    expect(itemsImagine[0].metadata.model_name).toBe('Imagine');
  });

  // [unit] Test AA: Code Llama pattern
  it('should detect Code Llama model_name', async () => {
    const html = makeHtml([
      makeArticle(
        'Code Llama programming assistant',
        '/blog/code-llama',
        'Our code generation model.',
        'Meta',
        '2026-03-20',
      ),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Code Llama');
  });

  // [unit] Test AB: Model name detected from content (not title)
  it('should detect model name from content when not in title', async () => {
    const html = makeHtml([
      makeArticle(
        'AI progress update',
        '/blog/update',
        'We have improved Llama 4 Scout capabilities significantly.',
        'Meta',
        '2026-03-20',
      ),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Llama 4 Scout');
  });

  // [unit] Test AC: Adapter name and type identity
  it('should have name "meta-ai-blog" and type "model_vendor"', () => {
    const adapter = new MetaAIBlogAdapter(vi.fn());
    expect(adapter.name).toBe('meta-ai-blog');
    expect(adapter.type).toBe('model_vendor');
  });

  // [unit] Test AD: Explicit link selector used
  it('should use explicit link selector when provided', async () => {
    const html = `<html><body>
      <div class="blog-post">
        <h3 class="blog-post-title">Title Text</h3>
        <a class="read-more" href="https://ai.meta.com/blog/llama">Read More</a>
      </div>
    </body></html>`;
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const config = makeConfig({
      selectors: {
        article: '.blog-post',
        title: '.blog-post-title',
        link: '.read-more',
      },
    });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://ai.meta.com/blog/llama');
  });

  // [unit] additional: Llama 4 (generic) detection
  it('should detect Llama 4 model_name', async () => {
    const html = makeHtml([
      makeArticle('Llama 4 release', '/blog/llama-4', 'Our fourth generation.', 'Meta', '2026-03-20'),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Llama 4');
  });

  // [unit] additional: Llama 2 detection
  it('should detect Llama 2 model_name', async () => {
    const html = makeHtml([
      makeArticle('Llama 2 open release', '/blog/llama-2', 'Open source LLM.', 'Meta', '2026-03-20'),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('Llama 2');
  });

  // [unit] additional: SAM (generic, no version) detection
  it('should detect SAM model_name when no version specified', async () => {
    const html = makeHtml([
      makeArticle('SAM segment anything model', '/blog/sam', 'Segment anything.', 'Meta', '2026-03-20'),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.model_name).toBe('SAM');
  });

  // [unit] additional: content whitespace trimmed
  it('should trim whitespace from content field', async () => {
    const html = `<html><body>
      <div class="blog-post">
        <h3 class="blog-post-title"><a href="/x">Title</a></h3>
        <div class="blog-post-desc">  content with spaces  </div>
      </div>
    </body></html>`;
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].content).toBe('content with spaces');
  });

  // [unit] additional: update release type detection
  it('should detect update release_type', async () => {
    const html = makeHtml([
      makeArticle('Model improvements', '/blog/improvements', 'We have upgraded our model capabilities.', 'Meta', '2026-03-20'),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBe('update');
  });

  // [unit] additional: research release type detection
  it('should detect research release_type', async () => {
    const html = makeHtml([
      makeArticle('New AI research', '/blog/research-paper', 'Our latest research paper on scaling.', 'Meta', '2026-03-20'),
    ]);
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const items = await adapter.fetch(makeConfig());
    expect(items[0].metadata.release_type).toBe('research');
  });

  // [unit] additional: link fallback — container <a> when title has no <a>
  it('should fallback to container <a> when title has no <a> and no link selector', async () => {
    const html = `<html><body>
      <div class="blog-post">
        <h3 class="blog-post-title">Title Without Link</h3>
        <a href="https://ai.meta.com/fallback">Read</a>
      </div>
    </body></html>`;
    const adapter = new MetaAIBlogAdapter(makeFetchFn({ ok: true, status: 200, text: html }));
    const config = makeConfig({
      selectors: { article: '.blog-post', title: '.blog-post-title' },
    });
    const items = await adapter.fetch(config);
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://ai.meta.com/fallback');
  });
});

// [integration] feature#30 — tests real HTTP connectivity to ai.meta.com
describe('MetaAIBlogAdapter real integration', () => {
  it('[integration] should make real HTTP request to ai.meta.com and handle response', async () => {
    const { fetch: realFetch, EnvHttpProxyAgent } = await import('undici');
    const dispatcher = new EnvHttpProxyAgent();
    const proxyFetch = (url: string, opts?: any) => realFetch(url, { ...opts, dispatcher });
    const adapter = new MetaAIBlogAdapter(proxyFetch as any);

    const config: SourceConfig = {
      id: 1, name: 'meta-ai-blog', type: 'model_vendor', enabled: true,
      config: {
        url: 'https://ai.meta.com/blog/',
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
      expect(message).toMatch(/Meta AI blog fetch failed: HTTP \d{3}/);
    }
  }, 15000);
});
