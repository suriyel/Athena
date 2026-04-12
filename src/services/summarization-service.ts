import pino from 'pino';

const logger = pino({ name: 'summarization-service' });

const MINIMAX_API_URL = 'https://api.minimax.chat/v1/chat/completions';
const MINIMAX_MODEL = 'MiniMax-M2.7';
const MAX_RETRIES = 3;
const TIMEOUT_MS = 10000;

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

export class SummarizationService {
  private apiKey: string;
  private apiUrl: string;

  constructor(apiKey: string, apiUrl = MINIMAX_API_URL) {
    this.apiKey = apiKey;
    this.apiUrl = apiUrl;
  }

  estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  async isAvailable(): Promise<boolean> {
    return typeof this.apiKey === 'string' && this.apiKey.length > 0;
  }

  async summarize(jsonContent: string, targetTokens: number): Promise<string> {
    if (!(await this.isAvailable())) {
      throw new Error('MiniMax API key not configured');
    }

    const systemPrompt = `You are a JSON response compressor. Condense the JSON response to fit within ${targetTokens} estimated tokens (chars/4). Preserve the JSON structure and array format. Reduce verbose fields (summary, description). Remove items from the end if necessary. Return ONLY valid JSON.`;

    const messages: MiniMaxMessage[] = [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: jsonContent },
    ];

    return this.callMiniMaxAPI(messages);
  }

  private async callMiniMaxAPI(messages: MiniMaxMessage[]): Promise<string> {
    let lastError: Error | null = null;

    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

        const response = await fetch(this.apiUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            model: MINIMAX_MODEL,
            messages,
            temperature: 0.3,
            max_tokens: 4096,
          }),
          signal: controller.signal,
        });

        clearTimeout(timeoutId);

        if (!response.ok) {
          const text = await response.text();
          throw new Error(`MiniMax API ${response.status}: ${text}`);
        }

        const data = (await response.json()) as MiniMaxResponse;
        if (data.error) throw new Error(data.error.message);
        if (!data.choices?.[0]) throw new Error('No choices returned');

        return data.choices[0].message.content;
      } catch (error) {
        lastError = error as Error;
        // Don't retry on abort (timeout)
        if ((error as Error).name === 'AbortError') {
          throw new Error('MiniMax API timeout');
        }
        if (attempt < MAX_RETRIES - 1) {
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        }
      }
    }

    throw lastError || new Error('MiniMax API failed');
  }
}
