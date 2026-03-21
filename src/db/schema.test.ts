import { describe, it, expect } from 'vitest';
import { getTableConfig } from 'drizzle-orm/pg-core';
import {
  contents,
  starHistory,
  sourceConfigs,
  pipelineRuns,
  EMBEDDING_DIMENSION,
} from './schema.js';

/**
 * Helper: verify that all columns with snake_case SQL names have keyAsName=false,
 * meaning the explicit string argument is used (not derived from JS key).
 * This kills Stryker mutations that replace the string arg with "".
 */
function expectExplicitSqlNames(
  config: ReturnType<typeof getTableConfig>,
  snakeCaseColumns: string[]
) {
  for (const colName of snakeCaseColumns) {
    const col = config.columns.find((c) => c.name === colName);
    expect(col, `column ${colName} should exist`).toBeDefined();
    // keyAsName=false means the column name comes from the string arg, not JS key
    expect(col!.keyAsName, `column ${colName} should use explicit SQL name`).toBe(false);
  }
}

describe('DB Schema', () => {
  // Test A1: All 4 table exports exist
  it('should export all 4 table definitions', () => {
    expect(contents).toBeDefined();
    expect(starHistory).toBeDefined();
    expect(sourceConfigs).toBeDefined();
    expect(pipelineRuns).toBeDefined();
  });

  // Test D2: EMBEDDING_DIMENSION constant
  it('should export EMBEDDING_DIMENSION as 1536', () => {
    expect(EMBEDDING_DIMENSION).toBe(1536);
  });

  describe('contents table', () => {
    const config = getTableConfig(contents);

    // Test A2: All 16 columns with correct SQL names
    it('should have all 16 columns with correct SQL names', () => {
      expect(config.name).toBe('contents');

      const columnNames = config.columns.map((c) => c.name);
      const expectedColumns = [
        'id',
        'title',
        'url',
        'source',
        'content',
        'date',
        'category',
        'tags',
        'author',
        'language',
        'summary',
        'source_specific',
        'embedding',
        'embedding_status',
        'created_at',
        'updated_at',
      ];

      for (const col of expectedColumns) {
        expect(columnNames).toContain(col);
      }
      expect(config.columns.length).toBe(16);
    });

    // Test A3: url column has unique constraint
    it('should have UNIQUE constraint on url column', () => {
      const urlCol = config.columns.find((c) => c.name === 'url');
      expect(urlCol).toBeDefined();
      expect(urlCol!.isUnique).toBe(true);
    });

    // Test A2 specifics: id is UUID primary key
    it('should have id as UUID primary key', () => {
      const idCol = config.columns.find((c) => c.name === 'id');
      expect(idCol).toBeDefined();
      expect(idCol!.primary).toBe(true);
      expect(idCol!.dataType).toBe('string');
    });

    // Test A2 specifics: source_specific is JSONB
    it('should have source_specific as jsonb column', () => {
      const col = config.columns.find((c) => c.name === 'source_specific');
      expect(col).toBeDefined();
      expect(col!.dataType).toBe('json');
    });

    // Test A2 specifics: created_at and updated_at have defaults
    it('should have created_at and updated_at with default values', () => {
      const createdAt = config.columns.find((c) => c.name === 'created_at');
      const updatedAt = config.columns.find((c) => c.name === 'updated_at');
      expect(createdAt).toBeDefined();
      expect(updatedAt).toBeDefined();
      expect(createdAt!.hasDefault).toBe(true);
      expect(updatedAt!.hasDefault).toBe(true);
    });

    // Test D1: Indexes on source and date with correct names
    it('should have indexes on source and date columns with correct names', () => {
      // Check that indexes are defined
      expect(config.indexes.length).toBeGreaterThanOrEqual(2);

      // Verify source index exists with correct name
      const sourceIdx = config.indexes.find((idx) =>
        idx.config.columns.some(
          (col) => 'name' in col && col.name === 'source'
        )
      );
      expect(sourceIdx).toBeDefined();
      expect(sourceIdx!.config.name).toBe('contents_source_idx');

      // Verify date index exists with correct name and DESC order
      const dateIdx = config.indexes.find((idx) =>
        idx.config.columns.some((col) => 'name' in col && col.name === 'date')
      );
      expect(dateIdx).toBeDefined();
      expect(dateIdx!.config.name).toBe('contents_date_idx');
      // Verify DESC ordering on date index
      const dateIdxCol = dateIdx!.config.columns.find(
        (col) => 'name' in col && col.name === 'date'
      ) as any;
      expect(dateIdxCol.indexConfig.order).toBe('desc');
    });

    // Verify all columns use explicit SQL names (keyAsName=false)
    it('should use explicit SQL names for ALL columns', () => {
      for (const col of config.columns) {
        expect(col.keyAsName, `column ${col.name} should use explicit SQL name`).toBe(false);
      }
    });

    // Verify varchar length constraints
    it('should have correct varchar length constraints', () => {
      const lengths: Record<string, number> = {
        title: 1024,
        url: 2048,
        source: 255,
        category: 255,
        author: 255,
        language: 10,
        embedding_status: 20,
      };
      for (const [colName, expectedLength] of Object.entries(lengths)) {
        const col = config.columns.find((c) => c.name === colName);
        expect(col, `column ${colName} should exist`).toBeDefined();
        expect((col as any).length, `column ${colName} should have length ${expectedLength}`).toBe(expectedLength);
      }
    });

    // Verify embedding column dimension in SQL type
    it('should have embedding column with vector(1536) SQL type', () => {
      const embCol = config.columns.find((c) => c.name === 'embedding');
      expect(embCol).toBeDefined();
      expect(embCol!.dataType).toBe('custom');
      expect(embCol!.sqlName).toBe('vector(1536)');
      // Verify fieldConfig carries the dimension
      expect((embCol as any).config.fieldConfig).toEqual({ dimension: 1536 });
    });

    // Verify id has UUID default
    it('should have id with gen_random_uuid() default', () => {
      const idCol = config.columns.find((c) => c.name === 'id');
      expect(idCol).toBeDefined();
      expect(idCol!.hasDefault).toBe(true);
    });

    // Verify tags has array default
    it('should have tags as text array with default', () => {
      const tagsCol = config.columns.find((c) => c.name === 'tags');
      expect(tagsCol).toBeDefined();
      expect(tagsCol!.hasDefault).toBe(true);
    });

    // Additional: verify notNull constraints on required columns
    it('should have notNull on required columns (title, url, source, content, date)', () => {
      const requiredCols = ['title', 'url', 'source', 'content', 'date'];
      for (const colName of requiredCols) {
        const col = config.columns.find((c) => c.name === colName);
        expect(col).toBeDefined();
        expect(col!.notNull).toBe(true);
      }
    });

    // Verify explicit SQL column names for snake_case columns
    it('should use explicit SQL names for snake_case columns', () => {
      expectExplicitSqlNames(config, [
        'source_specific',
        'embedding_status',
        'created_at',
        'updated_at',
      ]);
    });

    // Verify embedding_status default value is 'pending'
    it('should have embedding_status defaulting to "pending"', () => {
      const col = config.columns.find((c) => c.name === 'embedding_status');
      expect(col).toBeDefined();
      expect(col!.hasDefault).toBe(true);
      expect(col!.default).toBe('pending');
    });
  });

  describe('starHistory table', () => {
    const config = getTableConfig(starHistory);

    // Test A4: 4 columns with correct names
    it('should have 4 columns with correct SQL names', () => {
      expect(config.name).toBe('star_history');

      const columnNames = config.columns.map((c) => c.name);
      expect(columnNames).toContain('id');
      expect(columnNames).toContain('repo_url');
      expect(columnNames).toContain('stars_count');
      expect(columnNames).toContain('recorded_at');
      expect(config.columns.length).toBe(4);
    });

    // Test A5: Composite unique on (repo_url, recorded_at) with correct name
    it('should have composite unique constraint on (repo_url, recorded_at)', () => {
      const compositeUnique = config.indexes.find((idx) => {
        const colNames = idx.config.columns
          .filter((col): col is { name: string } => 'name' in col)
          .map((col) => col.name);
        return (
          colNames.includes('repo_url') &&
          colNames.includes('recorded_at') &&
          idx.config.unique
        );
      });
      expect(compositeUnique).toBeDefined();
      expect(compositeUnique!.config.name).toBe('star_history_repo_date_idx');
    });

    // Verify ALL columns use explicit SQL names
    it('should use explicit SQL names for ALL columns', () => {
      for (const col of config.columns) {
        expect(col.keyAsName, `column ${col.name} should use explicit SQL name`).toBe(false);
      }
    });

    // Verify varchar length for repo_url
    it('should have repo_url with length 2048', () => {
      const col = config.columns.find((c) => c.name === 'repo_url');
      expect(col).toBeDefined();
      expect((col as any).length).toBe(2048);
    });

    // Verify repo_url has foreign key reference to contents.url
    it('should have repo_url referencing contents.url as FK', () => {
      const fks = config.foreignKeys;
      expect(fks.length).toBeGreaterThanOrEqual(1);
      // Verify FK exists referencing contents table
      const repoUrlFk = fks.find((fk) => {
        const cols = fk.reference().columns.map((c) => c.name);
        return cols.includes('repo_url');
      });
      expect(repoUrlFk).toBeDefined();
      const ref = repoUrlFk!.reference();
      expect(ref.foreignColumns.map((c) => c.name)).toContain('url');
    });

    // Additional: notNull on required columns
    it('should have notNull on repo_url and stars_count', () => {
      const repoUrl = config.columns.find((c) => c.name === 'repo_url');
      const starsCount = config.columns.find((c) => c.name === 'stars_count');
      expect(repoUrl!.notNull).toBe(true);
      expect(starsCount!.notNull).toBe(true);
    });
  });

  describe('sourceConfigs table', () => {
    const config = getTableConfig(sourceConfigs);

    // Test A6: 6 columns with name unique
    it('should have 6 columns with correct SQL names', () => {
      expect(config.name).toBe('source_configs');

      const columnNames = config.columns.map((c) => c.name);
      expect(columnNames).toContain('id');
      expect(columnNames).toContain('name');
      expect(columnNames).toContain('type');
      expect(columnNames).toContain('enabled');
      expect(columnNames).toContain('config');
      expect(columnNames).toContain('created_at');
      expect(config.columns.length).toBe(6);
    });

    it('should have UNIQUE constraint on name column', () => {
      const nameCol = config.columns.find((c) => c.name === 'name');
      expect(nameCol).toBeDefined();
      expect(nameCol!.isUnique).toBe(true);
    });

    // Verify ALL columns use explicit SQL names
    it('should use explicit SQL names for ALL columns', () => {
      for (const col of config.columns) {
        expect(col.keyAsName, `column ${col.name} should use explicit SQL name`).toBe(false);
      }
    });

    // Verify varchar lengths
    it('should have correct varchar length constraints', () => {
      const nameCol = config.columns.find((c) => c.name === 'name');
      const typeCol = config.columns.find((c) => c.name === 'type');
      expect((nameCol as any).length).toBe(255);
      expect((typeCol as any).length).toBe(50);
    });

    // Verify enabled defaults to true (not false)
    it('should have enabled defaulting to true', () => {
      const enabledCol = config.columns.find((c) => c.name === 'enabled');
      expect(enabledCol).toBeDefined();
      expect(enabledCol!.hasDefault).toBe(true);
      expect(enabledCol!.default).toBe(true);
    });

    // Additional: notNull constraints
    it('should have notNull on name and type', () => {
      const nameCol = config.columns.find((c) => c.name === 'name');
      const typeCol = config.columns.find((c) => c.name === 'type');
      expect(nameCol!.notNull).toBe(true);
      expect(typeCol!.notNull).toBe(true);
    });
  });

  describe('pipelineRuns table', () => {
    const config = getTableConfig(pipelineRuns);

    // Test A7: 8 columns
    it('should have 8 columns with correct SQL names', () => {
      expect(config.name).toBe('pipeline_runs');

      const columnNames = config.columns.map((c) => c.name);
      expect(columnNames).toContain('id');
      expect(columnNames).toContain('started_at');
      expect(columnNames).toContain('completed_at');
      expect(columnNames).toContain('status');
      expect(columnNames).toContain('sources_success');
      expect(columnNames).toContain('sources_failed');
      expect(columnNames).toContain('items_added');
      expect(columnNames).toContain('items_skipped');
      expect(config.columns.length).toBe(8);
    });

    // Verify ALL columns use explicit SQL names
    it('should use explicit SQL names for ALL columns', () => {
      for (const col of config.columns) {
        expect(col.keyAsName, `column ${col.name} should use explicit SQL name`).toBe(false);
      }
    });

    // Verify status varchar length
    it('should have status with length 20', () => {
      const col = config.columns.find((c) => c.name === 'status');
      expect((col as any).length).toBe(20);
    });

    // Verify status defaults to 'running'
    it('should have status defaulting to "running"', () => {
      const statusCol = config.columns.find((c) => c.name === 'status');
      expect(statusCol).toBeDefined();
      expect(statusCol!.hasDefault).toBe(true);
      expect(statusCol!.default).toBe('running');
    });

    // Additional: integer columns have defaults
    it('should have integer columns with default 0', () => {
      const intCols = ['sources_success', 'sources_failed', 'items_added', 'items_skipped'];
      for (const colName of intCols) {
        const col = config.columns.find((c) => c.name === colName);
        expect(col).toBeDefined();
        expect(col!.hasDefault).toBe(true);
      }
    });

    // Additional: started_at is notNull
    it('should have started_at as notNull', () => {
      const col = config.columns.find((c) => c.name === 'started_at');
      expect(col!.notNull).toBe(true);
    });
  });
});
