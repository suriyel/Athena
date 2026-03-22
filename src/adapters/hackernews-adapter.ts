import * as cheerio from 'cheerio';
import type { SourceAdapter, SourceConfig, RawItem, SourceType } from './types.js';

const DEFAULT_URL = 'https://news.ycombinator.com/';

type FetchFn = (url: string, options?: Record<string, unknown>) => Promise<{ ok: boolean; status: number; statusText?: string; text(): Promise<string> }>;

export class HackerNewsAdapter implements SourceAdapter {
  readonly name = 'hackernews';
  readonly type: SourceType = 'news';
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
      throw new Error(`HackerNews fetch failed: HTTP ${response.status} ${response.statusText ?? ''}`);
    }

    const html = await response.text();
    return this.parseHNPage(html);
  }

  private parseHNPage(html: string): RawItem[] {
    const $ = cheerio.load(html);
    const rows = $('tr.athing');
    const results: RawItem[] = [];

    rows.each((_, el) => {
      const row = $(el);

      // Extract title and link
      const titleLink = row.find('.titleline > a').first();
      const title = titleLink.text().trim();
      const href = titleLink.attr('href');
      if (!title || !href) return;

      // Build full URL
      let url: string;
      if (href.startsWith('item?id=')) {
        url = 'https://news.ycombinator.com/' + href;
      } else if (href.startsWith('http')) {
        url = href;
      } else {
        return; // skip malformed URLs
      }

      // Extract site domain as content
      const siteStr = row.find('.sitestr').text().trim() || '';

      // Get subtext row (next sibling tr)
      const subtextRow = row.next('tr');
      const subline = subtextRow.find('.subline');

      // Extract score
      const scoreText = subline.find('.score').text().trim();
      const score = parseInt(scoreText, 10) || 0;

      // Extract comment count from last link in subline
      const commentLinks = subline.find('a');
      const lastLinkText = commentLinks.last().text().trim();
      let commentCount = 0;
      if (lastLinkText.includes('comment')) {
        commentCount = parseInt(lastLinkText, 10) || 0;
      }

      results.push({
        title,
        url,
        content: siteStr,
        metadata: { score, commentCount },
      });
    });

    return results;
  }
}
