// Types for AI Browser Crawler

export interface CrawlConfig {
  url: string;
  goal: string; // e.g., "extract all article titles and summaries"
  maxSteps?: number; // max AI-guided actions (default 10)
  maxContentLength?: number; // max content chars to send to AI (default 20000)
  waitAfterAction?: number; // ms to wait after each action (default 2000)
}

export interface PageSnapshot {
  url: string;
  title: string;
  elements: SnapshotElement[];
  timestamp: number;
}

export interface SnapshotElement {
  ref: string; // @e1, @e2, etc.
  tag: string;
  text: string;
  attrs: Record<string, string>;
  visible: boolean;
  interactive: boolean;
}

export type AIActionType = 'click' | 'fill' | 'scroll' | 'wait' | 'extract' | 'done' | 'navigate';

export interface AIAction {
  type: AIActionType;
  target?: string; // element ref like @e1, or URL
  value?: string; // for fill/scroll/wait actions
  extract?: string; // selector for extract action
  reason?: string; // why AI chose this action
}

export interface CrawlResult {
  success: boolean;
  url: string;
  goal: string;
  actions: AIAction[];
  extracted: ExtractedContent;
  error?: string;
}

export type ExtractedContent = {
  title?: string;
  url?: string;
  text?: string;
  data?: Record<string, unknown>;
  items?: Array<Record<string, unknown>>;
};
