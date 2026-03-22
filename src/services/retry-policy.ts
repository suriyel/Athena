import type pino from 'pino';

export class RetryPolicy {
  private maxRetries: number;
  private baseDelay: number;
  private logger: pino.Logger;

  constructor(maxRetries: number, baseDelay: number, logger: pino.Logger) {
    this.maxRetries = maxRetries;
    this.baseDelay = baseDelay;
    this.logger = logger;
  }

  async execute<T>(fn: () => Promise<T>): Promise<T> {
    let lastError: Error | undefined;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error as Error;
        if (attempt < this.maxRetries) {
          const delay = this.baseDelay * Math.pow(4, attempt);
          this.logger.warn(
            { attempt: attempt + 1, maxRetries: this.maxRetries, delayMs: delay },
            `Retry attempt ${attempt + 1}/${this.maxRetries}, delay ${delay}ms`
          );
          await this.sleep(delay);
        }
      }
    }

    throw lastError!;
  }

  protected async sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
