import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GitHubTrendingAdapter } from './github-trending-adapter.js';
import type { SourceConfig } from './types.js';

// Security: N/A — scrapes public page, no user-facing input

// --- Test helpers ---

function makeConfig(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 1,
    name: 'github-trending',
    type: 'github',
    enabled: true,
    config: {},
    createdAt: new Date(),
    ...overrides,
  };
}

function makeTrendingHtml(repos: Array<{
  owner: string;
  name: string;
  description?: string;
  stars?: string;
  language?: string;
  todayStars?: string;
}>): string {
  const articles = repos.map(r => `
    <article class="Box-row">
      <h2 class="h3 lh-condensed">
        <a href="/${r.owner}/${r.name}" class="Link">
          <span class="text-normal">${r.owner} /</span>
          ${r.name}
        </a>
      </h2>
      ${r.description !== undefined ? `<p class="col-9 color-fg-muted my-1 tmp-pr-4">${r.description}</p>` : ''}
      <div class="f6 color-fg-muted mt-2">
        ${r.language ? `<span class="tmp-mr-3 d-inline-block ml-0">
          <span itemprop="programmingLanguage">${r.language}</span>
        </span>` : ''}
        <a href="/${r.owner}/${r.name}/stargazers" class="tmp-mr-3 Link Link--muted d-inline-block">
          ${r.stars ?? '0'}
        </a>
        ${r.todayStars ? `<span data-view-component="true" class="d-inline-block float-sm-right">
          ${r.todayStars} stars today
        </span>` : ''}
      </div>
    </article>
  `).join('\n');

  return `<html><body><div>${articles}</div></body></html>`;
}

describe('GitHubTrendingAdapter', () => {
  let adapter: GitHubTrendingAdapter;
  let mockFetch: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    mockFetch = vi.fn();
    adapter = new GitHubTrendingAdapter(mockFetch as any);
  });

  it('should have name "github-trending" and type "github"', () => {
    expect(adapter.name).toBe('github-trending');
    expect(adapter.type).toBe('github');
  });

  // Test A: happy path — valid HTML with 3 repos returns 3 RawItems (VS-1)
  it('should parse trending HTML and return RawItem[] with correct fields', async () => {
    const html = makeTrendingHtml([
      { owner: 'facebook', name: 'react', description: 'A JavaScript library for building user interfaces', stars: '220,000', language: 'JavaScript', todayStars: '150' },
      { owner: 'microsoft', name: 'vscode', description: 'Visual Studio Code', stars: '165,432', language: 'TypeScript', todayStars: '89' },
      { owner: 'torvalds', name: 'linux', description: 'Linux kernel source tree', stars: '180,000', language: 'C', todayStars: '200' },
    ]);
    mockFetch.mockResolvedValue({ ok: true, status: 200, text: async () => html });

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(3);
    expect(items[0].title).toBe('facebook/react');
    expect(items[0].url).toBe('https://github.com/facebook/react');
    expect(items[0].content).toBe('A JavaScript library for building user interfaces');
    expect(items[0].metadata.stars).toBe(220000);
    expect(items[0].metadata.language).toBe('JavaScript');
    expect(items[0].metadata.todayStars).toBe(150);
  });

  // Test B: happy path — comma-separated stars parsed correctly (VS-1)
  it('should parse comma-separated star counts correctly', async () => {
    const html = makeTrendingHtml([
      { owner: 'user', name: 'repo', description: 'Test', stars: '1,234', todayStars: '56' },
    ]);
    mockFetch.mockResolvedValue({ ok: true, status: 200, text: async () => html });

    const items = await adapter.fetch(makeConfig());

    expect(items[0].metadata.stars).toBe(1234);
    expect(items[0].metadata.todayStars).toBe(56);
  });

  // Test C: happy path — description and language extracted (VS-1)
  it('should extract description and language from HTML', async () => {
    const html = makeTrendingHtml([
      { owner: 'owner', name: 'project', description: 'Amazing project for AI', stars: '500', language: 'Python' },
    ]);
    mockFetch.mockResolvedValue({ ok: true, status: 200, text: async () => html });

    const items = await adapter.fetch(makeConfig());

    expect(items[0].content).toBe('Amazing project for AI');
    expect(items[0].metadata.language).toBe('Python');
  });

  // Test D: boundary — empty HTML returns empty array
  it('should return empty array for empty HTML', async () => {
    mockFetch.mockResolvedValue({ ok: true, status: 200, text: async () => '' });

    const items = await adapter.fetch(makeConfig());

    expect(items).toEqual([]);
  });

  // Test E: boundary — HTML with no article elements returns empty array
  it('should return empty array when no article.Box-row elements exist', async () => {
    mockFetch.mockResolvedValue({ ok: true, status: 200, text: async () => '<html><body><div>No repos</div></body></html>' });

    const items = await adapter.fetch(makeConfig());

    expect(items).toEqual([]);
  });

  // Test F: boundary — article with missing href is skipped
  it('should skip articles with missing repo link href', async () => {
    const html = `<html><body>
      <article class="Box-row">
        <h2 class="h3 lh-condensed"><a class="Link"></a></h2>
      </article>
      <article class="Box-row">
        <h2 class="h3 lh-condensed">
          <a href="/valid/repo" class="Link">valid/repo</a>
        </h2>
        <div class="f6 color-fg-muted mt-2">
          <a href="/valid/repo/stargazers" class="tmp-mr-3 Link Link--muted d-inline-block">100</a>
        </div>
      </article>
    </body></html>`;
    mockFetch.mockResolvedValue({ ok: true, status: 200, text: async () => html });

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('valid/repo');
  });

  // Test G: error — network error propagates to caller (VS-2)
  it('should propagate network errors to caller', async () => {
    mockFetch.mockRejectedValue(new Error('getaddrinfo ENOTFOUND github.com'));

    await expect(adapter.fetch(makeConfig())).rejects.toThrow('getaddrinfo ENOTFOUND github.com');
  });

  // Test H: error — HTTP 503 throws error with status
  it('should throw error for non-200 HTTP responses', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 503, statusText: 'Service Unavailable' });

    await expect(adapter.fetch(makeConfig())).rejects.toThrow(/503/);
  });

  // Test I: happy path — custom URL from config
  it('should use custom URL from config when provided', async () => {
    const html = makeTrendingHtml([
      { owner: 'a', name: 'b', description: 'test', stars: '10' },
    ]);
    mockFetch.mockResolvedValue({ ok: true, status: 200, text: async () => html });
    const config = makeConfig({ config: { url: 'https://github.com/trending/python' } });

    await adapter.fetch(config);

    expect(mockFetch).toHaveBeenCalledWith(
      'https://github.com/trending/python',
      expect.objectContaining({ headers: expect.objectContaining({ 'User-Agent': expect.stringContaining('Athena') }) })
    );
  });

  // Test J: boundary — config with no URL uses default
  it('should use default github.com/trending URL when config has no url field', async () => {
    const html = makeTrendingHtml([]);
    mockFetch.mockResolvedValue({ ok: true, status: 200, text: async () => html });

    await adapter.fetch(makeConfig({ config: {} }));

    expect(mockFetch).toHaveBeenCalledWith('https://github.com/trending', expect.any(Object));
  });

  // Test: article with malformed href (no slash) is skipped
  it('should skip articles with repo path that has no slash', async () => {
    const html = `<html><body>
      <article class="Box-row">
        <h2 class="h3 lh-condensed"><a href="/singlename" class="Link">singlename</a></h2>
        <div class="f6 color-fg-muted mt-2">
          <a href="/singlename/stargazers" class="tmp-mr-3 Link Link--muted d-inline-block">10</a>
        </div>
      </article>
      <article class="Box-row">
        <h2 class="h3 lh-condensed"><a href="/valid/repo2" class="Link">valid/repo2</a></h2>
        <div class="f6 color-fg-muted mt-2">
          <a href="/valid/repo2/stargazers" class="tmp-mr-3 Link Link--muted d-inline-block">20</a>
        </div>
      </article>
    </body></html>`;
    mockFetch.mockResolvedValue({ ok: true, status: 200, text: async () => html });

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('valid/repo2');
  });

  // Test: missing description and language produce sensible defaults
  it('should handle missing description and language gracefully', async () => {
    const html = makeTrendingHtml([
      { owner: 'user', name: 'minimal-repo', stars: '5' },
    ]);
    mockFetch.mockResolvedValue({ ok: true, status: 200, text: async () => html });

    const items = await adapter.fetch(makeConfig());

    expect(items[0].content).toBe('');
    expect(items[0].metadata.language).toBeNull();
    expect(items[0].metadata.todayStars).toBe(0);
  });

  // Test: verifies exact selectors work with real-like HTML structure (kills selector mutations)
  it('should correctly extract fields using exact CSS selectors from real HTML structure', async () => {
    // This HTML has multiple p tags, multiple a tags, and multiple spans
    // Only the correct selectors should extract the right data
    const html = `<html><body>
      <article class="Box-row">
        <div class="float-right d-flex"><a href="/sponsors/owner1">Sponsor</a></div>
        <h2 class="h3 lh-condensed">
          <a href="/owner1/repo1" class="Link">
            <span class="text-normal">owner1 /</span>
            repo1
          </a>
        </h2>
        <p class="col-9 color-fg-muted my-1 tmp-pr-4">  Real description with spaces  </p>
        <p class="other-paragraph">Not the description</p>
        <div class="f6 color-fg-muted mt-2">
          <span class="tmp-mr-3 d-inline-block ml-0">
            <span itemprop="programmingLanguage">Rust</span>
          </span>
          <a href="/owner1/repo1/stargazers" class="tmp-mr-3 Link Link--muted d-inline-block">
            42,567
          </a>
          <a href="/owner1/repo1/forks" class="tmp-mr-3 Link Link--muted d-inline-block">1,200</a>
          <span data-view-component="true" class="d-inline-block float-sm-right">
            999 stars today
          </span>
        </div>
      </article>
    </body></html>`;
    mockFetch.mockResolvedValue({ ok: true, status: 200, text: async () => html });

    const items = await adapter.fetch(makeConfig());

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('owner1/repo1');
    expect(items[0].content).toBe('Real description with spaces');
    expect(items[0].metadata.stars).toBe(42567);
    expect(items[0].metadata.language).toBe('Rust');
    expect(items[0].metadata.todayStars).toBe(999);
  });

  // Test: HTTP error includes status text when available
  it('should include statusText in error when available', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 429, statusText: 'Too Many Requests' });

    await expect(adapter.fetch(makeConfig())).rejects.toThrow('Too Many Requests');
  });

  // [integration] feature #13 — fetches real GitHub trending page
  describe('real GitHub trending page', () => {
    it('should fetch and parse real github.com/trending page', async () => {
      const githubToken = process.env.GITHUB_TOKEN;
      if (!githubToken) {
        console.log('[integration] skipped — GITHUB_TOKEN not set');
        return;
      }

      const { fetch: realFetch } = await import('undici');
      const realAdapter = new GitHubTrendingAdapter(realFetch as any);

      let items: any[];
      try {
        items = await realAdapter.fetch(makeConfig());
      } catch (e: any) {
        // Network issues — skip gracefully
        if (e.code === 'UND_ERR_CONNECT_TIMEOUT' || e.message?.includes('fetch failed')) {
          console.warn('[integration] skipped — network error:', e.message);
          return;
        }
        throw e;
      }

      // GitHub trending page typically has 25 repos
      expect(items.length).toBeGreaterThan(0);
      expect(items.length).toBeLessThanOrEqual(30);

      // Verify first item has expected structure
      const first = items[0];
      expect(first.title).toMatch(/^[^/]+\/[^/]+$/); // owner/repo format
      expect(first.url).toMatch(/^https:\/\/github\.com\//);
      expect(typeof first.content).toBe('string');
      expect(typeof first.metadata.stars).toBe('number');
      expect(first.metadata.stars).toBeGreaterThanOrEqual(0);
    }, 15000);
  });
});
