export interface Config {
  databaseUrl: string;
  dashscopeApiKey: string;
  githubToken: string;
  cronSchedule: string;
  port: number;
  logLevel: string;
  dedupThreshold: number;
}

let cachedConfig: Config | null = null;

export function loadConfig(
  env?: Record<string, string | undefined>
): Config {
  const source = env ?? process.env;

  const databaseUrl = source.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  const parsedPort = parseInt(source.PORT ?? '3000', 10);
  const parsedThreshold = parseFloat(source.DEDUP_THRESHOLD ?? '0.85');

  cachedConfig = {
    databaseUrl,
    dashscopeApiKey: source.DASHSCOPE_API_KEY ?? '',
    githubToken: source.GITHUB_TOKEN ?? '',
    cronSchedule: source.CRON_SCHEDULE ?? '0 2 * * *',
    port: isNaN(parsedPort) ? 3000 : parsedPort,
    logLevel: source.LOG_LEVEL ?? 'info',
    dedupThreshold: isNaN(parsedThreshold) ? 0.85 : parsedThreshold,
  };

  return cachedConfig;
}

export function getConfig(): Config {
  if (!cachedConfig) {
    throw new Error('Config not loaded');
  }
  return cachedConfig;
}

export function resetConfig(): void {
  cachedConfig = null;
}
