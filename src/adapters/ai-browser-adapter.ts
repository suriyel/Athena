import { chromium, type Browser, type Page } from 'playwright';
import type { SourceAdapter, SourceConfig, RawItem, SourceType } from './types.js';

const MINIMAX_API_BASE = 'https://api.minimax.chat';
const MINIMAX_MODEL = 'MiniMax-M2.7';
const MAX_CONTENT_LENGTH = 30000; // Characters to avoid token limits
const MAX_RETRIES = 3;
const RETRY_DELAY = 500;
const PROXY_SERVER = process.env.PROXY_SERVER || 'http://172.17.0.1:10808';
const AI_PROXY_URL = process.env.MINIMAX_PROXY || PROXY_SERVER;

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

  /**
   * Creates a new AIBrowserAdapter instance.
   * @param apiKey - The MiniMax API key for AI-powered content extraction
   * @param configName - The name identifier for this adapter instance
   */
  constructor(apiKey: string, configName: string = 'ai-browser') {
    this.apiKey = apiKey;
    this.name = configName;
  }

  /**
   * Fetches content from a URL and extracts structured article data using AI.
   * @param config - The source configuration containing URL and wait settings
   * @returns Promise resolving to an array of extracted raw items
   * @throws Error if URL is not configured or extraction fails
   */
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
        console.log(`[ai-browser] Launching Chromium via proxy ${PROXY_SERVER}...`);
        this.browser = await chromium.launch({
          headless: true,
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/usr/bin/chromium-browser',
          args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
        });
        console.log(`[ai-browser] Chromium launched successfully`);
      }

      const context = await this.browser.newContext({
        userAgent: 'Mozilla/5.0 (compatible; Athena/1.0)',
        proxy: { server: PROXY_SERVER },
      });
      page = await context.newPage();

      // Navigate and wait for network idle
      console.log(`[ai-browser] Navigating to ${adapterConfig.url} via proxy ${PROXY_SERVER}...`);
      await page.goto(adapterConfig.url, {
        waitUntil: 'networkidle',
        timeout: 600000,
      });
      console.log(`[ai-browser] Page loaded successfully`);

      // Additional wait if specified
      if (adapterConfig.waitForSelector) {
        await page.waitForSelector(adapterConfig.waitForSelector, { timeout: 10000 });
      } else if (adapterConfig.waitForTimeout) {
        await page.waitForTimeout(adapterConfig.waitForTimeout);
      } else {
        // Default wait for SPA pages to fully render - wait for common article container patterns
        try {
          await page.waitForFunction(
            () => {
              const articleContainers = document.querySelectorAll('article, .article-item, .post-item, [class*="article"], [class*="post"]');
              return articleContainers.length > 0;
            },
            { timeout: 10000 }
          );
        } catch {
          // Fallback to time-based wait
          await page.waitForTimeout(8000);
        }
      }

      // Extract content - focus on article/list structures
      console.log('[ai-browser] Extracting page content...');
      const content = await this.extractContent(page);
      console.log(`[ai-browser] Extracted ${content.length} chars of content`);

      // Send to MiniMax API for extraction
      console.log(`[ai-browser] Calling MiniMax AI for article extraction (proxy: ${AI_PROXY_URL})...`);
      const articles = await this.extractWithAI(content, adapterConfig.url);
      console.log(`[ai-browser] AI extracted ${articles.length} articles`);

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

  /**
   * Extracts text content from a page, prioritizing article-like structures.
   * Scrolls the page to trigger lazy-loaded content.
   * @param page - The Playwright page instance
   * @returns Promise resolving to extracted text content
   */
  private async extractContent(page: Page): Promise<string> {
    // Scroll the page to trigger lazy loading of content
    await page.evaluate(async () => {
      const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      for (let i = 0; i < 5; i++) {
        window.scrollBy(0, 500);
        await delay(500);
      }
      window.scrollTo(0, 0);
    });

    // Try to find article list content semantically
    const content = await page.evaluate((): string => {
      // Collect all article-like elements
      const collected: string[] = [];

      // Get all links with their text (useful for AI to understand page structure)
      const allLinks = Array.from(document.querySelectorAll('a[href]'))
        .slice(0, 100)
        .map(a => ({
          text: a.textContent?.trim() || '',
          href: a.getAttribute('href') || '',
        }))
        .filter(l => l.text && l.href && l.text.length > 5);

      if (allLinks.length > 0) {
        collected.push('LINKS FOUND ON PAGE:\n' + allLinks.map(l => `${l.text} -> ${l.href}`).join('\n'));
      }

      // Priority selectors for news sites
      const selectors = [
        'article',
        '[role="article"]',
        '.article-list',
        '.news-list',
        '.post-list',
        '.entry-list',
        'main',
        '#content',
        '#main',
        '.main-content',
        '.container',
      ];

      for (const selector of selectors) {
        const elements = document.querySelectorAll(selector);
        if (elements.length > 0) {
          elements.forEach((el: Element) => {
            const text = el.textContent?.trim();
            if (text && text.length > 50) {
              collected.push(text.slice(0, 5000));
            }
          });
        }
      }

      if (collected.length > 0) {
        return collected.join('\n\n=== SECTION ===\n\n');
      }
      return document.body?.textContent?.trim() || '';
    });

    // Truncate if too long
    if (content.length > MAX_CONTENT_LENGTH) {
      return content.slice(0, MAX_CONTENT_LENGTH) + '\n... [truncated]';
    }
    return content;
  }

  /**
   * Uses AI to extract article information from page content.
   * @param content - The page content to analyze
   * @param baseUrl - The base URL for resolving relative URLs
   * @returns Promise resolving to an array of extracted articles
   * @throws Error if AI extraction fails after retries
   */
  private async extractWithAI(content: string, baseUrl: string): Promise<ExtractedArticle[]> {
    const messages: MiniMaxMessage[] = [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildUserPrompt(content, baseUrl) },
    ];

    let lastError: Error | null = null;
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      try {
        const response = await this.callMiniMaxAPI(messages);
        return this.parseAIResponse(response, baseUrl);
      } catch (error) {
        lastError = error as Error;
        console.error(`[ai-browser] AI extraction attempt ${attempt + 1} failed:`, lastError.message);
        if (attempt < MAX_RETRIES - 1) {
          await this.sleep(RETRY_DELAY * (attempt + 1));
        }
      }
    }

    throw lastError || new Error('AI extraction failed after retries');
  }

  /**
   * Calls the MiniMax API with the provided messages.
   * @param messages - The conversation messages to send
   * @returns Promise resolving to the AI response content
   * @throws Error if the API call fails or returns an error
   */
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

  /**
   * Parses the AI response and extracts article data.
   * @param response - The raw AI response string
   * @param baseUrl - The base URL for resolving relative URLs
   * @returns Array of extracted articles
   * @throws Error if the response cannot be parsed as JSON
   */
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

  /**
   * Resolves a potentially relative URL against a base URL.
   * @param url - The URL to resolve (may be relative)
   * @param baseUrl - The base URL to resolve against
   * @returns The absolute URL
   */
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

  /**
   * Sleeps for the specified number of milliseconds.
   * @param ms - The number of milliseconds to sleep
   * @returns Promise that resolves after the delay
   */
  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /**
   * Performs flexible AI-powered extraction from a URL with an arbitrary goal.
   * The AI interprets the page content based on the provided goal description.
   * @param goal - Description of what to extract (e.g., 'extract all product names and prices')
   * @param url - The URL to scrape
   * @param waitForSelector - Optional CSS selector to wait for before extraction
   * @returns Promise resolving to extracted data as an array of objects
   * @throws Error if browser navigation or AI extraction fails
   */
  async extractWithGoal(goal: string, url: string, waitForSelector?: string): Promise<Record<string, unknown>[]> {
    let page: Page | null = null;
    try {
      // Launch browser if not already running
      if (!this.browser) {
        console.log(`[ai-browser] Launching Chromium via proxy ${PROXY_SERVER}...`);
        this.browser = await chromium.launch({
          headless: true,
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/usr/bin/chromium-browser',
          args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
        });
        console.log(`[ai-browser] Chromium launched successfully`);
      }

      const context = await this.browser.newContext({
        userAgent: 'Mozilla/5.0 (compatible; Athena/1.0)',
        proxy: { server: PROXY_SERVER },
      });
      page = await context.newPage();

      // Navigate and wait for network idle
      console.log(`[ai-browser] Navigating to ${url} via proxy ${PROXY_SERVER}...`);
      await page.goto(url, {
        waitUntil: 'networkidle',
        timeout: 600000,
      });
      console.log(`[ai-browser] Page loaded successfully`);

      // Handle wait strategies
      if (waitForSelector) {
        await page.waitForSelector(waitForSelector, { timeout: 10000 });
      } else {
        // Default wait for SPA pages to fully render
        try {
          await page.waitForFunction(
            () => document.readyState === 'complete',
            { timeout: 10000 }
          );
        } catch {
          await page.waitForTimeout(5000);
        }
      }

      // Extract content
      const content = await this.extractContent(page);

      // Use AI to extract based on goal
      const goalPrompt = `You are a data extraction assistant. The user wants to: ${goal}

Given the page content below, extract the requested information and return it as a valid JSON array of objects.
Each object should contain the relevant fields based on the extraction goal.
If no data matches the goal, return an empty array [].

Output ONLY valid JSON, no markdown or explanations.

Page content:
${content}

JSON array:`;

      const messages: MiniMaxMessage[] = [
        { role: 'user', content: goalPrompt },
      ];

      const response = await this.callMiniMaxAPI(messages);
      return this.parseGoalResponse(response);
    } finally {
      if (page) {
        await page.context().close();
      }
    }
  }

  /**
   * Parses the AI response for goal-based extraction.
   * @param response - The raw AI response string
   * @returns Parsed array of extracted objects
   */
  private parseGoalResponse(response: string): Record<string, unknown>[] {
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
      return JSON.parse(jsonStr) as Record<string, unknown>[];
    } catch {
      return [];
    }
  }

  /**
   * Closes the browser instance and releases resources.
   * @returns Promise that resolves when the browser is closed
   */
  async close(): Promise<void> {
    if (this.browser) {
      await this.browser.close();
    }
    this.browser = null;
  }
}
