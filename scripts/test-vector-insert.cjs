require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// Test 1: space-separated with brackets (my toDriver output)
const testUrl1 = 'https://test-space-' + Date.now() + '.com/';
const embedding1 = '[' + Array(1536).fill(0).map(() => 0.1).join(' ') + ']';

pool.query(`INSERT INTO contents (title, url, source, content, date, embedding, embedding_status) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
  'Test Space', testUrl1, 'test', '', new Date().toISOString(), embedding1, 'completed'
]).then(r => {
  console.log('Test1 (space bracket) SUCCESS');
  return pool.query(`DELETE FROM contents WHERE url = $1`, [testUrl1]);
}).then(() => {
  // Test 2: comma-separated with brackets
  const testUrl2 = 'https://test-comma-' + Date.now() + '.com/';
  const embedding2 = '[' + Array(1536).fill(0).map(() => 0.1).join(',') + ']';
  return pool.query(`INSERT INTO contents (title, url, source, content, date, embedding, embedding_status) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
    'Test Comma', testUrl2, 'test', '', new Date().toISOString(), embedding2, 'completed'
  ]).then(r => {
    console.log('Test2 (comma bracket) SUCCESS');
    return pool.query(`DELETE FROM contents WHERE url = $1`, [testUrl2]);
  });
}).then(() => {
  pool.end();
}).catch(e => {
  console.log('FAILED:', e.message.slice(0, 200));
  console.log('code:', e.code);
  pool.end();
});
