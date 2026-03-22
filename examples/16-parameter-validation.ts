/**
 * Example 16: Parameter validation
 *
 * Demonstrates ParameterValidator usage for MCP tool parameter validation.
 *
 * Usage: npx tsx examples/16-parameter-validation.ts
 */

import { ParameterValidator } from '../src/server/parameter-validator.js';

function tryValidate(label: string, fn: () => void): void {
  try {
    fn();
    console.log(`  ${label}: PASS (no error)`);
  } catch (err) {
    console.log(`  ${label}: ERROR — ${(err as Error).message}`);
  }
}

console.log('=== ParameterValidator Examples ===\n');

console.log('validatePagination:');
tryValidate('limit=10, offset=0', () => ParameterValidator.validatePagination(10, 0));
tryValidate('limit=-1, offset=0', () => ParameterValidator.validatePagination(-1, 0));
tryValidate('limit=5, offset=-5', () => ParameterValidator.validatePagination(5, -5));
tryValidate('limit=0, offset=0', () => ParameterValidator.validatePagination(0, 0));

console.log('\nvalidateQuery:');
tryValidate("query='AI tools'", () => ParameterValidator.validateQuery('AI tools'));
tryValidate("query=''", () => ParameterValidator.validateQuery(''));
tryValidate("query='   '", () => ParameterValidator.validateQuery('   '));

console.log('\nvalidateSource:');
const validSources = ['hackernews', 'openai', 'techcrunch'];
tryValidate("source='hackernews'", () => ParameterValidator.validateSource('hackernews', validSources));
tryValidate("source='nonexistent'", () => ParameterValidator.validateSource('nonexistent', validSources));

console.log('\nvalidateType:');
const validTypes = ['all', 'model_updates'];
tryValidate("type='all'", () => ParameterValidator.validateType('all', validTypes));
tryValidate("type='invalid'", () => ParameterValidator.validateType('invalid', validTypes));
