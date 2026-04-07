import { PageSnapshot, AIAction, AIActionType } from './types.js';

const MINIMAX_API_BASE = 'https://api.minimax.chat';
const MINIMAX_MODEL = 'MiniMax-M2.7';

interface MiniMaxMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

interface MiniMaxResponse {
  choices?: Array<{
    message: { content: string };
  }>;
  error?: { message: string; code: string };
}

export class MiniMaxAI {
  private apiKey: string;
  private maxRetries: number;

  /**
   * Creates a new MiniMaxAI instance.
   * @param apiKey - The MiniMax API key
   * @param maxRetries - Maximum number of retry attempts for API calls (default: 3)
   */
  constructor(apiKey: string, maxRetries = 3) {
    this.apiKey = apiKey;
    this.maxRetries = maxRetries;
  }

  /**
   * Decides the next browser action based on the current page state and goal.
   * @param snapshot - The current page snapshot with interactive elements
   * @param goal - The overall goal to achieve
   * @param history - Previous actions taken in this session
   * @param maxSteps - Maximum number of steps allowed
   * @returns Promise resolving to the next action to take
   */
  async decideAction(
    snapshot: PageSnapshot,
    goal: string,
    history: AIAction[],
    maxSteps: number
  ): Promise<AIAction> {
    const systemPrompt = `You are a web browsing assistant. Given a page snapshot and a goal, decide the next action.

Available actions:
- click <ref>: Click an element (e.g., "click @e3")
- fill <ref> <text>: Fill an input field
- scroll <px>: Scroll page (e.g., "scroll 500")
- wait <ms>: Wait for page to settle
- extract <selector or "page">: Extract content
- done: Finished achieving the goal
- navigate <url>: Navigate to a new URL

Rules:
1. Start by exploring the page - snapshot shows interactive elements with refs
2. Click links/buttons to navigate deeper toward the goal
3. Use extract when you've reached content to collect
4. Use done when goal is achieved
5. Max ${maxSteps} steps total - be efficient
6. Extract structured data (tables, lists, article content)
7. Always explain your reasoning briefly

Output format (one line):
ACTION: <action_type> [target] [value] [reason]`;

    const snapshotText = this.snapshotToText(snapshot);
    const historyText = history.map(a => `${a.type}: ${a.target || ''} ${a.value || ''}`).join('\n');

    const messages: MiniMaxMessage[] = [
      { role: 'system', content: systemPrompt },
      {
        role: 'user',
        content: `Goal: ${goal}
Current URL: ${snapshot.url}

Page snapshot:
${snapshotText}

Action history (newest last):
${historyText}`,
      },
    ];

    const response = await this.callAPI(messages);
    return this.parseActionResponse(response);
  }

  private snapshotToText(snapshot: PageSnapshot): string {
    const lines: string[] = [`Title: ${snapshot.title}`, `URL: ${snapshot.url}`, ''];
    lines.push('Interactive elements:');
    for (const el of snapshot.elements) {
      const text = el.text?.trim() || '';
      const attrs = Object.entries(el.attrs)
        .filter(([k]) => ['href', 'src', 'placeholder', 'aria-label', 'title'].includes(k))
        .map(([k, v]) => `${k}=${v}`)
        .join(' ');
      lines.push(`  [${el.ref}] ${el.tag} ${text ? '"' + text.slice(0, 80) + '"' : ''} ${attrs}`);
    }
    return lines.join('\n');
  }

  private async callAPI(messages: MiniMaxMessage[]): Promise<string> {
    let lastError: Error | null = null;
    for (let i = 0; i < this.maxRetries; i++) {
      try {
        const res = await fetch(`${MINIMAX_API_BASE}/v1/chat/completions`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            model: MINIMAX_MODEL,
            messages,
            temperature: 0.3,
            max_tokens: 512,
          }),
        });
        if (!res.ok) {
          const text = await res.text();
          throw new Error(`MiniMax API ${res.status}: ${text}`);
        }
        const data = (await res.json()) as MiniMaxResponse;
        if (data.error) throw new Error(data.error.message);
        if (!data.choices?.[0]) throw new Error('No choices returned');
        return data.choices[0].message.content;
      } catch (e) {
        lastError = e as Error;
        await new Promise(r => setTimeout(r, 500 * (i + 1)));
      }
    }
    throw lastError || new Error('MiniMax API failed');
  }

  private parseActionResponse(response: string): AIAction {
    const trimmed = response.trim();
    const line = trimmed.split('\n')[0];
    const actionMatch = line.match(/ACTION:\s*(\w+)(?:\s+(@\S+|\S+))?(?:\s+(.*))?$/);
    if (!actionMatch) {
      const lower = trimmed.toLowerCase();
      if (lower.includes('done') || lower.includes('finished')) return { type: 'done' };
      if (lower.includes('extract')) return { type: 'extract', extract: 'page', reason: trimmed };
      return { type: 'wait', value: '2000', reason: trimmed };
    }
    const [, type, target, rest] = actionMatch;
    const reason = rest || '';
    if (type === 'fill') {
      const parts = (target || '').split(/\s+/);
      const ref = parts[0] || '';
      const value = rest || '';
      return { type: 'fill', target: ref, value, reason };
    }
    if (type === 'done') return { type: 'done', reason };
    const validTypes: AIActionType[] = ['click', 'scroll', 'wait', 'extract', 'navigate'];
    if (validTypes.includes(type as AIActionType)) {
      return { type: type as AIActionType, target: target || '', reason };
    }
    return { type: 'wait', value: '2000', reason: trimmed };
  }
}
