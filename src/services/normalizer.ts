import type { RawItem, SourceType } from '../adapters/types.js';
import { logger as defaultLogger } from '../logger/index.js';
import type pino from 'pino';

export interface NormalizedItem {
  title: string;
  url: string;
  source: string;
  content: string;
  date: Date;
  category: string;
  tags: string[];
  author: string | null;
  language: string;
  summary: string;
  sourceSpecific: Record<string, unknown>;
}

const VALID_SOURCE_TYPES: readonly string[] = ['github', 'news', 'model_vendor'];

function extractDate(metadata: Record<string, unknown>, url: string, log: pino.Logger): Date {
  const rawDate = metadata.date;
  if (rawDate == null) {
    log.warn({ field: 'date', url }, 'Missing optional field in raw item');
    return new Date();
  }
  const parsed = new Date(rawDate as string);
  if (isNaN(parsed.getTime())) {
    log.warn({ field: 'date', url, value: rawDate }, 'Invalid date in raw item, falling back to current time');
    return new Date();
  }
  return parsed;
}

function extractStringField(
  metadata: Record<string, unknown>,
  field: string,
  url: string,
  defaultValue: string,
  log: pino.Logger
): string {
  const value = metadata[field];
  if (value == null) {
    log.warn({ field, url }, 'Missing optional field in raw item');
    return defaultValue;
  }
  if (typeof value !== 'string') {
    log.warn({ field, url, value }, 'Invalid type for field in raw item');
    return defaultValue;
  }
  return value;
}

function extractAuthor(metadata: Record<string, unknown>, url: string, log: pino.Logger): string | null {
  const value = metadata.author;
  if (value == null) {
    log.warn({ field: 'author', url }, 'Missing optional field in raw item');
    return null;
  }
  if (typeof value !== 'string') {
    log.warn({ field: 'author', url, value }, 'Invalid type for author in raw item');
    return null;
  }
  return value;
}

function extractTags(
  metadata: Record<string, unknown>,
  url: string,
  log: pino.Logger,
  // For github source, topics live in metadata.topics (not metadata.tags)
  sourceType?: string
): string[] {
  if (sourceType === 'github') {
    const value = metadata.topics;
    if (value == null) {
      return [];
    }
    if (!Array.isArray(value)) {
      log.warn({ field: 'topics', url, value }, 'Invalid type for topics in raw item');
      return [];
    }
    return value as string[];
  }

  const value = metadata.tags;
  if (value == null) {
    log.warn({ field: 'tags', url }, 'Missing optional field in raw item');
    return [];
  }
  if (!Array.isArray(value)) {
    log.warn({ field: 'tags', url, value }, 'Invalid type for tags in raw item');
    return [];
  }
  return value as string[];
}

function extractGithubSpecific(metadata: Record<string, unknown>): Record<string, unknown> {
  return {
    stars: metadata.stars ?? null,
    forks: metadata.forks ?? null,
    open_issues: metadata.open_issues ?? null,
    topics: Array.isArray(metadata.topics) ? metadata.topics : [],
  };
}

function extractNewsSpecific(metadata: Record<string, unknown>): Record<string, unknown> {
  return {
    publisher: metadata.publisher ?? null,
    section: metadata.section ?? null,
  };
}

function extractModelVendorSpecific(metadata: Record<string, unknown>): Record<string, unknown> {
  return {
    model_name: metadata.model_name ?? null,
    release_type: metadata.release_type ?? null,
  };
}

export function normalizeItem(raw: RawItem, source: SourceType, log?: pino.Logger): NormalizedItem {
  const _log = log ?? defaultLogger;

  if (!VALID_SOURCE_TYPES.includes(source)) {
    throw new Error(`Unknown source type: ${source}`);
  }

  const metadata = raw.metadata;

  let sourceSpecific: Record<string, unknown>;
  switch (source) {
    case 'github':
      sourceSpecific = extractGithubSpecific(metadata);
      break;
    case 'news':
      sourceSpecific = extractNewsSpecific(metadata);
      break;
    case 'model_vendor':
      sourceSpecific = extractModelVendorSpecific(metadata);
      break;
    default:
      throw new Error(`Unknown source type: ${source}`);
  }

  return {
    title: raw.title,
    url: raw.url,
    source,
    content: raw.content,
    date: extractDate(metadata, raw.url, _log),
    category: extractStringField(metadata, 'category', raw.url, '', _log),
    tags: extractTags(metadata, raw.url, _log, source),
    author: extractAuthor(metadata, raw.url, _log),
    language: extractStringField(metadata, 'language', raw.url, '', _log),
    summary: extractStringField(metadata, 'summary', raw.url, '', _log),
    sourceSpecific,
  };
}
