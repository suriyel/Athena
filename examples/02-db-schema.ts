/**
 * Example: DB Schema + Drizzle Migration (Feature #2)
 *
 * Demonstrates the Drizzle ORM schema definitions for Athena's 4 core tables.
 * Run: npx tsx examples/02-db-schema.ts
 */
import { getTableConfig } from 'drizzle-orm/pg-core';
import {
  contents,
  starHistory,
  sourceConfigs,
  pipelineRuns,
  EMBEDDING_DIMENSION,
} from '../src/db/schema.js';

function printTable(name: string, table: Parameters<typeof getTableConfig>[0]) {
  const config = getTableConfig(table);
  console.log(`\n=== ${name} (SQL: "${config.name}") ===`);
  console.log(`Columns (${config.columns.length}):`);
  for (const col of config.columns) {
    const flags = [
      col.primary ? 'PK' : '',
      col.isUnique ? 'UNIQUE' : '',
      col.notNull ? 'NOT NULL' : 'NULLABLE',
      col.hasDefault ? `DEFAULT` : '',
    ]
      .filter(Boolean)
      .join(', ');
    console.log(`  ${col.name} (${col.columnType}) [${flags}]`);
  }

  if (config.indexes.length > 0) {
    console.log(`Indexes (${config.indexes.length}):`);
    for (const idx of config.indexes) {
      const cols = idx.config.columns
        .filter((c): c is { name: string } => 'name' in c)
        .map((c) => c.name);
      console.log(
        `  ${idx.config.name} on (${cols.join(', ')})${idx.config.unique ? ' UNIQUE' : ''}`
      );
    }
  }

  if (config.foreignKeys.length > 0) {
    console.log(`Foreign Keys (${config.foreignKeys.length}):`);
    for (const fk of config.foreignKeys) {
      const ref = fk.reference();
      const from = ref.columns.map((c) => c.name).join(', ');
      const to = ref.foreignColumns.map((c) => c.name).join(', ');
      console.log(`  (${from}) -> (${to})`);
    }
  }
}

console.log(`Athena DB Schema — EMBEDDING_DIMENSION = ${EMBEDDING_DIMENSION}`);

printTable('Contents', contents);
printTable('Star History', starHistory);
printTable('Source Configs', sourceConfigs);
printTable('Pipeline Runs', pipelineRuns);

console.log('\nAll 4 tables defined successfully.');
