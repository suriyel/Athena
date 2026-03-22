import * as cheerio from 'cheerio';
import type { SourceAdapter, SourceConfig, RawItem, SourceType } from './types.js';

const DEFAULT_URL = 'https://github.com/trending';

type FetchFn = (url: string, options?: Record<string, unknown>) => Promise<{ ok: boolean; status: number; statusText?: string; text(): Promise<string> }>;

export class GitHubTrendingAdapter implements SourceAdapter {
  readonly name = 'github-trending';
  readonly type: SourceType = 'github';
  private fetchFn: FetchFn;

  constructor(fetchFn?: FetchFn) {
    this.fetchFn = fetchFn ?? (globalThis.fetch as unknown as FetchFn);
  }

  async fetch(config: SourceConfig): Promise<RawItem[]> {
    const cfg = config.config as Record<string, unknown> | null;
    const url = (cfg?.url as string) || DEFAULT_URL;

    const response = await this.fetchFn(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Athena/1.0)' },
    });

    if (!response.ok) {
      throw new Error(`GitHub trending fetch failed: HTTP ${response.status} ${response.statusText ?? ''}`);
    }

    const html = await response.text();
    return this.parseTrendingPage(html);
  }

  private parseTrendingPage(html: string): RawItem[] {
    const $ = cheerio.load(html);
    const articles = $('article.Box-row');
    const results: RawItem[] = [];

    articles.each((_, el) => {
      const article = $(el);

      // Extract repo path from h2 > a href
      const repoPath = article.find('h2 a').attr('href')?.trim();
      if (!repoPath) return;

      const fullName = repoPath.replace(/^\//, '');
      if (!fullName.includes('/')) return;

      // Extract description
      const description = article.find('p.col-9').text().trim();

      // Extract stars count
      const starsText = article.find('a[href$="/stargazers"]').text().trim();
      const stars = parseInt(starsText.replace(/,/g, ''), 10) || 0;

      // Extract language
      const language = article.find('[itemprop="programmingLanguage"]').text().trim() || null;

      // Extract today's stars
      const todayText = article.find('span.d-inline-block.float-sm-right').text().trim();
      const todayStars = parseInt(todayText.replace(/,/g, ''), 10) || 0;

      results.push({
        title: fullName,
        url: `https://github.com/${fullName}`,
        content: description,
        metadata: { stars, language, todayStars },
      });
    });

    return results;
  }
}
