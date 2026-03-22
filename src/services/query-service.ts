import type { ContentRepository, ContentItemWithSimilarity } from '../repositories/content-repository.js';
import type { EmbeddingService } from './embedding-service.js';

export interface SearchResultItem {
  title: string;
  url: string;
  source: string;
  summary: string | null;
  date: Date;
  category: string | null;
  tags: string[] | null;
  similarity: number;
}

export interface SearchResult {
  results: SearchResultItem[];
  total: number;
}

export class QueryService {
  private contentRepo: ContentRepository;
  private embeddingService: EmbeddingService;

  constructor(contentRepo: ContentRepository, embeddingService: EmbeddingService) {
    this.contentRepo = contentRepo;
    this.embeddingService = embeddingService;
  }

  async searchContext(query: string, limit: number, offset: number): Promise<SearchResult> {
    const queryEmbedding = await this.embeddingService.generateEmbedding(query);

    const rows = await this.contentRepo.semanticSearch(queryEmbedding, limit, offset);
    const total = await this.contentRepo.countByQuery(queryEmbedding);

    const results: SearchResultItem[] = rows.map((row: ContentItemWithSimilarity) => ({
      title: row.title,
      url: row.url,
      source: row.source,
      summary: row.summary,
      date: row.date,
      category: row.category,
      tags: row.tags,
      similarity: row.similarity,
    }));

    return { results, total };
  }
}
