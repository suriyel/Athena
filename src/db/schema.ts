import {
  pgTable,
  uuid,
  varchar,
  text,
  timestamp,
  serial,
  integer,
  boolean,
  jsonb,
  date,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { customType } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const EMBEDDING_DIMENSION = 1536;

// Custom pgvector type for Drizzle ORM
const vector = customType<{
  data: number[];
  driverData: string;
  config: { dimension: number };
}>({
  dataType(config) {
    return `vector(${config?.dimension ?? EMBEDDING_DIMENSION})`;
  },
  fromDriver(value: string): number[] {
    // Parse PostgreSQL vector string format: [1,2,3]
    return value
      .slice(1, -1)
      .split(',')
      .map(Number);
  },
  toDriver(value: number[]): string {
    return `[${value.join(',')}]`;
  },
});

export const contents = pgTable(
  'contents',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    title: varchar('title', { length: 1024 }).notNull(),
    url: varchar('url', { length: 2048 }).notNull().unique(),
    source: varchar('source', { length: 255 }).notNull(),
    content: text('content').notNull(),
    date: timestamp('date').notNull(),
    category: varchar('category', { length: 255 }),
    tags: text('tags')
      .array()
      .default(sql`'{}'::text[]`),
    author: varchar('author', { length: 255 }),
    language: varchar('language', { length: 10 }),
    summary: text('summary'),
    sourceSpecific: jsonb('source_specific'),
    embedding: vector('embedding', { dimension: EMBEDDING_DIMENSION }),
    embeddingStatus: varchar('embedding_status', { length: 20 }).default(
      'pending'
    ),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('contents_source_idx').on(table.source),
    index('contents_date_idx').on(table.date.desc()),
  ]
);

export const starHistory = pgTable(
  'star_history',
  {
    id: serial('id').primaryKey(),
    repoUrl: varchar('repo_url', { length: 2048 })
      .notNull()
      .references(() => contents.url),
    starsCount: integer('stars_count').notNull(),
    recordedAt: date('recorded_at').notNull(),
  },
  (table) => [
    uniqueIndex('star_history_repo_date_idx').on(
      table.repoUrl,
      table.recordedAt
    ),
  ]
);

export const sourceConfigs = pgTable('source_configs', {
  id: serial('id').primaryKey(),
  name: varchar('name', { length: 255 }).notNull().unique(),
  type: varchar('type', { length: 50 }).notNull(),
  enabled: boolean('enabled').notNull().default(true),
  config: jsonb('config'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const pipelineRuns = pgTable('pipeline_runs', {
  id: serial('id').primaryKey(),
  startedAt: timestamp('started_at').notNull(),
  completedAt: timestamp('completed_at'),
  status: varchar('status', { length: 20 }).notNull().default('running'),
  sourcesSuccess: integer('sources_success').default(0),
  sourcesFailed: integer('sources_failed').default(0),
  itemsAdded: integer('items_added').default(0),
  itemsSkipped: integer('items_skipped').default(0),
});
