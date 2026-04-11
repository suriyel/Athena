require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function migrate() {
  // Test: use ::vector cast directly in the query
  const testEmbedding = Array(1536).fill(0).map(() => (Math.random() - 0.5)).join(' ');
  const testUrl = 'https://test-cast-' + Date.now() + '.com/';
  
  try {
    // Use ::vector cast explicitly
    const result = await pool.query(`
      INSERT INTO contents (title, url, source, content, date, embedding, embedding_status)
      VALUES ($1, $2, $3, $4, $5, ($6)::vector, $7)
    `, [
      'Vector Cast Test',
      testUrl,
      'test',
      'test content',
      new Date().toISOString(),
      testEmbedding,
      'completed'
    ]);
    console.log('Vector cast test SUCCESS, rowcount:', result.rowCount);
    
    // Cleanup
    await pool.query(`DELETE FROM contents WHERE url = $1`, [testUrl]);
    console.log('Cleanup done');
  } catch (e) {
    console.log('Vector cast FAILED:', e.message.slice(0, 300));
  }
  
  await pool.end();
}

migrate();
