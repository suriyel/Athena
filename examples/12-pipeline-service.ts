/**
 * Example: PipelineService (Feature #12)
 *
 * Demonstrates the daily data collection pipeline orchestration:
 * - RetryPolicy with exponential backoff (factor 4)
 * - CronScheduler for daily scheduling
 * - PipelineService coordinating adapters → normalize → dedup → embed → store
 *
 * Run: npx tsx examples/12-pipeline-service.ts
 */
import { RetryPolicy } from '../src/services/retry-policy.js';
import { CronScheduler } from '../src/services/cron-scheduler.js';
import pino from 'pino';

const logger = pino({ level: 'info' });

// --- RetryPolicy Demo ---
console.log('=== RetryPolicy Demo ===\n');

const retryPolicy = new RetryPolicy(3, 100, logger); // 3 retries, 100ms base delay

// Simulate a function that fails twice then succeeds
let attempts = 0;
const flakyFn = async (): Promise<string> => {
  attempts++;
  if (attempts <= 2) {
    throw new Error(`Attempt ${attempts} failed`);
  }
  return `Success on attempt ${attempts}`;
};

try {
  const result = await retryPolicy.execute(flakyFn);
  console.log(`Result: ${result}`);
  console.log(`Total attempts: ${attempts}`);
  console.log('Delays used: 100ms (100*4^0), 400ms (100*4^1)\n');
} catch (error) {
  console.error('Should not reach here');
}

// Demonstrate exhausted retries
console.log('--- Exhausted retries ---');
const alwaysFails = async (): Promise<string> => {
  throw new Error('Network timeout');
};

const smallRetry = new RetryPolicy(2, 50, logger);
try {
  await smallRetry.execute(alwaysFails);
} catch (error) {
  console.log(`Caught after exhausting retries: ${(error as Error).message}`);
  console.log('Delays used: 50ms (50*4^0), 200ms (50*4^1)\n');
}

// --- CronScheduler Demo ---
console.log('=== CronScheduler Demo ===\n');

let triggerCount = 0;
const scheduler = new CronScheduler('0 2 * * *', async () => {
  triggerCount++;
  console.log(`Pipeline triggered! (count: ${triggerCount})`);
}, logger);

// Validate the schedule without starting
console.log('Cron expression "0 2 * * *" = every day at 02:00 UTC');
console.log('(Not starting the scheduler in this demo — it would wait until 02:00)\n');

// --- PipelineService Summary Shape ---
console.log('=== PipelineRunSummary Shape ===\n');

interface PipelineRunSummary {
  sourcesSuccess: number;
  sourcesFailed: number;
  itemsAdded: number;
  itemsSkipped: number;
}

const exampleSummary: PipelineRunSummary = {
  sourcesSuccess: 3,
  sourcesFailed: 1,
  itemsAdded: 42,
  itemsSkipped: 7,
};

console.log('Example pipeline run summary:');
console.log(JSON.stringify(exampleSummary, null, 2));
console.log('\nFields:');
console.log('  sourcesSuccess — adapters that fetched data successfully');
console.log('  sourcesFailed  — adapters that failed after all retries');
console.log('  itemsAdded     — items stored (with or without embedding)');
console.log('  itemsSkipped   — items skipped (URL dup or semantic dup)');
console.log('\nPipeline order per item: normalize → URL dedup → embed → semantic dedup → store');
