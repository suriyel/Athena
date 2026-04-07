import { CrawlConfig, CrawlResult, AIAction, ExtractedContent } from './types.js';
import { MiniMaxAI } from './minimax-ai.js';
import { BrowserService } from './browser-service.js';

const SYSTEM_PROMPT_EXTRACT = `You are a data extraction expert. Given extracted page content, organize it into a structured JSON object.

Output a valid JSON object with:
- "title": string - page/article title
- "url": string - current URL
- "text": string - main text content (summarized if long)
- "data": object - any structured key-value pairs found
- "items": array - if there are list/table items, each as an object

Rules:
1. Output ONLY valid JSON, no markdown or explanation
2. If content is a list of items, put them in "items" array
3. Summarize long text to key information
4. Return empty object {} if nothing useful found`;

export class CrawlerService {
  private ai: MiniMaxAI;
  private apiKey: string;
  private maxSteps: number;
  private waitAfterAction: number;
  private maxContentLength: number;

  /**
   * Creates a new CrawlerService instance.
   * @param apiKey - The MiniMax API key for AI-powered navigation
   * @param maxSteps - Maximum number of navigation steps per crawl (default: 10)
   * @param waitAfterAction - Milliseconds to wait after each action (default: 2000)
   * @param maxContentLength - Maximum content length to process (default: 20000)
   */
  constructor(
    apiKey: string,
    maxSteps = 10,
    waitAfterAction = 2000,
    maxContentLength = 20000
  ) {
    this.ai = new MiniMaxAI(apiKey);
    this.apiKey = apiKey;
    this.maxSteps = maxSteps;
    this.waitAfterAction = waitAfterAction;
    this.maxContentLength = maxContentLength;
  }

  /**
   * Executes an AI-guided crawl of a web page.
   * @param config - The crawl configuration with URL and goal
   * @returns Promise resolving to the crawl result with extracted data
   */
  async crawl(config: CrawlConfig): Promise<CrawlResult> {
    const browser = new BrowserService(`athena-${Date.now()}`);
    const actions: AIAction[] = [];
    const extractedItems: Array<Record<string, unknown>> = [];
    const maxSteps = config.maxSteps || this.maxSteps;
    const waitTime = config.waitAfterAction || this.waitAfterAction;

    try {
      // Step 1: Open the URL
      console.log(`[Crawler] Opening ${config.url}`);
      await browser.open(config.url);
      await browser.wait(waitTime);

      // Step 2: AI-guided navigation loop
      for (let step = 0; step < maxSteps; step++) {
        const snapshot = await browser.snapshot();
        console.log(`[Crawler] Step ${step + 1}: ${snapshot.url} - ${snapshot.elements.length} elements`);

        // Ask AI what to do next
        const action = await this.ai.decideAction(snapshot, config.goal, actions, maxSteps);
        action.reason = `[Step ${step + 1}] ${action.reason || ''}`;
        actions.push(action);
        console.log(`[Crawler] AI Action: ${action.type} ${action.target || ''} - ${action.reason || ''}`);

        switch (action.type) {
          case 'done':
            return {
              success: true,
              url: config.url,
              goal: config.goal,
              actions,
              extracted: { items: extractedItems },
            };

          case 'extract': {
            const content = await browser.extract(action.extract || 'page');
            if (content) {
              const parsed = await this.parseExtractedContent(content, config.url);
              if (parsed.items) extractedItems.push(...parsed.items);
              else if (Object.keys(parsed).length > 0) extractedItems.push(parsed as Record<string, unknown>);
            }
            break;
          }

          case 'click':
            if (action.target) await browser.click(action.target);
            break;

          case 'fill':
            if (action.target && action.value) await browser.fill(action.target, action.value);
            break;

          case 'scroll':
            await browser.scroll(parseInt(action.value || '500'));
            break;

          case 'wait':
            await browser.wait(parseInt(action.value || '2000'));
            break;

          case 'navigate':
            if (action.target) await browser.open(action.target);
            break;
        }

        await browser.wait(waitTime);
      }

      // Final extraction after max steps
      const finalContent = await browser.extract('page');
      const parsed = await this.parseExtractedContent(finalContent, config.url);
      if (parsed.items) extractedItems.push(...parsed.items);
      else if (Object.keys(parsed).length > 0) extractedItems.push(parsed as Record<string, unknown>);

      return {
        success: true,
        url: config.url,
        goal: config.goal,
        actions,
        extracted: { items: extractedItems },
      };
    } catch (error) {
      return {
        success: false,
        url: config.url,
        goal: config.goal,
        actions,
        extracted: { text: (error as Error).message },
        error: (error as Error).message,
      };
    } finally {
      await browser.close();
    }
  }

  private async parseExtractedContent(content: string, url: string): Promise<ExtractedContent> {
    const truncated = content.slice(0, this.maxContentLength);
    try {
      const response = await fetch(`${'https://api.minimax.chat'}/v1/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: 'MiniMax-M2.7',
          messages: [
            { role: 'system', content: SYSTEM_PROMPT_EXTRACT },
            { role: 'user', content: `URL: ${url}\n\nContent:\n${truncated}` },
          ],
          temperature: 0.1,
          max_tokens: 2048,
        }),
      });
      const data = (await response.json()) as { choices?: Array<{ message: { content: string } }> };
      const text = data.choices?.[0]?.message?.content || '{}';
      return JSON.parse(text);
    } catch {
      return { text: truncated.slice(0, 2000) };
    }
  }
}
