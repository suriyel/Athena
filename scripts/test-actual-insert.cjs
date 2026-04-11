require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

// Reproduce the exact arstechnica insert that failed
const title = 'Intel is going all-in on advanced chip packaging';
const url = 'https://arstechnica.com/gadgets/2026/04/intel-is-going-all-in-on-advanced-chip-packaging/';
const source = 'news';
const content = '';
const date = '2026-04-07T15:21:37.165Z';
const category = null;
const tags = '{}';
const author = null;
const language = null;
const summary = null;
const sourceSpecific = '{"publisher":null,"section":null}';
const embeddingStatus = 'completed';

// Real embedding from the log (first ~20 values)
const embeddingValues = [
  -0.06966784596443176,0.024172239005565643,-0.06017160788178444,-0.02095646783709526,-0.0326109416782856,-0.030193716287612915,-0.00153234729077667,0.06038743257522583,-0.017880981788039207,0.010818155482411385,0.009976443834602833,0.05106385424733162,-0.04379060119390488,-0.005352424457669258,0.03876191005110741,-0.014654419384896755,0.0626319944858551,-0.029913146048784256,0.0037688189186155796,-0.05891983211040497,-0.0242585688829422,-0.02600673958659172,-0.03179081156849861,0.009005238302052021,0.04420066624879837,0.08503448218107224,-0.03662525862455368,-0.018345002084970474,0.04139496013522148,-0.06910670548677444,-0.01341343391686678,-0.02579091489315033,0.007936911657452583,-0.049164608120918274,-0.023093121126294136,0.001126329181715846,0.011168869212269783,-0.03988419473171234,-0.09945149719715118,-0.015193978324532509,0.009226457215845585
];

// Pad to 1536 dimensions with zeros
const fullEmbedding = [...embeddingValues, ...Array(1536 - embeddingValues.length).fill(0)];
const embedStr = fullEmbedding.join(',');

pool.query(`
  INSERT INTO contents (title, url, source, content, date, category, tags, author, language, summary, source_specific, embedding, embedding_status)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, ($12)::vector, $13)
`, [
  title, url, source, content, date, category, tags, author, language, summary, sourceSpecific, embedStr, embeddingStatus
]).then(r => {
  console.log('SUCCESS, rows:', r.rowCount);
  pool.query('DELETE FROM contents WHERE url=$1', [url]).then(() => pool.end());
}).catch(e => {
  console.log('FAILED:', e.message.slice(0, 300));
  console.log('code:', e.code);
  pool.end();
});
