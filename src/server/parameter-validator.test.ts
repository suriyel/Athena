import { describe, it, expect } from 'vitest';
import { ParameterValidator } from './parameter-validator.js';

// Security: N/A — internal validator, no user-facing input directly (MCP layer mediates)
// [no integration test] — pure function, no external I/O

describe('ParameterValidator', () => {
  describe('validatePagination', () => {
    // Happy path
    it('should accept valid limit and offset', () => {
      expect(() => ParameterValidator.validatePagination(10, 0)).not.toThrow();
    });

    it('should accept limit=1 and offset=0 (boundary minimum)', () => {
      expect(() => ParameterValidator.validatePagination(1, 0)).not.toThrow();
    });

    it('should accept large limit and offset', () => {
      expect(() => ParameterValidator.validatePagination(1000, 500)).not.toThrow();
    });

    // Boundary: limit exceeds MAX_LIMIT
    it('should throw for limit exceeding MAX_LIMIT', () => {
      expect(() => ParameterValidator.validatePagination(1001, 0))
        .toThrow('invalid parameter: limit must not exceed 1000');
    });

    it('should throw for extremely large limit', () => {
      expect(() => ParameterValidator.validatePagination(999999999, 0))
        .toThrow('invalid parameter: limit must not exceed 1000');
    });

    // VS-1: limit=-1 → throws
    // [real] feature #16 — pure function, no external deps
    it('should throw for negative limit', () => {
      expect(() => ParameterValidator.validatePagination(-1, 0))
        .toThrow('invalid parameter: limit must be a positive integer');
    });

    // Boundary: limit=0 → throws
    it('should throw for limit=0', () => {
      expect(() => ParameterValidator.validatePagination(0, 0))
        .toThrow('invalid parameter: limit must be a positive integer');
    });

    // Boundary: non-integer limit
    it('should throw for non-integer limit (1.5)', () => {
      expect(() => ParameterValidator.validatePagination(1.5, 0))
        .toThrow('invalid parameter: limit must be a positive integer');
    });

    // VS-2: offset=-5 → throws
    it('should throw for negative offset', () => {
      expect(() => ParameterValidator.validatePagination(10, -5))
        .toThrow('invalid parameter: offset must be a non-negative integer');
    });

    // Boundary: non-integer offset
    it('should throw for non-integer offset (2.5)', () => {
      expect(() => ParameterValidator.validatePagination(10, 2.5))
        .toThrow('invalid parameter: offset must be a non-negative integer');
    });

    // Priority: limit checked before offset
    it('should check limit before offset (both invalid)', () => {
      expect(() => ParameterValidator.validatePagination(-1, -5))
        .toThrow('invalid parameter: limit must be a positive integer');
    });
  });

  describe('validateQuery', () => {
    // Happy path
    it('should accept a non-empty query string', () => {
      expect(() => ParameterValidator.validateQuery('AI tools')).not.toThrow();
    });

    // Boundary: single character
    it('should accept a single character query', () => {
      expect(() => ParameterValidator.validateQuery('a')).not.toThrow();
    });

    // VS-3: empty string → throws
    it('should throw for empty string', () => {
      expect(() => ParameterValidator.validateQuery(''))
        .toThrow('invalid parameter: query must be a non-empty string');
    });

    // Boundary: whitespace-only
    it('should throw for whitespace-only string', () => {
      expect(() => ParameterValidator.validateQuery('   '))
        .toThrow('invalid parameter: query must be a non-empty string');
    });

    // Boundary: tabs and newlines only
    it('should throw for tabs and newlines only', () => {
      expect(() => ParameterValidator.validateQuery('\t\n'))
        .toThrow('invalid parameter: query must be a non-empty string');
    });
  });

  describe('validateSource', () => {
    const validSources = ['hackernews', 'openai', 'techcrunch'];

    // Happy path
    it('should accept a valid source', () => {
      expect(() => ParameterValidator.validateSource('hackernews', validSources)).not.toThrow();
    });

    it('should accept last item in valid sources', () => {
      expect(() => ParameterValidator.validateSource('techcrunch', validSources)).not.toThrow();
    });

    // VS-4: unknown source → throws with source name in message
    it('should throw for unknown source with source name in message', () => {
      expect(() => ParameterValidator.validateSource('nonexistent', validSources))
        .toThrow("invalid parameter: unknown source 'nonexistent'");
    });

    // Boundary: case-sensitive
    it('should throw for wrong case (HackerNews vs hackernews)', () => {
      expect(() => ParameterValidator.validateSource('HackerNews', validSources))
        .toThrow("invalid parameter: unknown source 'HackerNews'");
    });

    // Boundary: empty string source
    it('should throw for empty string source', () => {
      expect(() => ParameterValidator.validateSource('', validSources))
        .toThrow("invalid parameter: unknown source ''");
    });

    // Boundary: single-element valid sources
    it('should work with single-element validSources', () => {
      expect(() => ParameterValidator.validateSource('only', ['only'])).not.toThrow();
      expect(() => ParameterValidator.validateSource('other', ['only']))
        .toThrow("invalid parameter: unknown source 'other'");
    });
  });

  describe('validateType', () => {
    const validTypes = ['all', 'model_updates'];

    // Happy path
    it('should accept a valid type', () => {
      expect(() => ParameterValidator.validateType('all', validTypes)).not.toThrow();
    });

    it('should accept model_updates type', () => {
      expect(() => ParameterValidator.validateType('model_updates', validTypes)).not.toThrow();
    });

    // Error: unknown type
    it('should throw for unknown type with type name in message', () => {
      expect(() => ParameterValidator.validateType('invalid_type', validTypes))
        .toThrow("invalid parameter: unknown type 'invalid_type'");
    });

    // Boundary: empty string type
    it('should throw for empty string type', () => {
      expect(() => ParameterValidator.validateType('', validTypes))
        .toThrow("invalid parameter: unknown type ''");
    });

    // Boundary: case-sensitive
    it('should throw for wrong case (ALL vs all)', () => {
      expect(() => ParameterValidator.validateType('ALL', validTypes))
        .toThrow("invalid parameter: unknown type 'ALL'");
    });
  });
});
