import * as cheerio from 'cheerio';
import type { SourceAdapter, SourceConfig, RawItem, SourceType } from './types.js';

const DEFAULT_URL = 'https://techcrunch.com/category/artificial-intelligence/';

type FetchFn = (url: string, options?: Record<string, unknown>) => Promise<{ ok: boolean; status: number; statusText?: string; text(): Promise<string> }>;

export interface CSSSelectors {
  article?: string;
  title: string;
  link?: string;
  content?: string;
  author?: string;
  date?: string;
}

export class TechCrunchAdapter implements SourceAdapter {
  readonly name = 'techcrunch';
  readonly type: SourceType = 'news';
  private fetchFn: FetchFn;

  constructor(fetchFn?: FetchFn) {
    this.fetchFn = fetchFn ?? (globalThis.fetch as unknown as FetchFn);
  }

  async fetch(config: SourceConfig): Promise<RawItem[]> {
    const cfg = config.config as Record<string, unknown> | null;
    const selectors = cfg?.selectors as CSSSelectors | undefined;

    if (!selectors || !selectors.title) {
      throw new Error('TechCrunch fetch failed: no selectors configured');
    }

    const url = (cfg?.url as string) || DEFAULT_URL;

    const configHeaders = (cfg?.headers as Record<string, string>) ?? {};
    const response = await this.fetchFn(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Athena/1.0)', ...configHeaders },
    });

    if (!response.ok) {
      throw new Error(`TechCrunch fetch failed: HTTP ${response.status} ${response.statusText ?? ''}`);
    }

    const html = await response.text();
    return this.parseWithSelectors(html, selectors, url);
  }

  private parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string): RawItem[] {
    const $ = cheerio.load(html);
    const articleSelector = selectors.article || 'article';
    const containers = $(articleSelector);
    const results: RawItem[] = [];

    // Extract base origin for resolving relative URLs
    let baseOrigin: string;
    try {
      baseOrigin = new URL(baseUrl).origin;
    } catch {
      baseOrigin = '';
    }

    containers.each((_, el) => {
      const container = $(el);

      // Extract title
      const titleEl = container.find(selectors.title).first();
      const title = titleEl.text().trim();
      if (!title) return;

      // Extract URL — try link selector, then title anchor, then any container anchor
      const linkEl = selectors.link
        ? container.find(selectors.link).first()
        : (titleEl.find('a').first().length ? titleEl.find('a').first() : container.find('a').first());
      const href = linkEl.attr('href');
      if (!href) return;

      let url: string;
      if (href.startsWith('http')) {
        url = href;
      } else {
        url = baseOrigin + href;
      }

      // Extract optional fields
      const content = selectors.content
        ? container.find(selectors.content).first().text().trim()
        : '';

      const authorText = selectors.author
        ? container.find(selectors.author).first().text().trim()
        : '';
      const author = authorText || null;

      const dateText = selectors.date
        ? container.find(selectors.date).first().text().trim()
        : '';
      const date = dateText || null;

      results.push({
        title,
        url,
        content,
        metadata: { author, date },
      });
    });

    return results;
  }
}
