require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

async function fixEmbeddings() {
  // First, get all contents with embeddings
  const result = await pool.query(`
    SELECT id, embedding FROM contents WHERE embedding IS NOT NULL
  `);
  
  console.log(`Found ${result.rows.length} rows with embeddings`);
  
  let fixed = 0;
  let skipped = 0;
  
  for (const row of result.rows) {
    try {
      // Parse the current embedding (it's stored as a string)
      // Old format: '[0.1,0.2,0.3]' or '{"0.1","0.2","0.3"}'
      // New format (space-separated): '[0.1 0.2 0.3]'
      
      let embedding = row.embedding;
      
      // Skip if already in correct format (space-separated, no commas)
      if (embedding.includes(' ') && !embedding.includes(',')) {
        skipped++;
        continue;
      }
      
      // Parse the embedding string
      let values;
      if (embedding.startsWith('[') && embedding.endsWith(']')) {
        // Remove brackets
        const inner = embedding.slice(1, -1);
        if (inner.includes('","')) {
          // JSON array format: '{"0.1","0.2","0.3"}'
          values = JSON.parse('[' + inner + ']');
        } else if (inner.includes(',')) {
          // Comma-separated: '0.1,0.2,0.3'
          values = inner.split(',').map(v => parseFloat(v));
        } else {
          // Already space-separated but somehow got here
          skipped++;
          continue;
        }
      } else {
        skipped++;
        continue;
      }
      
      // Convert to space-separated format
      const newEmbedding = '[' + values.join(' ') + ']';
      
      // Update the row
      await pool.query(`UPDATE contents SET embedding = $1 WHERE id = $2`, [newEmbedding, row.id]);
      fixed++;
    } catch (e) {
      console.log(`Error fixing row ${row.id}: ${e.message.slice(0, 100)}`);
    }
  }
  
  console.log(`Fixed: ${fixed}, Skipped (already correct): ${skipped}`);
  
  // Now test a sample insert with space-separated format
  const testEmbedding = '[' + Array(1536).fill(0).map(() => 0.01).join(' ') + ']';
  const testUrl = 'https://test-final-' + Date.now() + '.com/';
  
  try {
    await pool.query(`
      INSERT INTO contents (title, url, source, content, date, embedding, embedding_status)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
    `, ['Final Test', testUrl, 'test', 'test content', new Date().toISOString(), testEmbedding, 'completed']);
    console.log('Test insert SUCCESS');
    await pool.query(`DELETE FROM contents WHERE url = $1`, [testUrl]);
  } catch (e) {
    console.log('Test insert FAILED:', e.message.slice(0, 200));
  }
  
  await pool.end();
}

fixEmbeddings();
