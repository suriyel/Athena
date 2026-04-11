require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// Simulate what Drizzle does with a vector custom type
// Drizzle calls toDriver(array) = '[val1,val2,...]' and sends as parameter
// But the postgres driver might serialize arrays as JSON {'val1','val2',...}

// Test: pass string in the format that toDriver produces
const spaceSepEmbed = '[' + Array(1536).fill(0).map((_,i) => (Math.random()-0.5)).join(' ') + ']';
const commaSepEmbed = '[' + Array(1536).fill(0).map((_,i) => (Math.random()-0.5)).join(',') + ']';

// The Drizzle postgres driver calls bindParameters which serializes arrays as JSON
// Let's see what actually happens with the raw string
const testUrl = 'https://test-drizzle-' + Date.now() + '.com/';

async function run() {
  // Test 1: space-separated string (what toDriver currently produces)
  try {
    await pool.query(
      `INSERT INTO contents (title, url, source, content, date, embedding, embedding_status) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      ['SpaceSep', testUrl, 'test', 'test', new Date().toISOString(), spaceSepEmbed, 'completed']
    );
    console.log('Test1 (space sep string): SUCCESS');
    // Check what got stored
    const r = await pool.query(`SELECT embedding::text as e FROM contents WHERE url=$1`, [testUrl]);
    console.log('  Stored:', r.rows[0]?.e?.slice(0,50));
    await pool.query(`DELETE FROM contents WHERE url=$1`, [testUrl]);
  } catch(e) {
    console.log('Test1 FAILED:', e.message.slice(0,150));
  }

  // Test 2: comma-separated string (what original toDriver produced)
  const testUrl2 = 'https://test-drizzle2-' + Date.now() + '.com/';
  try {
    await pool.query(
      `INSERT INTO contents (title, url, source, content, date, embedding, embedding_status) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      ['CommaSep', testUrl2, 'test', 'test', new Date().toISOString(), commaSepEmbed, 'completed']
    );
    console.log('Test2 (comma sep string): SUCCESS');
    await pool.query(`DELETE FROM contents WHERE url=$1`, [testUrl2]);
  } catch(e) {
    console.log('Test2 FAILED:', e.message.slice(0,150));
  }

  // Test 3: raw JavaScript array (how Drizzle sends array params)
  const testUrl3 = 'https://test-drizzle3-' + Date.now() + '.com/';
  const arrEmbed = Array(1536).fill(0).map((_,i) => (Math.random()-0.5));
  try {
    await pool.query(
      `INSERT INTO contents (title, url, source, content, date, embedding, embedding_status) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      ['ArrayParam', testUrl3, 'test', 'test', new Date().toISOString(), arrEmbed, 'completed']
    );
    console.log('Test3 (JS array): SUCCESS');
    await pool.query(`DELETE FROM contents WHERE url=$1`, [testUrl3]);
  } catch(e) {
    console.log('Test3 FAILED:', e.message.slice(0,150));
    console.log('  Error code:', e.code);
  }

  await pool.end();
}

run();
