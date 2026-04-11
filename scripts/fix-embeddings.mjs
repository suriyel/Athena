import 'dotenv/config';
import pg from 'pg';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
});

const client = await pool.connect();
try {
  // Set all embeddings to NULL (will be regenerated on next pipeline run)
  const result = await client.query(`
    UPDATE contents SET embedding = NULL, embedding_status = 'pending'
    WHERE embedding IS NOT NULL
  `);
  console.log('Cleared embeddings for', result.rowCount, 'rows');
  
  // Also clear source run history to force re-run
  await client.query(`DELETE FROM source_run_history`);
  console.log('Cleared source_run_history');
  
} finally {
  client.release();
  await pool.end();
}
