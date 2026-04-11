require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function test() {
  // Test with simple values and explicit cast
  const testCases = [
    { name: 'short vector (3dim)', embed: '[0.1 0.2 0.3]' },
    { name: '1536dim with cast', embed: '[' + Array(1536).fill(0.01).join(' ') + ']' },
    { name: '1536dim via select', embed: null },
  ];

  for (const tc of testCases) {
    const testUrl = 'https://test-' + tc.name.replace(/[^a-z0-9]/g, '') + '-' + Date.now() + '.com/';
    try {
      let query, params;
      if (tc.embed === null) {
        // Use a subselect to let postgres parse the literal
        query = `INSERT INTO contents (title, url, source, content, date, embedding, embedding_status) VALUES ($1, $2, $3, $4, $5, (SELECT '[0.1 0.2 0.3 0.4 0.5 0.6]')::vector, $6)`;
        params = ['Subselect Test', testUrl, 'test', 'test', new Date().toISOString(), 'completed'];
      } else {
        query = `INSERT INTO contents (title, url, source, content, date, embedding, embedding_status) VALUES ($1, $2, $3, $4, $5, $6::vector, $7)`;
        params = [tc.name, testUrl, 'test', 'test', new Date().toISOString(), tc.embed, 'completed'];
      }
      const result = await pool.query(query, params);
      console.log(`${tc.name}: SUCCESS`);
      await pool.query(`DELETE FROM contents WHERE url = $1`, [testUrl]);
    } catch (e) {
      console.log(`${tc.name}: FAILED - ${e.message.slice(0, 150)}`);
    }
  }

  // Now test: does the server's actual INSERT with Drizzle work?
  // Check the embedding_dimension of the column
  try {
    const dimResult = await pool.query(`
      SELECT column_name, data_type, udt_name 
      FROM information_schema.columns 
      WHERE table_name = 'contents' AND column_name = 'embedding'
    `);
    console.log('\nEmbedding column:', JSON.stringify(dimResult.rows));
    
    // Check the actual dimension of any existing vectors
    const sampleResult = await pool.query(`SELECT embedding FROM contents LIMIT 1`);
    if (sampleResult.rows.length > 0) {
      const embed = sampleResult.rows[0].embedding;
      const parts = embed.replace(/[\[\]]/g, '').trim().split(/\s+/);
      console.log('Existing embedding dimension:', parts.length);
      console.log('First few values:', parts.slice(0, 5));
    }
  } catch (e) {
    console.log('Schema check failed:', e.message);
  }

  await pool.end();
}

test();
