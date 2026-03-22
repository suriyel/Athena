/**
 * Example: Data Normalization (Feature #9)
 *
 * Demonstrates normalizing RawItems from different source types
 * into the unified NormalizedItem schema.
 * Run: npx tsx examples/09-data-normalization.ts
 */
import { normalizeItem } from '../src/services/normalizer.js';
import type { RawItem } from '../src/adapters/types.js';

function main() {
  console.log('=== Data Normalization Demo ===\n');

  // 1. GitHub source
  console.log('1. GitHub RawItem:');
  const githubRaw: RawItem = {
    title: 'langchain-ai/langchain',
    url: 'https://github.com/langchain-ai/langchain',
    content: 'Building applications with LLMs through composability',
    metadata: {
      stars: 95000,
      forks: 15000,
      open_issues: 1200,
      topics: ['llm', 'ai', 'python'],
      category: 'oss',
      tags: ['ai', 'framework'],
      author: 'langchain-ai',
      language: 'en',
      summary: 'LLM application framework',
      date: '2026-03-20',
    },
  };
  const githubNormalized = normalizeItem(githubRaw, 'github');
  console.log(`   source: ${githubNormalized.source}`);
  console.log(`   title: ${githubNormalized.title}`);
  console.log(`   sourceSpecific:`, githubNormalized.sourceSpecific);
  console.log();

  // 2. News source
  console.log('2. News RawItem:');
  const newsRaw: RawItem = {
    title: 'AI Revolution in Healthcare',
    url: 'https://techcrunch.com/ai-healthcare',
    content: 'Artificial intelligence is transforming healthcare...',
    metadata: {
      publisher: 'TechCrunch',
      section: 'AI',
      category: 'news',
      tags: ['ai', 'healthcare'],
      author: 'Sarah Chen',
      language: 'en',
      summary: 'AI transforms healthcare diagnostics',
      date: '2026-03-21',
    },
  };
  const newsNormalized = normalizeItem(newsRaw, 'news');
  console.log(`   source: ${newsNormalized.source}`);
  console.log(`   author: ${newsNormalized.author}`);
  console.log(`   sourceSpecific:`, newsNormalized.sourceSpecific);
  console.log();

  // 3. Model vendor source
  console.log('3. Model Vendor RawItem:');
  const modelRaw: RawItem = {
    title: 'Introducing Claude 5',
    url: 'https://anthropic.com/blog/claude-5',
    content: 'We are excited to announce Claude 5...',
    metadata: {
      model_name: 'Claude 5',
      release_type: 'major',
      category: 'model',
      tags: ['llm', 'anthropic'],
      author: 'Anthropic',
      language: 'en',
      summary: 'Claude 5 release announcement',
      date: '2026-03-22',
    },
  };
  const modelNormalized = normalizeItem(modelRaw, 'model_vendor');
  console.log(`   source: ${modelNormalized.source}`);
  console.log(`   sourceSpecific:`, modelNormalized.sourceSpecific);
  console.log();

  // 4. Missing fields demo (warnings logged)
  console.log('4. RawItem with missing fields (warnings logged to stderr):');
  const incompleteRaw: RawItem = {
    title: 'Incomplete Item',
    url: 'https://example.com/incomplete',
    content: 'Some content',
    metadata: {},
  };
  const incompleteNormalized = normalizeItem(incompleteRaw, 'github');
  console.log(`   author: ${incompleteNormalized.author} (defaulted to null)`);
  console.log(`   tags: [${incompleteNormalized.tags}] (defaulted to [])`);
  console.log(`   category: '${incompleteNormalized.category}' (defaulted to '')`);
  console.log();

  console.log('=== Demo Complete ===');
}

main();
