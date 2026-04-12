/**
 * Example 40: Response Size Limiting with AI Summarization (Feature #40)
 *
 * Demonstrates the ResponseSizeLimiter which transparently wraps MCP tool
 * responses. When a response exceeds MAX_RESPONSE_TOKENS (default 4000),
 * the limiter attempts AI summarization via MiniMax; on failure it falls
 * back to field truncation + item removal. Metadata fields are attached
 * so callers can detect and adapt to size reduction.
 *
 * Key concepts:
 * - MAX_RESPONSE_TOKENS env var controls the threshold (0 = unlimited)
 * - AI summarization preserves JSON structure, reduces verbose fields
 * - Truncation fallback shortens summary/description fields, removes trailing items
 * - Metadata: _summarized, _truncated, _fallback, originalTokenEstimate,
 *   summarizedTokenEstimate, itemsRemoved
 *
 * Run: npx tsx examples/40-response-size-limiting.ts
 */

import { ResponseSizeLimiter } from '../src/services/response-size-limiter.js';
import { SummarizationService } from '../src/services/summarization-service.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';

// --- Simulated dependencies ---

// A fake SummarizationService that compresses by dropping items from the end.
// In production, this calls the MiniMax AI API with the real summarize() method.
const fakeSummarizationService = {
  summarize: async (jsonContent: string, targetTokens: number): Promise<string> => {
    const payload = JSON.parse(jsonContent);
    const arrayKey = ['results', 'items', 'runs'].find(k => Array.isArray(payload[k]));
    if (arrayKey) {
      // Simulate AI compression: keep fewer items and shorten text fields
      const maxItems = Math.max(1, Math.floor(targetTokens / 400));
      payload[arrayKey] = payload[arrayKey].slice(0, maxItems);
      for (const item of payload[arrayKey]) {
        if (item.summary && typeof item.summary === 'string') {
          item.summary = item.summary.substring(0, 80) + '...';
        }
      }
    }
    return JSON.stringify(payload);
  },
} as unknown as SummarizationService;

// Helper: build a large MCP CallToolResult with N news items
function buildLargeNewsResponse(itemCount: number): CallToolResult {
  const items = [];
  for (let i = 0; i < itemCount; i++) {
    items.push({
      title: `Article ${i + 1}: Deep dive into transformer architectures and attention mechanisms`,
      url: `https://example.com/article-${i + 1}`,
      source: 'techcrunch',
      date: '2026-04-12',
      summary: `This is a detailed summary of article ${i + 1}. It covers the latest developments in transformer-based neural network architectures, including multi-head attention, sparse attention patterns, and efficient inference techniques. The article discusses implications for both research and production deployments at scale.`,
      tags: ['ai', 'transformers', 'research'],
    });
  }
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({ items, total: itemCount }),
      },
    ],
  };
}

// --- Main ---

async function main() {
  console.log('=== Response Size Limiting Demo ===\n');

  // Example 1: Response within limit passes through unchanged
  console.log('--- Example 1: Small response (passes through) ---');
  const limiter10k = new ResponseSizeLimiter(10000, fakeSummarizationService);
  const smallResponse: CallToolResult = {
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          items: [
            { title: 'GPT-6 Announced', source: 'openai', date: '2026-04-10', summary: 'OpenAI announces next-gen model.' },
          ],
          total: 1,
        }),
      },
    ],
  };

  const passedThrough = await limiter10k.processResponse('get_news', smallResponse);
  const passedData = JSON.parse(passedThrough.content[0].text);
  console.log(`  Items: ${passedData.items.length}`);
  console.log(`  Summarized: ${passedData._summarized ?? false}`);
  console.log(`  Truncated: ${passedData._truncated ?? false}`);
  // Expected: no metadata fields — response was within limit

  // Example 2: Large response triggers AI summarization
  console.log('\n--- Example 2: Large response (AI summarization) ---');
  // Use a low token limit to force summarization on a 50-item response
  const limiter1k = new ResponseSizeLimiter(1000, fakeSummarizationService);
  const largeResponse = buildLargeNewsResponse(50);

  // First, check detection
  console.log(`  Needs summarization: ${limiter1k.needsSummarization(largeResponse)}`);
  const originalTokens = limiter1k.estimateTokens(largeResponse.content[0].text);
  console.log(`  Original token estimate: ${originalTokens}`);

  const summarizedResult = await limiter1k.processResponse('get_news', largeResponse);
  const summarizedData = JSON.parse(summarizedResult.content[0].text);
  console.log(`  Items after: ${summarizedData.items.length}`);
  console.log(`  _summarized: ${summarizedData._summarized}`);
  console.log(`  originalTokenEstimate: ${summarizedData.originalTokenEstimate}`);
  console.log(`  summarizedTokenEstimate: ${summarizedData.summarizedTokenEstimate}`);
  console.log(`  itemsRemoved: ${summarizedData.itemsRemoved}`);

  // Example 3: Fallback to truncation when summarization fails
  console.log('\n--- Example 3: Fallback to truncation ---');
  // Create a summarization service that always fails
  const failingService = {
    summarize: async () => { throw new Error('MiniMax API unavailable'); },
  } as unknown as SummarizationService;

  const limiterFallback = new ResponseSizeLimiter(1000, failingService);
  const mediumResponse = buildLargeNewsResponse(30);

  const fallbackResult = await limiterFallback.processResponse('get_news', mediumResponse);
  const fallbackData = JSON.parse(fallbackResult.content[0].text);
  console.log(`  Items after: ${fallbackData.items.length}`);
  console.log(`  _truncated: ${fallbackData._truncated}`);
  console.log(`  _fallback: ${fallbackData._fallback}`);
  // Note: truncated responses have _truncated=true and _fallback='truncation'
  // Summary fields are capped at 100 chars, description fields at 50 chars

  // Example 4: MAX_RESPONSE_TOKENS=0 disables limiting entirely
  console.log('\n--- Example 4: Unlimited mode (MAX_RESPONSE_TOKENS=0) ---');
  const limiterUnlimited = new ResponseSizeLimiter(0, fakeSummarizationService);
  const hugeResponse = buildLargeNewsResponse(200);
  console.log(`  Needs summarization: ${limiterUnlimited.needsSummarization(hugeResponse)}`);

  const unlimitedResult = await limiterUnlimited.processResponse('get_news', hugeResponse);
  const unlimitedData = JSON.parse(unlimitedResult.content[0].text);
  console.log(`  Items: ${unlimitedData.items.length}`);
  console.log(`  Summarized: ${unlimitedData._summarized ?? false}`);
  // Expected: all 200 items returned unchanged

  // Example 5: Token estimation
  console.log('\n--- Example 5: Token estimation ---');
  const sampleText = 'The quick brown fox jumps over the lazy dog. This is a sample text for token estimation.';
  const tokens = limiter10k.estimateTokens(sampleText);
  console.log(`  Text length: ${sampleText.length} chars`);
  console.log(`  Estimated tokens (chars/4): ${tokens}`);

  // Example 6: fromEnv() factory method
  console.log('\n--- Example 6: Factory method fromEnv() ---');
  // Save and override env var for demonstration
  const prevEnv = process.env.MAX_RESPONSE_TOKENS;
  process.env.MAX_RESPONSE_TOKENS = '2000';
  const envLimiter = ResponseSizeLimiter.fromEnv(fakeSummarizationService);
  console.log(`  MAX_RESPONSE_TOKENS=2000 -> limiter created`);
  const testResp = buildLargeNewsResponse(20);
  console.log(`  20-item response needs limiting: ${envLimiter.needsSummarization(testResp)}`);
  // Restore env
  if (prevEnv !== undefined) {
    process.env.MAX_RESPONSE_TOKENS = prevEnv;
  } else {
    delete process.env.MAX_RESPONSE_TOKENS;
  }

  console.log('\nDone.');
}

main().catch(console.error);
