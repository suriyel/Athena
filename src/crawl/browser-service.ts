import { exec } from 'child_process';
import { promisify } from 'util';
import type { PageSnapshot, SnapshotElement } from './types.js';

const execAsync = promisify(exec);

const AGENT_BROWSER_BIN = process.env.AGENT_BROWSER_BIN || 'agent-browser';

export class BrowserService {
  private sessionName: string;
  private usePlaywrightFallback = false;
  private playwrightPage: import('playwright').Page | null = null;
  private playwrightBrowser: import('playwright').Browser | null = null;

  /**
   * Creates a new BrowserService instance.
   * @param sessionName - The session identifier for the browser instance
   */
  constructor(sessionName = 'athena-crawl') {
    this.sessionName = sessionName;
  }

  /**
   * Opens a URL in the browser, with enhanced wait strategies for SPA pages.
   * @param url - The URL to navigate to
   * @returns Promise that resolves when the page is loaded
   */
  async open(url: string): Promise<void> {
    try {
      await execAsync(`${AGENT_BROWSER_BIN} --session ${this.sessionName} open ${url}`, { timeout: 30000 });
    } catch {
      this.usePlaywrightFallback = true;
      const { chromium } = await import('playwright');
      if (!this.playwrightBrowser) {
        this.playwrightBrowser = await chromium.launch({ headless: true });
      }
      const ctx = await this.playwrightBrowser.newContext();
      this.playwrightPage = await ctx.newPage();

      // Enhanced SPA handling: use domcontentloaded first, then wait for network
      await this.playwrightPage.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });

      // Wait for common SPA frameworks to hydrate and render content
      await this.waitForSPAContent();
    }
  }

  /**
   * Waits for SPA content to be fully rendered using multiple strategies.
   * Tries to detect common SPA patterns and waits for content to appear.
   */
  private async waitForSPAContent(): Promise<void> {
    if (!this.playwrightPage) return;

    // Strategy 1: Wait for document ready state
    await this.playwrightPage.waitForFunction(
      () => document.readyState === 'complete',
      { timeout: 15000 }
    ).catch(() => {});

    // Strategy 2: Wait for common content containers
    const contentSelectors = [
      'article',
      '[role="main"]',
      'main',
      '.content',
      '#content',
      '.main-content',
      '[class*="article"]',
      '[class*="post"]',
      '[class*="content"]',
    ];

    for (const selector of contentSelectors) {
      try {
        await this.playwrightPage.waitForSelector(selector, { timeout: 3000, state: 'attached' });
        break;
      } catch {
        // Try next selector
      }
    }

    // Strategy 3: Wait for network to settle (SPA data loading)
    await this.playwrightPage.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});

    // Strategy 4: Additional delay for client-side hydration
    await this.playwrightPage.waitForTimeout(2000);
  }

  /**
   * Captures a snapshot of the current page state including interactive elements.
   * @returns Promise resolving to a PageSnapshot with URL, title, and elements
   */
  async snapshot(): Promise<PageSnapshot> {
    const url = await this.getUrl();
    const title = await this.getTitle();
    let elements: SnapshotElement[] = [];

    try {
      const { stdout } = await execAsync(
        `${AGENT_BROWSER_BIN} --session ${this.sessionName} snapshot -i --json`,
        { timeout: 15000 }
      );
      const parsed = JSON.parse(stdout);
      elements = this.parseSnapshotElements(parsed);
    } catch {
      elements = await this.snapshotWithPlaywright();
    }

    return { url, title, elements, timestamp: Date.now() };
  }

  private parseSnapshotElements(data: unknown): SnapshotElement[] {
    if (!Array.isArray(data)) return [];
    return (data as Array<Record<string, unknown>>).map((el, i) => ({
      ref: `@e${i + 1}`,
      tag: (el.tag as string) || (el.role as string) || 'element',
      text: (el.text as string) || (el.name as string) || '',
      attrs: this.extractAttrs(el),
      visible: el.visible !== false,
      interactive: this.isInteractive(el),
    }));
  }

  private extractAttrs(el: Record<string, unknown>): Record<string, string> {
    const attrs: Record<string, string> = {};
    const known = ['href', 'src', 'placeholder', 'aria-label', 'title', 'role', 'type', 'name', 'value'];
    for (const k of known) {
      if (el[k] != null) attrs[k] = String(el[k]);
    }
    return attrs;
  }

  private isInteractive(el: Record<string, unknown>): boolean {
    const interactiveTags = ['a', 'button', 'input', 'select', 'textarea'];
    const interactiveRoles = ['button', 'link', 'checkbox', 'radio', 'textbox', 'menuitem'];
    const tag = String(el.tag || '').toLowerCase();
    const role = String(el.role || '').toLowerCase();
    return interactiveTags.includes(tag) || interactiveRoles.includes(role);
  }

  private async snapshotWithPlaywright(): Promise<SnapshotElement[]> {
    if (!this.playwrightPage) return [];
    const elements: SnapshotElement[] = [];
    const tags = ['a', 'button', 'input', 'select', 'textarea'];
    let idx = 0;
    for (const sel of tags) {
      const els = await this.playwrightPage.locator(sel).all();
      for (const el of els) {
        const text = await el.textContent().catch(() => '');
        const visible = await el.isVisible().catch(() => false);
        const attrs: Record<string, string> = {};
        for (const attr of ['href', 'src', 'placeholder', 'aria-label', 'title', 'type', 'name']) {
          const val = await el.getAttribute(attr).catch(() => null);
          if (val) attrs[attr] = val;
        }
        elements.push({ ref: `@e${++idx}`, tag: sel, text: text || '', attrs, visible, interactive: visible });
      }
    }
    return elements;
  }

  /**
   * Clicks on an element identified by its reference.
   * @param ref - The element reference (e.g., @e1) or CSS selector
   * @returns Promise that resolves when the click is complete
   */
  async click(ref: string): Promise<void> {
    if (this.usePlaywrightFallback) {
      await this.playwrightPage?.locator(ref).click();
    } else {
      await execAsync(`${AGENT_BROWSER_BIN} --session ${this.sessionName} click ${ref}`, { timeout: 15000 });
    }
  }

  /**
   * Fills an input field with the specified text.
   * @param ref - The element reference or CSS selector
   * @param text - The text to fill into the input
   * @returns Promise that resolves when the fill is complete
   */
  async fill(ref: string, text: string): Promise<void> {
    if (this.usePlaywrightFallback) {
      await this.playwrightPage?.locator(ref).fill(text);
    } else {
      await execAsync(`${AGENT_BROWSER_BIN} --session ${this.sessionName} fill "${ref}" "${text}"`, { timeout: 15000 });
    }
  }

  /**
   * Scrolls the page by the specified number of pixels.
   * @param px - The number of pixels to scroll vertically
   * @returns Promise that resolves when scrolling is complete
   */
  async scroll(px: number): Promise<void> {
    if (this.usePlaywrightFallback) {
      await this.playwrightPage?.evaluate(`window.scrollBy(0, ${px})`);
    } else {
      await execAsync(`${AGENT_BROWSER_BIN} --session ${this.sessionName} scroll ${px}`, { timeout: 10000 });
    }
  }

  /**
   * Waits for the specified number of milliseconds.
   * @param ms - The number of milliseconds to wait
   * @returns Promise that resolves after the delay
   */
  async wait(ms: number): Promise<void> {
    if (this.usePlaywrightFallback) {
      await this.playwrightPage?.waitForTimeout(ms);
    } else {
      await execAsync(`${AGENT_BROWSER_BIN} --session ${this.sessionName} wait ${ms}`, { timeout: ms + 5000 });
    }
  }

  /**
   * Extracts text content from the page or a specific selector.
   * @param selector - CSS selector or 'page'/'all' for full page content
   * @returns Promise resolving to the extracted text content
   */
  async extract(selector: string): Promise<string> {
    if (this.usePlaywrightFallback) {
      if (selector === 'page' || selector === 'all') {
        return (await this.playwrightPage?.textContent('body')) || '';
      }
      return (await this.playwrightPage?.textContent(selector)) || '';
    } else {
      const { stdout } = await execAsync(
        `${AGENT_BROWSER_BIN} --session ${this.sessionName} get text ${selector} --json`,
        { timeout: 10000 }
      );
      try { return JSON.parse(stdout); } catch { return stdout; }
    }
  }

  /**
   * Gets the current page URL.
   * @returns Promise resolving to the current URL string
   */
  async getUrl(): Promise<string> {
    if (this.usePlaywrightFallback) {
      return this.playwrightPage?.url() || '';
    }
    try {
      const { stdout } = await execAsync(
        `${AGENT_BROWSER_BIN} --session ${this.sessionName} get url`,
        { timeout: 5000 }
      );
      return stdout.trim();
    } catch { return ''; }
  }

  /**
   * Gets the current page title.
   * @returns Promise resolving to the page title string
   */
  async getTitle(): Promise<string> {
    if (this.usePlaywrightFallback) {
      return this.playwrightPage?.title() || '';
    }
    try {
      const { stdout } = await execAsync(
        `${AGENT_BROWSER_BIN} --session ${this.sessionName} get title`,
        { timeout: 5000 }
      );
      return stdout.trim();
    } catch { return ''; }
  }

  /**
   * Closes the browser session and releases resources.
   * @returns Promise that resolves when the browser is closed
   */
  async close(): Promise<void> {
    if (this.usePlaywrightFallback && this.playwrightBrowser) {
      await this.playwrightBrowser.close();
      this.playwrightBrowser = null;
      this.playwrightPage = null;
    } else {
      try { await execAsync(`${AGENT_BROWSER_BIN} --session ${this.sessionName} close`); } catch { /* ignore */ }
    }
  }
}
