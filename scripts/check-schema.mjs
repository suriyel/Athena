import 'dotenv/config';
import pg from 'pg';

const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL,
});

const client = await pool.connect();
try {
  // Check pgvector extension
  const extResult = await client.query("SELECT extname FROM pg_extension WHERE extname = 'vector'");
  console.log('pgvector extension:', extResult.rows.length > 0 ? 'INSTALLED' : 'NOT INSTALLED');
  
  // Check contents table structure
  const tableResult = await client.query(`
    SELECT column_name, data_type, udt_name 
    FROM information_schema.columns 
    WHERE table_name = 'contents' AND column_name = 'embedding'
  `);
  console.log('embedding column:', JSON.stringify(tableResult.rows));
  
  // Try the failing query directly
  const testEmbedding = Array(1536).fill(0).map(() => Math.random());
  const query = `SELECT id FROM contents WHERE embedding IS NOT NULL ORDER BY embedding <=> ($1)::vector LIMIT 1`;
  try {
    await client.query(query, [testEmbedding]);
    console.log('Vector query: WORKS');
  } catch (e) {
    console.log('Vector query FAILED:', e.message);
  }
} finally {
  client.release();
  await pool.end();
}
