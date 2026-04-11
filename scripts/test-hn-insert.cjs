require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const testUrl = 'https://sam-burns.com/posts/concrete-laptop-stand/' + Date.now();
const embedding = Array(1536).fill(0).map(() => Math.random()).join(' ');

pool.query(`
  INSERT INTO contents (title, url, source, content, date, category, tags, author, language, summary, source_specific, embedding, embedding_status)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, ($12)::vector, $13)
`, [
  'Test HN Article',
  testUrl,
  'news',
  '',
  new Date().toISOString(),
  null,
  '{}',
  null,
  null,
  null,
  '{"publisher":null}',
  embedding,
  'completed'
]).then(r => {
  console.log('SUCCESS, rows:', r.rowCount);
  pool.end();
}).catch(e => {
  console.log('FAILED:', e.message.slice(0, 300));
  console.log('code:', e.code);
  pool.end();
});
