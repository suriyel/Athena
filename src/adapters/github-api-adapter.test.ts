import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GitHubApiAdapter } from './github-api-adapter.js';
import type { SourceConfig } from './types.js';
import { createLogger } from '../logger/index.js';
import pino from 'pino';

// Security: N/A — internal adapter with no user-facing input

function createConfig(repos: string[], token?: string): SourceConfig {
  return {
    id: 1,
    name: 'github-api',
    type: 'github',
    enabled: true,
    config: { repos, ...(token ? { token } : {}) },
    createdAt: new Date(),
  };
}

function createMockFetch(responses: Map<string, { ok: boolean; status: number; json: () => Promise<unknown> }>) {
  return vi.fn(async (url: string) => {
    for (const [pattern, response] of responses) {
      if (url.includes(pattern)) return response;
    }
    return { ok: false, status: 404, json: async () => ({ message: 'Not Found' }) };
  });
}

describe('GitHubApiAdapter', () => {
  let logger: pino.Logger;

  beforeEach(() => {
    logger = createLogger({ level: 'silent' });
  });

  it('should have name "github-api" and type "github"', () => {
    const adapter = new GitHubApiAdapter(vi.fn(), logger);
    expect(adapter.name).toBe('github-api');
    expect(adapter.type).toBe('github');
  });

  // A1: Happy path — fetch single repo with full metadata
  it('should return RawItem with correct metadata for a valid repo', async () => {
    const mockFetch = createMockFetch(new Map([
      ['owner/repo', {
        ok: true,
        status: 200,
        json: async () => ({
          full_name: 'owner/repo',
          description: 'A great project',
          stargazers_count: 1500,
          forks_count: 200,
          open_issues_count: 50,
          topics: ['ai', 'ml'],
          language: 'Python',
        }),
      }],
    ]));

    const adapter = new GitHubApiAdapter(mockFetch, logger);
    const items = await adapter.fetch(createConfig(['owner/repo']));

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('owner/repo');
    expect(items[0].url).toBe('https://github.com/owner/repo');
    expect(items[0].content).toBe('A great project');
    expect(items[0].metadata.stars).toBe(1500);
    expect(items[0].metadata.forks).toBe(200);
    expect(items[0].metadata.open_issues).toBe(50);
    expect(items[0].metadata.topics).toEqual(['ai', 'ml']);
  });

  // A2: Happy path — fetch multiple repos
  it('should return RawItem for each repo in the list', async () => {
    const mockFetch = createMockFetch(new Map([
      ['a/b', {
        ok: true, status: 200,
        json: async () => ({ full_name: 'a/b', description: 'Repo A', stargazers_count: 100, forks_count: 10, open_issues_count: 5, topics: [], language: null }),
      }],
      ['c/d', {
        ok: true, status: 200,
        json: async () => ({ full_name: 'c/d', description: 'Repo C', stargazers_count: 200, forks_count: 20, open_issues_count: 15, topics: ['go'], language: 'Go' }),
      }],
    ]));

    const adapter = new GitHubApiAdapter(mockFetch, logger);
    const items = await adapter.fetch(createConfig(['a/b', 'c/d']));

    expect(items).toHaveLength(2);
    expect(items[0].title).toBe('a/b');
    expect(items[0].metadata.stars).toBe(100);
    expect(items[1].title).toBe('c/d');
    expect(items[1].metadata.stars).toBe(200);
    expect(items[1].metadata.topics).toEqual(['go']);
  });

  // A3: Happy path — token passed as Authorization header
  it('should send Authorization header when token is provided', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ full_name: 'x/y', description: '', stargazers_count: 0, forks_count: 0, open_issues_count: 0, topics: [], language: null }),
    });

    const adapter = new GitHubApiAdapter(mockFetch, logger);
    await adapter.fetch(createConfig(['x/y'], 'ghp_testtoken123'));

    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.github.com/repos/x/y',
      expect.objectContaining({
        headers: expect.objectContaining({
          Authorization: 'Bearer ghp_testtoken123',
        }),
      })
    );
  });

  // B1: Error — no token, warn about unauthenticated API
  it('should warn when no token is available and still make requests', async () => {
    const logSpy = vi.spyOn(logger, 'warn');
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ full_name: 'x/y', description: '', stargazers_count: 0, forks_count: 0, open_issues_count: 0, topics: [], language: null }),
    });

    // Temporarily unset GITHUB_TOKEN
    const origToken = process.env.GITHUB_TOKEN;
    delete process.env.GITHUB_TOKEN;

    const adapter = new GitHubApiAdapter(mockFetch, logger);
    const items = await adapter.fetch(createConfig(['x/y']));

    process.env.GITHUB_TOKEN = origToken;

    expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('unauthenticated'));
    expect(items).toHaveLength(1);
    // Verify no Authorization header
    expect(mockFetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.not.objectContaining({ Authorization: expect.any(String) }),
      })
    );
  });

  // B2: Error — HTTP 404 for one repo, skip it, process others
  it('should skip repos that return 404 and process remaining', async () => {
    const logSpy = vi.spyOn(logger, 'warn');
    const mockFetch = vi.fn()
      .mockResolvedValueOnce({ ok: false, status: 404, json: async () => ({ message: 'Not Found' }) })
      .mockResolvedValueOnce({
        ok: true, status: 200,
        json: async () => ({ full_name: 'good/repo', description: 'OK', stargazers_count: 500, forks_count: 50, open_issues_count: 5, topics: [], language: 'Rust' }),
      });

    const adapter = new GitHubApiAdapter(mockFetch, logger);
    const items = await adapter.fetch(createConfig(['missing/repo', 'good/repo']));

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('good/repo');
    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({ fullName: 'missing/repo' }),
      expect.stringContaining('skipping')
    );
  });

  // B3: Error — network error propagated to caller
  it('should propagate network errors for PipelineService retry', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new TypeError('fetch failed'));

    const adapter = new GitHubApiAdapter(mockFetch, logger);

    await expect(adapter.fetch(createConfig(['x/y']))).rejects.toThrow('fetch failed');
  });

  // C1: Boundary — empty repos list
  it('should return empty array when repos list is empty', async () => {
    const mockFetch = vi.fn();
    const adapter = new GitHubApiAdapter(mockFetch, logger);

    const items = await adapter.fetch(createConfig([]));

    expect(items).toEqual([]);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  // C2: Boundary — invalid repo format (no '/')
  it('should skip repos with invalid format and warn', async () => {
    const logSpy = vi.spyOn(logger, 'warn');
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ full_name: 'a/b', description: 'valid', stargazers_count: 10, forks_count: 1, open_issues_count: 0, topics: [], language: null }),
    });

    const adapter = new GitHubApiAdapter(mockFetch, logger);
    const items = await adapter.fetch(createConfig(['invalidformat', 'a/b']));

    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('a/b');
    expect(logSpy).toHaveBeenCalledWith(
      expect.objectContaining({ fullName: 'invalidformat' }),
      expect.stringContaining('Invalid')
    );
  });

  // C3: Boundary — null description fallback for both content and summary
  it('should use empty string for content and summary when description is null', async () => {
    const mockFetch = createMockFetch(new Map([
      ['x/y', {
        ok: true, status: 200,
        json: async () => ({ full_name: 'x/y', description: null, stargazers_count: 0, forks_count: 0, open_issues_count: 0, topics: [], language: null }),
      }],
    ]));

    const adapter = new GitHubApiAdapter(mockFetch, logger);
    const items = await adapter.fetch(createConfig(['x/y']));

    expect(items[0].content).toBe('');
    expect(items[0].metadata.summary).toBe('');
  });

  // C4: Boundary — missing topics field
  it('should default to empty array when topics is undefined', async () => {
    const mockFetch = createMockFetch(new Map([
      ['x/y', {
        ok: true, status: 200,
        json: async () => ({ full_name: 'x/y', description: 'test', stargazers_count: 0, forks_count: 0, open_issues_count: 0, language: null }),
      }],
    ]));

    const adapter = new GitHubApiAdapter(mockFetch, logger);
    const items = await adapter.fetch(createConfig(['x/y']));

    expect(items[0].metadata.topics).toEqual([]);
  });
  // Verify metadata.category is always 'github'
  it('should set metadata.category to github for all items', async () => {
    const mockFetch = createMockFetch(new Map([
      ['x/y', {
        ok: true, status: 200,
        json: async () => ({ full_name: 'x/y', description: 'test', stargazers_count: 10, forks_count: 1, open_issues_count: 0, topics: [], language: null }),
      }],
    ]));

    const adapter = new GitHubApiAdapter(mockFetch, logger);
    const items = await adapter.fetch(createConfig(['x/y']));

    expect(items[0].metadata.category).toBe('github');
  });

  // Verify empty repos returns [] without making any fetch calls
  it('should not call fetch when repos list is empty', async () => {
    const mockFetch = vi.fn();
    const adapter = new GitHubApiAdapter(mockFetch, logger);

    const result = await adapter.fetch(createConfig([]));

    expect(result).toEqual([]);
    expect(result).toHaveLength(0);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  // Verify User-Agent and Accept headers are sent
  it('should send User-Agent and Accept headers on API requests', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true, status: 200,
      json: async () => ({ full_name: 'x/y', description: '', stargazers_count: 0, forks_count: 0, open_issues_count: 0, topics: [], language: null }),
    });

    const adapter = new GitHubApiAdapter(mockFetch, logger);
    await adapter.fetch(createConfig(['x/y'], 'token'));

    expect(mockFetch).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        headers: expect.objectContaining({
          'User-Agent': 'Athena/1.0',
          'Accept': 'application/vnd.github.v3+json',
        }),
      })
    );
  });

  // Verify config with no repos field defaults to empty
  it('should handle config with no repos field gracefully', async () => {
    const mockFetch = vi.fn();
    const adapter = new GitHubApiAdapter(mockFetch, logger);

    const config: SourceConfig = {
      id: 1, name: 'test', type: 'github', enabled: true, config: {}, createdAt: new Date(),
    };
    const items = await adapter.fetch(config);

    expect(items).toEqual([]);
  });

  // Verify config with null config object
  it('should handle null config object gracefully', async () => {
    const mockFetch = vi.fn();
    const adapter = new GitHubApiAdapter(mockFetch, logger);

    const config: SourceConfig = {
      id: 1, name: 'test', type: 'github', enabled: true, config: null, createdAt: new Date(),
    };
    const items = await adapter.fetch(config);

    expect(items).toEqual([]);
  });
});

// [integration] feature#14 — uses real GitHub API
describe('GitHubApiAdapter real API', () => {
  it('should fetch real repo details from GitHub API', async () => {
    const logger = createLogger({ level: 'silent' });
    const adapter = new GitHubApiAdapter(undefined, logger);

    const config = createConfig(['octocat/Hello-World']);
    const items = await adapter.fetch(config);

    expect(items).toHaveLength(1);
    const item = items[0];

    // Verify structural correctness — title/url match expected format
    expect(item.title).toBe('octocat/Hello-World');
    expect(item.url).toBe('https://github.com/octocat/Hello-World');

    // Verify content is the repo description (a real string, not empty for this well-known repo)
    expect(typeof item.content).toBe('string');
    expect(item.content.length).toBeGreaterThan(0);

    // Verify metadata fields are present and of correct type with meaningful values
    // octocat/Hello-World is a well-known repo with stable stars > 1000
    expect(item.metadata.stars).toBeGreaterThan(1000);
    expect(typeof item.metadata.forks).toBe('number');
    expect(item.metadata.forks).toBeGreaterThanOrEqual(0);
    expect(typeof item.metadata.open_issues).toBe('number');
    expect(item.metadata.open_issues).toBeGreaterThanOrEqual(0);
    expect(Array.isArray(item.metadata.topics)).toBe(true);

    // Verify enrichment metadata fields
    expect(item.metadata.category).toBe('github');
    expect(typeof item.metadata.date).toBe('string');
    expect(typeof item.metadata.summary).toBe('string');
  });
});
