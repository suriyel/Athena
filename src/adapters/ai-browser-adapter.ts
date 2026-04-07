import { chromium, type Browser, type Page } from 'playwright';
import type { SourceAdapter, SourceConfig, RawItem, SourceType } from './types.js';

const MINIMAX_API_BASE = 'https://api.minimax.chat';
const MINIMAX_MODEL = 'abab6.5s-chat';
const MAX_CONTENT_LENGTH = 30000; // Characters to avoid token limits
const MAX_RETRIES = 3;
const RETRY_DELAY = 1000;

interface AIAdapterConfig {
  url: string;
  name: string;
  waitForSelector?: string;
  waitForTimeout?: number;
}

interface MiniMaxMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface MiniMaxResponse {
  choices?: Array<{
    message: {
      content: string;
    };
  }>;
  error?: {
    message: string;
    code: string;
  };
}

interface ExtractedArticle {
  title: string;
  url: string;
  summary?: string;
  author?: string;
  date?: string;
}

const SYSTEM_PROMPT = `You are a web content extraction assistant. Your task is to extract article information from web page content.

You must output a valid JSON array of articles. Each article object must have:
- "title": string (required) - the article title
- "url": string (required) - the article URL (make it absolute if relative)
- "summary": string (optional) - a brief summary of the article
- "author": string (optional) - the author name
- "date": string (optional) - the publication date in any format

Rules:
1. Only output valid JSON, no markdown code blocks or explanations
2. If you cannot find any articles, output an empty array []
3. Deduplicate articles by URL
4. Make all URLs absolute (prepend the base URL if needed)
5. Extract only real articles, not navigation links or ads`;

function buildUserPrompt(content: string, baseUrl: string): string {
  return `Extract article information from this web page content.

Base URL: ${baseUrl}

Page content:
${content}

Output only the JSON array of articles:`;
}

export class AIBrowserAdapter implements SourceAdapter {
  readonly name: string;
  readonly type: SourceType = 'news';
  private apiKey: string;
  private browser: Browser | null = null;

  constructor(apiKey: string, configName: string = 'ai-browser') {
    this.apiKey = apiKey;
    this.name = configName;
  }

  async fetch(config: SourceConfig): Promise<RawItem[]> {
    const cfg = config.config as Record<string, unknown> | null;
    const adapterConfig: AIAdapterConfig = {
      url: (cfg?.url as string) || '',
      name: config.name,
      waitForSelector: cfg?.waitForSelector as string | undefined,
      waitForTimeout: cfg?.waitForTimeout as number | undefined,
    };

    if (!adapterConfig.url) {
      throw new Error('AI Browser adapter: no URL configured');
    }

    let page: Page | null = null;
    try {
      // Launch browser if not already running
      if (!this.browser) {
        this.browser = await chromium.launch({
          headless: true,
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/usr/bin/chromium-browser',
          args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
        });
      }

      const context = await this.browser.newContext({
        userAgent: 'Mozilla/5.0 (compatible; Athena/1.0)',
      });
      page = await context.newPage();

      // Navigate and wait for network idle
      await page.goto(adapterConfig.url, {
        waitUntil: 'networkidle',
        timeout: 30000,
      });

      // Additional wait if specified
      if (adapterConfig.waitForSelector) {
        await page.waitForSelector(adapterConfig.waitForSelector, { timeout: 10000 });
      } else if (adapterConfig.waitForTimeout) {
        await page.waitForTimeout(adapterConfig.waitForTimeout);
      }

      // Extract content - focus on article/list structures
      const content = await this.extractContent(page);

      // Send to MiniMax API for extraction
      const articles = await this.extractWithAI(content, adapterConfig.url);

      return articles.map((article) => ({
        title: article.title,
        url: article.url,
        content: article.summary || '',
        metadata: {
          author: article.author || null,
          date: article.date || null,
        },
      }));
    } finally {
      if (page) {
        await page.context().close();
      }
    }
  }

  private async extractContent(page: Page): Promise<string> {
    // Try to find article list content semantically
    const content = await page.evaluate((): string => {
      // Priority: article tags, list structures, main content areas
      const selectors = [
        'article',
        '[role="article"]',
        '.article-list',
        '.news-list',
        '.post-list',
        'main',
        '#content',
        '#main',
        'body',
      ];

      for (const selector of selectors) {
        const elements = document.querySelectorAll(selector);
        if (elements.length > 0) {
          // Extract text content with structure hints
          const parts: string[] = [];
          elements.forEach((el: Element) => {
            const text = el.textContent?.trim();
            if (text && text.length > 100) {
              // Also capture link URLs for better extraction
              const links = el.querySelectorAll('a[href]');
              const linkInfo: string[] = [];
              links.forEach((link: Element) => {
                const href = link.getAttribute('href');
                const linkText = link.textContent?.trim();
                if (href && linkText) {
                  linkInfo.push(`[${linkText}](${href})`);
                }
              });
              parts.push(text + '\n' + linkInfo.slice(0, 50).join('\n'));
            }
          });
          if (parts.length > 0) {
            return parts.join('\n\n---\n\n');
          }
        }
      }
      return document.body?.textContent || '';
    });

    // Truncate if too long
    if (content.length > MAX_CONTENT_LENGTH) {
      return content.slice(0, MAX_CONTENT_LENGTH) + '\n... [truncated]';
    }
    return content;
  }

  private async extractWithAI(content: string, baseUrl: string): Promise<ExtractedArticle[]> {
    const messages: MiniMaxMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildUserPrompt(content, baseUrl) },
    ];

    const lastError: Error | null = null;
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      try {
        const response = await this.callMiniMaxAPI(messages);
        return this.parseAIResponse(response, baseUrl);
      } catch (error) {
        const err = error as Error;
        if (attempt < MAX_RETRIES - 1) {
          await this.sleep(RETRY_DELAY * (attempt + 1));
        }
        throw err;
      }
    }

    throw lastError || new Error('AI extraction failed after retries');
  }

  private async callMiniMaxAPI(messages: MiniMaxMessage[]): Promise<string> {
    const response = await fetch(`${MINIMAX_API_BASE}/v1/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({
        model: MINIMAX_MODEL,
        messages,
        temperature: 0.1,
        max_tokens: 4096,
      }),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`MiniMax API error: ${response.status} - ${text}`);
    }

    const data = (await response.json()) as MiniMaxResponse;

    if (data.error) {
      throw new Error(`MiniMax API error: ${data.error.message}`);
    }

    if (!data.choices || data.choices.length === 0) {
      throw new Error('MiniMax API returned no choices');
    }

    return data.choices[0].message.content;
  }

  private parseAIResponse(response: string, baseUrl: string): ExtractedArticle[] {
    // Try to extract JSON from the response
    let jsonStr = response.trim();

    // Remove markdown code blocks if present
    if (jsonStr.startsWith('```')) {
      const lines = jsonStr.split('\n');
      jsonStr = lines.slice(1, -1).join('\n');
    }

    // Try to find JSON array in the response
    const arrayMatch = jsonStr.match(/\[[\s\S]*\]/);
    if (arrayMatch) {
      jsonStr = arrayMatch[0];
    }

    try {
      const articles = JSON.parse(jsonStr) as ExtractedArticle[];
      return articles.map((article) => ({
        ...article,
        url: this.resolveUrl(article.url, baseUrl),
      }));
    } catch {
      throw new Error(`Failed to parse AI response as JSON: ${jsonStr.slice(0, 200)}`);
    }
  }

  private resolveUrl(url: string, baseUrl: string): string {
    if (url.startsWith('http://') || url.startsWith('https://')) {
      return url;
    }
    try {
      const base = new URL(baseUrl);
      return new URL(url, base).href;
    } catch {
      return url;
    }
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
      this.browser = null;
    }
  }
}
