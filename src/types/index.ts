/**
 * Central type exports for Athena
 *
 * This module re-exports commonly used types from their defining modules.
 * Types are defined in their respective modules and re-exported here for convenience.
 */

// Core adapter types
export type {
  SourceType,
  RawItem,
  SourceConfig,
  SourceAdapter,
  AdapterWithConfig,
} from '../adapters/types.js';
