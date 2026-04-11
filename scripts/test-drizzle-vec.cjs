require('dotenv').config();
const { drizzle } = require('drizzle-orm/node-postgres');
const { Pool } = require('pg');
const { contents } = require('./dist/db/schema.js');

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const db = drizzle(pool, { schema: { contents } });

// Test 1: pass array (what the pipeline does)
const testUrl1 = 'https://test-array-' + Date.now() + '.com';
const testArr = Array(1536).fill(0).map(() => 0.01);

db.insert(contents).values({
  title: 'Array Test',
  url: testUrl1,
  source: 'test',
  content: 'test',
  date: new Date().toISOString(),
  embedding: testArr,
  embeddingStatus: 'completed',
}).returning().then(r => {
  console.log('Array insert SUCCESS, id:', r[0]?.id);
  return db.delete(contents).where(require('drizzle-orm').eq(contents.url, testUrl1));
}).then(() => {
  pool.end();
}).catch(e => {
  console.log('Array insert FAILED:', e.message.slice(0, 200));
  console.log('Code:', e.code);
  pool.end();
});
