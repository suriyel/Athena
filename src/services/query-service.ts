import type { ContentRepository, ContentItemWithSimilarity } from '../repositories/content-repository.js';
import type { TrendingRepository, TrendingItem } from '../repositories/trending-repository.js';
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

export interface TrendingResultItem {
  name: string;
  description: string | null;
  url: string;
  stars: number;
  weeklyGrowth: number;
  topics: string[];
}

export interface TrendingResult {
  results: TrendingResultItem[];
  total: number;
}

export interface NewsItem {
  title: string;
  url: string;
  source: string;
  summary: string | null;
  date: Date;
  tags: string[];
  collectedAt: Date;
}

export interface NewsResult {
  items: NewsItem[];
  total: number;
}

export function extractNameFromUrl(repoUrl: string): string {
  const parts = repoUrl.split('/');
  if (parts.length >= 5) {
    return parts[3] + '/' + parts[4];
  }
  return repoUrl;
}

export class QueryService {
  private contentRepo: ContentRepository;
  private embeddingService: EmbeddingService;
  private trendingRepo?: TrendingRepository;

  constructor(contentRepo: ContentRepository, embeddingService: EmbeddingService, trendingRepo?: TrendingRepository) {
    this.contentRepo = contentRepo;
    this.embeddingService = embeddingService;
    this.trendingRepo = trendingRepo;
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

  async getTrending(limit: number, offset: number): Promise<TrendingResult> {
    if (!this.trendingRepo) {
      return { results: [], total: 0 };
    }

    const [trendingItems, total] = await Promise.all([
      this.trendingRepo.findTrending(limit, offset),
      this.trendingRepo.countTrending(),
    ]);

    if (trendingItems.length === 0) {
      return { results: [], total: 0 };
    }

    const results: TrendingResultItem[] = [];
    for (const item of trendingItems) {
      const content = await this.contentRepo.findByUrl(item.repoUrl);
      if (content) {
        results.push({
          name: content.title,
          description: content.summary ?? content.content.substring(0, 200),
          url: item.repoUrl,
          stars: item.latestStars,
          weeklyGrowth: item.weeklyGrowth,
          topics: content.tags ?? [],
        });
      } else {
        results.push({
          name: extractNameFromUrl(item.repoUrl),
          description: null,
          url: item.repoUrl,
          stars: item.latestStars,
          weeklyGrowth: item.weeklyGrowth,
          topics: [],
        });
      }
    }

    return { results, total };
  }

  async getNews(type: string | undefined, source: string | undefined, limit: number, offset: number): Promise<NewsResult> {
    const rows = await this.contentRepo.findNews(type, source, limit, offset);
    const total = await this.contentRepo.countNews(type, source);

    const items: NewsItem[] = rows.map((row) => ({
      title: row.title,
      url: row.url,
      source: row.source,
      summary: row.summary,
      date: row.date,
      tags: row.tags ?? [],
      collectedAt: row.collectedAt,
    }));

    return { items, total };
  }
}
