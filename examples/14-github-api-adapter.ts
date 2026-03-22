/**
 * Example: GitHubApiAdapter (Feature #14)
 *
 * Demonstrates fetching detailed repository metadata from GitHub REST API v3.
 * Uses the public octocat/Hello-World repo (no token needed for this demo).
 *
 * Run: npx tsx examples/14-github-api-adapter.ts
 */
import { GitHubApiAdapter } from '../src/adapters/github-api-adapter.js';
import type { SourceConfig } from '../src/adapters/types.js';
import pino from 'pino';

const logger = pino({ level: 'info' });

const adapter = new GitHubApiAdapter(undefined, logger);

const config: SourceConfig = {
  id: 1,
  name: 'github-api',
  type: 'github',
  enabled: true,
  config: { repos: ['octocat/Hello-World'] },
  createdAt: new Date(),
};

console.log('=== GitHubApiAdapter Demo ===\n');
console.log('Fetching details for octocat/Hello-World...\n');

try {
  const items = await adapter.fetch(config);

  for (const item of items) {
    console.log(`Title: ${item.title}`);
    console.log(`URL:   ${item.url}`);
    console.log(`Description: ${item.content}`);
    console.log(`Stars: ${item.metadata.stars}`);
    console.log(`Forks: ${item.metadata.forks}`);
    console.log(`Open Issues: ${item.metadata.open_issues}`);
    console.log(`Topics: ${JSON.stringify(item.metadata.topics)}`);
    console.log(`Language: ${item.metadata.language}`);
  }
} catch (error) {
  console.error(`Error: ${(error as Error).message}`);
}
