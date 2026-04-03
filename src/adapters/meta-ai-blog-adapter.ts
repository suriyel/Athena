import * as cheerio from 'cheerio';
import type { SourceAdapter, SourceConfig, RawItem, SourceType } from './types.js';
import type { CSSSelectors } from './qbitai-adapter.js';

const DEFAULT_URL = 'https://ai.meta.com/blog/';

type FetchFn = (url: string, options?: Record<string, unknown>) => Promise<{ ok: boolean; status: number; statusText?: string; text(): Promise<string> }>;

interface ModelPattern {
  pattern: RegExp;
  name: string | null;
}

const MODEL_PATTERNS: ModelPattern[] = [
  { pattern: /\bllama[- ]?4[- ]?scout\b/i, name: 'Llama 4 Scout' },
  { pattern: /\bllama[- ]?4[- ]?maverick\b/i, name: 'Llama 4 Maverick' },
  { pattern: /\bllama[- ]?4\b/i, name: 'Llama 4' },
  { pattern: /\bllama[- ]?3\.?3\b/i, name: 'Llama 3.3' },
  { pattern: /\bllama[- ]?3\.?2\b/i, name: 'Llama 3.2' },
  { pattern: /\bllama[- ]?3\.?1\b/i, name: 'Llama 3.1' },
  { pattern: /\bllama[- ]?3\b/i, name: 'Llama 3' },
  { pattern: /\bllama[- ]?2\b/i, name: 'Llama 2' },
  { pattern: /\bcode[- ]?llama\b/i, name: 'Code Llama' },
  { pattern: /\bsam[- ]?2\b/i, name: 'SAM 2' },
  { pattern: /\bsam\b/i, name: 'SAM' },
  { pattern: /\bimagine\b/i, name: 'Imagine' },
  { pattern: /\bllama\b/i, name: null },
];

interface ReleasePattern {
  keywords: string[];
  type: string;
}

const RELEASE_PATTERNS: ReleasePattern[] = [
  { keywords: ['deprecat', 'sunset', 'retire', 'end of life', 'eol'], type: 'deprecation' },
  { keywords: ['launch', 'introducing', 'announc', 'releas', 'now available', 'rolling out'], type: 'launch' },
  { keywords: ['update', 'improv', 'upgrad', 'new version', 'enhanced'], type: 'update' },
  { keywords: ['research', 'paper', 'study', 'findings'], type: 'research' },
];

export class MetaAIBlogAdapter implements SourceAdapter {
  readonly name = 'meta-ai-blog';
  readonly type: SourceType = 'model_vendor';
  private fetchFn: FetchFn;

  constructor(fetchFn?: FetchFn) {
    this.fetchFn = fetchFn ?? (globalThis.fetch as unknown as FetchFn);
  }

  async fetch(config: SourceConfig): Promise<RawItem[]> {
    const cfg = config.config as Record<string, unknown> | null;
    const selectors = cfg?.selectors as CSSSelectors | undefined;

    if (!selectors || !selectors.title) {
      throw new Error('Meta AI blog fetch failed: no selectors configured');
    }

    const url = (cfg?.url as string) || DEFAULT_URL;

    const configHeaders = (cfg?.headers as Record<string, string>) ?? {};
    const response = await this.fetchFn(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Athena/1.0)', ...configHeaders },
    });

    if (!response.ok) {
      throw new Error(`Meta AI blog fetch failed: HTTP ${response.status} ${response.statusText ?? ''}`);
    }

    const html = await response.text();
    return this.parseWithSelectors(html, selectors, url);
  }

  private parseWithSelectors(html: string, selectors: CSSSelectors, baseUrl: string): RawItem[] {
    const $ = cheerio.load(html);
    const articleSelector = selectors.article || 'article';
    const containers = $(articleSelector);
    const results: RawItem[] = [];

    let baseOrigin: string;
    try {
      baseOrigin = new URL(baseUrl).origin;
    } catch {
      baseOrigin = '';
    }

    containers.each((_, el) => {
      const container = $(el);

      const titleEl = container.find(selectors.title).first();
      const title = titleEl.text().trim();
      if (!title) return;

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

      const modelName = this.detectModelName(title, content);
      const releaseType = this.detectReleaseType(title, content);

      results.push({
        title,
        url,
        content,
        metadata: { author, date, model_name: modelName, release_type: releaseType },
      });
    });

    return results;
  }

  private detectModelName(title: string, content: string): string | null {
    const text = title + ' ' + content;
    for (const { pattern, name } of MODEL_PATTERNS) {
      const match = pattern.exec(text);
      if (match) {
        if (name === null) {
          return match[0].replace(/\s+/g, ' ').trim();
        }
        return name;
      }
    }
    return null;
  }

  private detectReleaseType(title: string, content: string): string | null {
    const text = (title + ' ' + content).toLowerCase();
    for (const { keywords, type } of RELEASE_PATTERNS) {
      if (keywords.some((kw) => text.includes(kw))) {
        return type;
      }
    }
    return null;
  }
}
