import { drizzle, NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.js';

const { Pool } = pg;

export type DrizzleInstance = NodePgDatabase<typeof schema>;

let instance: DrizzleInstance | null = null;
let pool: pg.Pool | null = null;

export function getDb(connectionString?: string): DrizzleInstance {
  if (instance !== null) {
    return instance;
  }

  const connStr = connectionString ?? process.env.DATABASE_URL;
  if (!connStr) {
    throw new Error('DATABASE_URL is not configured');
  }

  pool = new Pool({ connectionString: connStr });
  instance = drizzle(pool, { schema });
  return instance;
}

export function getPool(): pg.Pool {
  if (pool === null) {
    // Ensure pool is initialized
    getDb();
  }
  return pool!;
}

export async function closeDb(): Promise<void> {
  if (pool !== null) {
    await pool.end();
    pool = null;
    instance = null;
  }
}

/**
 * Reset singleton state — for testing only.
 * Does NOT close the pool (use closeDb for that).
 */
export function resetDb(): void {
  pool = null;
  instance = null;
}
