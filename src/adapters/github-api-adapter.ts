import type { SourceAdapter, SourceConfig, RawItem, SourceType } from './types.js';
import type pino from 'pino';

const API_BASE = 'https://api.github.com/repos';

interface RepoDetail {
  full_name: string;
  description: string | null;
  stargazers_count: number;
  forks_count: number;
  open_issues_count: number;
  topics?: string[];
  language: string | null;
}

type FetchFn = (url: string, options?: Record<string, unknown>) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export class GitHubApiAdapter implements SourceAdapter {
  readonly name = 'github-api';
  readonly type: SourceType = 'github';
  private fetchFn: FetchFn;
  private logger: pino.Logger;

  constructor(fetchFn?: FetchFn, logger?: pino.Logger) {
    this.fetchFn = fetchFn ?? (globalThis.fetch as unknown as FetchFn);
    this.logger = logger ?? ({ info: () => {}, warn: () => {}, error: () => {} } as unknown as pino.Logger);
  }

  async fetch(config: SourceConfig): Promise<RawItem[]> {
    const cfg = config.config as { repos?: string[]; token?: string } | null;
    const repos = cfg?.repos ?? [];
    const token = cfg?.token ?? process.env.GITHUB_TOKEN ?? '';

    if (!token) {
      this.logger.warn('No GITHUB_TOKEN — using unauthenticated API (lower rate limit)');
    }

    if (repos.length === 0) {
      return [];
    }

    const results: RawItem[] = [];

    for (const fullName of repos) {
      const parts = fullName.split('/');
      if (parts.length !== 2 || !parts[0] || !parts[1]) {
        this.logger.warn({ fullName }, 'Invalid repo format, skipping');
        continue;
      }

      const [owner, repo] = parts;

      try {
        const detail = await this.fetchRepoDetails(owner, repo, token);
        results.push({
          title: detail.full_name,
          url: `https://github.com/${detail.full_name}`,
          content: detail.description ?? '',
          metadata: {
            stars: detail.stargazers_count,
            forks: detail.forks_count,
            open_issues: detail.open_issues_count,
            topics: detail.topics ?? [],
            category: 'github',
            date: new Date().toISOString(),
            language: detail.language ?? null,
            summary: detail.description ?? '',
          },
        });
      } catch (error) {
        const msg = (error as Error).message;
        // 404 = repo not found, skip it; other errors propagate for retry
        if (msg.includes('HTTP 404')) {
          this.logger.warn({ fullName, error: msg }, 'Repo not found, skipping');
          continue;
        }
        throw error;
      }
    }

    return results;
  }

  private async fetchRepoDetails(owner: string, repo: string, token: string): Promise<RepoDetail> {
    const headers: Record<string, string> = {
      'User-Agent': 'Athena/1.0',
      'Accept': 'application/vnd.github.v3+json',
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await this.fetchFn(`${API_BASE}/${owner}/${repo}`, { headers });

    if (!response.ok) {
      throw new Error(`GitHub API error: HTTP ${response.status}`);
    }

    return (await response.json()) as RepoDetail;
  }
}
