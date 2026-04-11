import { eq, desc, sql, and, isNotNull, inArray, asc } from 'drizzle-orm';
import { contents } from '../db/schema.js';
import type { DrizzleInstance } from '../db/connection.js';
import { getPool } from '../db/connection.js';

export interface ContentItem {
  id: string;
  title: string;
  url: string;
  source: string;
  content: string;
  date: Date;
  category: string | null;
  tags: string[] | null;
  author: string | null;
  language: string | null;
  summary: string | null;
  sourceSpecific: unknown;
  collectedAt: Date;
  embedding: number[] | null;
  embeddingStatus: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ContentItemWithSimilarity extends ContentItem {
  similarity: number;
}

export interface InsertContent {
  title: string;
  url: string;
  source: string;
  content: string;
  date: Date;
  category?: string | null;
  tags?: string[] | null;
  author?: string | null;
  language?: string | null;
  summary?: string | null;
  sourceSpecific?: unknown;
  collectedAt?: Date;
  embedding?: number[] | null;
  embeddingStatus?: string | null;
}

export const MODEL_VENDOR_SOURCES = ['openai', 'anthropic', 'google', 'meta'];

export class ContentRepository {
  private db: DrizzleInstance;

  constructor(db: DrizzleInstance) {
    this.db = db;
  }

  async insert(item: InsertContent): Promise<ContentItem> {
    // Use raw pg Pool for insert to ensure proper ::vector cast for embeddings.
    // Drizzle ORM converts arrays to PostgreSQL ARRAY format {val1,val2} which pgvector rejects.
    const pool = getPool();

    const title = item.title;
    const url = item.url;
    const source = item.source;
    const content = item.content;
    const dateVal = item.date instanceof Date ? item.date.toISOString() : item.date;
    const category = item.category ?? null;
    const tags = item.tags ?? [];
    const author = item.author ?? null;
    const language = item.language ?? null;
    const summary = item.summary ?? null;
    const sourceSpecific = item.sourceSpecific ?? null;
    const collectedAtVal = item.collectedAt ?? new Date();
    const collectedAtIso = collectedAtVal instanceof Date ? collectedAtVal.toISOString() : collectedAtVal;
    const embeddingValue = item.embedding;
    const status = item.embeddingStatus ?? 'pending';

    // Format tags as PostgreSQL array literal
    const tagsLiteral = tags.length > 0
      ? `{${tags.map(t => `"${t.replace(/"/g, '\\"')}"`).join(',')}}`
      : '{}';

    // Format source_specific as JSON string
    const sourceSpecificLiteral = sourceSpecific !== null
      ? JSON.stringify(sourceSpecific)
      : null;

    if (embeddingValue !== null && embeddingValue !== undefined) {
      const vectorLiteral = `[${embeddingValue.join(',')}]`;
      // Use raw SQL with ::vector cast for embedding
      const result = await pool.query(
        `INSERT INTO contents (
          title, url, source, content, date, category, tags,
          author, language, summary, source_specific, collected_at, embedding, embedding_status
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::vector,$14)
        RETURNING *`,
        [
          title, url, source, content, dateVal, category, tagsLiteral,
          author, language, summary, sourceSpecificLiteral, collectedAtIso, vectorLiteral, status
        ]
      );
      const inserted = result.rows[0];
      if (!inserted) {
        throw new Error('Insert failed: no row returned');
      }
      return inserted as unknown as ContentItem;
    } else {
      const [inserted] = await this.db
        .insert(contents)
        .values({
          title: item.title,
          url: item.url,
          source: item.source,
          content: item.content,
          date: item.date,
          category: item.category ?? null,
          tags: item.tags ?? [],
          author: item.author ?? null,
          language: item.language ?? null,
          summary: item.summary ?? null,
          sourceSpecific: item.sourceSpecific ?? null,
          collectedAt: collectedAtVal,
          embedding: item.embedding ?? null,
          embeddingStatus: item.embeddingStatus ?? 'pending',
        })
        .returning();

      return inserted as unknown as ContentItem;
    }
  }

  async findByUrl(url: string): Promise<ContentItem | null> {
    const rows = await this.db
      .select()
      .from(contents)
      .where(eq(contents.url, url))
      .limit(1);

    if (rows.length === 0) {
      return null;
    }

    return rows[0] as unknown as ContentItem;
  }

  async semanticSearch(
    embedding: number[],
    limit: number,
    offset: number
  ): Promise<ContentItemWithSimilarity[]> {
    // Build vector literal string for use in ORDER BY expression
    // Use raw SQL to ensure proper vector literal syntax
    const vectorLiteral = `[${embedding.join(',')}]`;
    const similarityExpr = sql<number>`1 - (embedding <=> (${vectorLiteral})::vector)`;
    const distanceExpr = sql`embedding <=> (${vectorLiteral})::vector`;

    const rows = await this.db
      .select({
        id: contents.id,
        title: contents.title,
        url: contents.url,
        source: contents.source,
        content: contents.content,
        date: contents.date,
        category: contents.category,
        tags: contents.tags,
        author: contents.author,
        language: contents.language,
        summary: contents.summary,
        sourceSpecific: contents.sourceSpecific,
        embedding: contents.embedding,
        embeddingStatus: contents.embeddingStatus,
        createdAt: contents.createdAt,
        updatedAt: contents.updatedAt,
        similarity: similarityExpr,
      })
      .from(contents)
      .where(isNotNull(contents.embedding))
      .orderBy(asc(distanceExpr))
      .limit(limit)
      .offset(offset);

    return rows as unknown as ContentItemWithSimilarity[];
  }

  async findBySource(
    source: string,
    limit: number,
    offset: number
  ): Promise<ContentItem[]> {
    const rows = await this.db
      .select()
      .from(contents)
      .where(eq(contents.source, source))
      .orderBy(desc(contents.date))
      .limit(limit)
      .offset(offset);

    return rows as unknown as ContentItem[];
  }

  async findNews(
    type: string | undefined,
    source: string | undefined,
    limit: number,
    offset: number
  ): Promise<ContentItem[]> {
    const conditions = [];

    if (type === 'model_updates') {
      conditions.push(inArray(contents.source, MODEL_VENDOR_SOURCES));
    }

    if (source !== undefined) {
      conditions.push(eq(contents.source, source));
    }

    const query = this.db.select().from(contents);

    const rows =
      conditions.length > 0
        ? await query
            .where(and(...conditions))
            .orderBy(desc(contents.date))
            .limit(limit)
            .offset(offset)
        : await query
            .orderBy(desc(contents.date))
            .limit(limit)
            .offset(offset);

    return rows as unknown as ContentItem[];
  }

  async countNews(
    type: string | undefined,
    source: string | undefined
  ): Promise<number> {
    const conditions = [];

    if (type === 'model_updates') {
      conditions.push(inArray(contents.source, MODEL_VENDOR_SOURCES));
    }

    if (source !== undefined) {
      conditions.push(eq(contents.source, source));
    }

    const query = this.db.select({ count: sql<number>`count(*)` }).from(contents);

    const result =
      conditions.length > 0
        ? await query.where(and(...conditions))
        : await query;

    return Number(result[0]?.count ?? 0);
  }

  async countByQuery(embedding: number[]): Promise<number> {
    const result = await this.db
      .select({ count: sql<number>`count(*)` })
      .from(contents)
      .where(isNotNull(contents.embedding));

    return Number(result[0]?.count ?? 0);
  }
}
