import pino from 'pino';
import type { DestinationStream } from 'pino';

export interface LoggerOptions {
  level?: string;
  destination?: DestinationStream;
}

export function createLogger(options?: LoggerOptions): pino.Logger {
  const level = options?.level ?? 'info';
  const args: [pino.LoggerOptions, DestinationStream] | [pino.LoggerOptions] =
    options?.destination ? [{ level }, options.destination] : [{ level }];
  return pino(...args);
}

/**
 * Resolve the log level from environment.
 * Exported for testability — kills module-level string mutations.
 */
export function resolveLogLevel(): string {
  return process.env.LOG_LEVEL ?? 'info';
}

// Default singleton logger — uses LOG_LEVEL from process.env
export const logger = createLogger({ level: resolveLogLevel() });
