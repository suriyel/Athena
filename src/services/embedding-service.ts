import type { Logger } from 'pino';
import { EmbeddingUnavailableError } from '../errors/index.js';

export const DEFAULT_API_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1/embeddings';
export const MODEL = 'text-embedding-v3';
export const MAX_RETRIES = 2;
export const BASE_DELAY_MS = 1000;
export const MAX_CHARS = 32768;
export const BATCH_SIZE = 25;
export const BATCH_DELAY_MS = 100;

export interface EmbeddingServiceOptions {
  apiKey: string;
  apiUrl?: string;
  logger: Logger;
}

export class EmbeddingService {
  private apiKey: string;
  private apiUrl: string;
  private logger: Logger;

  constructor(options: EmbeddingServiceOptions) {
    this.apiKey = options.apiKey;
    this.apiUrl = options.apiUrl ?? DEFAULT_API_URL;
    this.logger = options.logger;
  }

  async generateEmbedding(text: string): Promise<number[]> {
    if (!this.apiKey) {
      throw new EmbeddingUnavailableError('API key not configured');
    }

    const truncated = text.substring(0, MAX_CHARS);
    const vectors = await this.callApiWithRetry([truncated]);
    return vectors[0];
  }

  async generateBatchEmbeddings(texts: string[]): Promise<number[][]> {
    if (!this.apiKey) {
      throw new EmbeddingUnavailableError('API key not configured');
    }

    const truncated = texts.map((t) => t.substring(0, MAX_CHARS));
    const chunks = this.splitIntoChunks(truncated, BATCH_SIZE);
    const results: number[][] = [];

    for (let i = 0; i < chunks.length; i++) {
      if (i > 0) {
        await this.delay(BATCH_DELAY_MS);
      }
      const chunkVectors = await this.callApiWithRetry(chunks[i]);
      results.push(...chunkVectors);
    }

    return results;
  }

  async isAvailable(): Promise<boolean> {
    try {
      const result = await this.generateEmbedding('test');
      return result.length > 0;
    } catch {
      this.logger.warn('Embedding service unavailable');
      return false;
    }
  }

  private async callApiWithRetry(
    texts: string[],
    attempt: number = 0
  ): Promise<number[][]> {
    let response: Response;

    try {
      response = await fetch(this.apiUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: MODEL,
          input: texts,
        }),
      });
    } catch (error: any) {
      this.logger.error({ error: error.message }, 'DashScope request failed');
      throw new EmbeddingUnavailableError(
        `request failed: ${error.message}`
      );
    }

    if (response.status === 200) {
      const json: any = await response.json();
      if (!json.data || !Array.isArray(json.data)) {
        throw new EmbeddingUnavailableError(
          'malformed API response: missing data field'
        );
      }
      const sorted = json.data.sort(
        (a: any, b: any) => a.index - b.index
      );
      return sorted.map((item: any) => item.embedding);
    }

    if (response.status === 429) {
      if (attempt < MAX_RETRIES) {
        const delayMs = BASE_DELAY_MS * Math.pow(2, attempt);
        this.logger.warn(
          { attempt: attempt + 1, delayMs },
          'Rate limited, retrying'
        );
        await this.delay(delayMs);
        return this.callApiWithRetry(texts, attempt + 1);
      }
      this.logger.error('Rate limit retries exhausted');
      throw new EmbeddingUnavailableError(
        `rate limit exhausted after ${MAX_RETRIES} retries`
      );
    }

    if (response.status >= 500) {
      this.logger.error({ status: response.status }, 'DashScope server error');
      throw new EmbeddingUnavailableError(
        `service error: ${response.status}`
      );
    }

    // Other 4xx errors (401, 400, etc.)
    this.logger.error({ status: response.status }, 'DashScope client error');
    throw new EmbeddingUnavailableError(`API error: ${response.status}`);
  }

  private splitIntoChunks<T>(arr: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < arr.length; i += size) {
      chunks.push(arr.slice(i, i + size));
    }
    return chunks;
  }

  private delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
