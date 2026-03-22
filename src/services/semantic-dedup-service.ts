import type { ContentRepository } from '../repositories/content-repository.js';
import type pino from 'pino';

export interface SemanticCheckResult {
  isDuplicate: boolean;
  similarity?: number;
  matchUrl?: string;
}

export class SemanticDeduplicationService {
  private contentRepo: ContentRepository;
  private threshold: number;
  private logger: pino.Logger;

  constructor(contentRepo: ContentRepository, threshold: number, logger: pino.Logger) {
    this.contentRepo = contentRepo;
    this.threshold = threshold;
    this.logger = logger;
  }

  async checkSemantic(embedding: number[]): Promise<SemanticCheckResult> {
    if (embedding.length === 0) {
      return { isDuplicate: false };
    }

    const matches = await this.contentRepo.semanticSearch(embedding, 1, 0);

    if (matches.length === 0) {
      return { isDuplicate: false };
    }

    const topMatch = matches[0];
    if (topMatch.similarity > this.threshold) {
      this.logger.info(
        { similarity: topMatch.similarity, matchUrl: topMatch.url, threshold: this.threshold },
        'semantic duplicate detected'
      );
      return { isDuplicate: true, similarity: topMatch.similarity, matchUrl: topMatch.url };
    }

    return { isDuplicate: false };
  }
}
