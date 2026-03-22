import type { ContentRepository, ContentItem } from '../repositories/content-repository.js';
import type { NormalizedItem } from './normalizer.js';
import type pino from 'pino';

export interface DuplicateCheckResult {
  isDuplicate: boolean;
  existingUrl?: string;
}

export interface ProcessItemResult {
  stored: boolean;
  id?: string;
  reason?: string;
}

export class UrlDeduplicationService {
  private contentRepo: ContentRepository;
  private logger: pino.Logger;

  constructor(contentRepo: ContentRepository, logger: pino.Logger) {
    this.contentRepo = contentRepo;
    this.logger = logger;
  }

  async checkDuplicate(url: string): Promise<DuplicateCheckResult> {
    if (url === '') {
      return { isDuplicate: false };
    }

    const existing = await this.contentRepo.findByUrl(url);

    if (existing !== null) {
      this.logger.info({ url }, 'duplicate URL skipped');
      return { isDuplicate: true, existingUrl: url };
    }

    return { isDuplicate: false };
  }

  async processItem(item: NormalizedItem): Promise<ProcessItemResult> {
    const dupResult = await this.checkDuplicate(item.url);
    if (dupResult.isDuplicate) {
      return { stored: false, reason: 'duplicate_url' };
    }

    const inserted = await this.contentRepo.insert({
      title: item.title,
      url: item.url,
      source: item.source,
      content: item.content,
      date: item.date,
      category: item.category,
      tags: item.tags,
      author: item.author,
      language: item.language,
      summary: item.summary,
      sourceSpecific: item.sourceSpecific,
    });

    return { stored: true, id: inserted.id };
  }
}
