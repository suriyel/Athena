export {
  contents,
  starHistory,
  sourceConfigs,
  pipelineRuns,
  EMBEDDING_DIMENSION,
} from './schema.js';

export { getDb, closeDb, resetDb } from './connection.js';
export type { DrizzleInstance } from './connection.js';
