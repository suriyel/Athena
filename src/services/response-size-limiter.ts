import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { SummarizationService } from './summarization-service.js';
import pino from 'pino';

const logger = pino({ name: 'response-size-limiter' });

const DEFAULT_MAX_TOKENS = 4000;

export class ResponseSizeLimiter {
  private maxTokens: number;
  private summarizationService: SummarizationService;

  constructor(maxTokens: number, summarizationService: SummarizationService) {
    this.maxTokens = maxTokens;
    this.summarizationService = summarizationService;
  }

  static fromEnv(summarizationService: SummarizationService): ResponseSizeLimiter {
    const envVal = process.env.MAX_RESPONSE_TOKENS;
    const maxTokens = envVal ? parseInt(envVal, 10) : DEFAULT_MAX_TOKENS;
    return new ResponseSizeLimiter(maxTokens, summarizationService);
  }

  estimateTokens(text: string): number {
    return Math.ceil(text.length / 4);
  }

  needsSummarization(response: CallToolResult): boolean {
    if (this.maxTokens === 0) return false;
    const textContent = this.extractText(response);
    return this.estimateTokens(textContent) > this.maxTokens;
  }

  private extractText(response: CallToolResult): string {
    const textContent = response.content[0];
    if (textContent && 'text' in textContent) {
      return textContent.text;
    }
    return '';
  }

  async processResponse(
    toolName: string,
    response: CallToolResult
  ): Promise<CallToolResult> {
    // Step 1: If maxTokens is 0 (unlimited mode), pass through
    if (this.maxTokens === 0) {
      return response;
    }

    // Step 2: Estimate tokens from the serialized text content
    const textContent = this.extractText(response);
    if (!textContent) {
      return response;
    }

    const tokenEstimate = this.estimateTokens(textContent);

    // Step 3: If within limit, pass through
    if (tokenEstimate <= this.maxTokens) {
      return response;
    }

    // Step 4: Attempt AI summarization
    try {
      const summarizedJson = await this.summarizationService.summarize(
        textContent,
        this.maxTokens
      );

      const summarizedPayload = JSON.parse(summarizedJson);
      const originalPayload = JSON.parse(textContent);

      // Count original and summarized items
      const originalItems =
        originalPayload.results?.length ??
        originalPayload.items?.length ??
        originalPayload.runs?.length ??
        0;
      const summarizedItems =
        summarizedPayload.results?.length ??
        summarizedPayload.items?.length ??
        summarizedPayload.runs?.length ??
        0;
      const summarizedTokenEstimate = this.estimateTokens(summarizedJson);

      // Attach metadata
      summarizedPayload._summarized = true;
      summarizedPayload.originalTokenEstimate = tokenEstimate;
      summarizedPayload.summarizedTokenEstimate = summarizedTokenEstimate;
      summarizedPayload.itemsRemoved = originalItems - summarizedItems;

      return {
        content: [{ type: 'text', text: JSON.stringify(summarizedPayload) }],
      };
    } catch (error) {
      // Step 6: Fallback to truncation
      logger.warn(
        { err: error, toolName },
        'AI summarization failed, falling back to truncation'
      );
      return this.truncateFields(response, this.maxTokens);
    }
  }

  truncateFields(
    response: CallToolResult,
    targetTokens: number
  ): CallToolResult {
    try {
      const textContent = this.extractText(response);
      if (!textContent) return response;

      const payload = JSON.parse(textContent);

      // Identify result array
      let resultArray: unknown[] | undefined;
      let arrayKey: string | undefined;
      if (Array.isArray(payload.results)) {
        resultArray = payload.results;
        arrayKey = 'results';
      } else if (Array.isArray(payload.items)) {
        resultArray = payload.items;
        arrayKey = 'items';
      } else if (Array.isArray(payload.runs)) {
        resultArray = payload.runs;
        arrayKey = 'runs';
      }

      // Truncate long text fields in each array item
      if (resultArray) {
        for (const item of resultArray as Record<string, unknown>[]) {
          this.truncateItemFields(item);
        }
      }

      // Also truncate top-level fields
      this.truncateItemFields(payload);

      // Remove items from end until within budget
      if (resultArray && arrayKey) {
        while (
          resultArray.length > 0 &&
          this.estimateTokens(JSON.stringify(payload)) > targetTokens
        ) {
          resultArray.pop();
        }
      }

      // Attach truncation metadata
      payload._truncated = true;
      payload._fallback = 'truncation';

      return {
        content: [{ type: 'text', text: JSON.stringify(payload) }],
      };
    } catch {
      // Best-effort: return original if parse fails
      return response;
    }
  }

  private truncateItemFields(item: Record<string, unknown>): void {
    if (item.summary && typeof item.summary === 'string' && item.summary.length > 100) {
      item.summary = item.summary.substring(0, 100) + '...';
    }
    if (item.description && typeof item.description === 'string' && item.description.length > 50) {
      item.description = item.description.substring(0, 50) + '...';
    }
  }
}
