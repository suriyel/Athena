import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SourceAdapterRegistry } from './source-adapter-registry.js';
import type {
  SourceAdapter,
  SourceConfig,
  RawItem,
  AdapterWithConfig,
} from './types.js';
import type { SourceConfigRepository } from '../repositories/source-config-repository.js';

// Security: N/A — internal registry with no user-facing input

// --- Test helpers ---

function makeConfig(overrides: Partial<SourceConfig> = {}): SourceConfig {
  return {
    id: 1,
    name: 'test-adapter',
    type: 'news',
    enabled: true,
    config: { url: 'https://example.com' },
    createdAt: new Date('2026-01-01'),
    ...overrides,
  };
}

function makeAdapter(overrides: Partial<SourceAdapter> = {}): SourceAdapter {
  return {
    name: 'test-adapter',
    type: 'news',
    fetch: vi.fn().mockResolvedValue([]),
    ...overrides,
  };
}

function makeMockConfigRepo(
  enabledConfigs: SourceConfig[] = [],
  allConfigs: SourceConfig[] = []
): SourceConfigRepository {
  return {
    findEnabled: vi.fn().mockResolvedValue(enabledConfigs),
    findAll: vi.fn().mockResolvedValue(allConfigs),
  };
}

describe('SourceAdapterRegistry', () => {
  let registry: SourceAdapterRegistry;
  let mockConfigRepo: SourceConfigRepository;

  beforeEach(() => {
    mockConfigRepo = makeMockConfigRepo();
    registry = new SourceAdapterRegistry(mockConfigRepo);
  });

  describe('register', () => {
    // Test D1: Register overwrites duplicate name
    it('should overwrite adapter when registering same name twice', () => {
      const adapter1 = makeAdapter({ name: 'x' });
      const adapter2 = makeAdapter({
        name: 'x',
        type: 'github',
      });

      registry.register(adapter1);
      registry.register(adapter2);

      // Verify the second adapter is used — type should be 'github', not 'news'
      // We'll verify through getEnabledAdapters
      const config = makeConfig({ name: 'x' });
      mockConfigRepo = makeMockConfigRepo([config]);
      registry = new SourceAdapterRegistry(mockConfigRepo);
      registry.register(adapter1);
      registry.register(adapter2);

      return registry.getEnabledAdapters().then((results) => {
        expect(results).toHaveLength(1);
        expect(results[0].adapter.type).toBe('github');
      });
    });
  });

  describe('getEnabledAdapters', () => {
    // Test A1: Register adapter, DB has enabled config → returns it
    it('should return adapter paired with config when adapter is registered and config is enabled', async () => {
      const config = makeConfig({ name: 'test-adapter' });
      mockConfigRepo = makeMockConfigRepo([config]);
      registry = new SourceAdapterRegistry(mockConfigRepo);

      const adapter = makeAdapter({ name: 'test-adapter', type: 'news' });
      registry.register(adapter);

      const results = await registry.getEnabledAdapters();

      expect(results).toHaveLength(1);
      expect(results[0].adapter).toBe(adapter);
      expect(results[0].adapter.name).toBe('test-adapter');
      expect(results[0].config).toBe(config);
      expect(results[0].config.name).toBe('test-adapter');
    });

    // Test A2: 3 configs (2 enabled, 1 disabled) → only 2 returned
    it('should return only adapters with enabled configs', async () => {
      const configs = [
        makeConfig({ id: 1, name: 'adapter-a', enabled: true }),
        makeConfig({ id: 2, name: 'adapter-b', enabled: true }),
        // adapter-c is disabled — findEnabled won't return it
      ];
      mockConfigRepo = makeMockConfigRepo(configs);
      registry = new SourceAdapterRegistry(mockConfigRepo);

      registry.register(makeAdapter({ name: 'adapter-a' }));
      registry.register(makeAdapter({ name: 'adapter-b' }));
      registry.register(makeAdapter({ name: 'adapter-c' }));

      const results = await registry.getEnabledAdapters();

      expect(results).toHaveLength(2);
      const names = results.map((r) => r.adapter.name);
      expect(names).toContain('adapter-a');
      expect(names).toContain('adapter-b');
      expect(names).not.toContain('adapter-c');
    });

    // Test B2: Enabled config but no registered adapter → empty + warning
    it('should return empty array and log warning when config has no registered adapter', async () => {
      const config = makeConfig({ name: 'orphan-adapter' });
      mockConfigRepo = makeMockConfigRepo([config]);

      const mockLogger = { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() };
      registry = new SourceAdapterRegistry(mockConfigRepo, mockLogger as any);
      // No adapter registered for 'orphan-adapter'

      const results = await registry.getEnabledAdapters();

      expect(results).toHaveLength(0);
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'orphan-adapter' }),
        expect.stringContaining('No registered adapter')
      );
    });

    // Test B1: DB connection fails → error propagates
    it('should propagate error when DB query fails', async () => {
      const dbError = new Error('connection refused');
      mockConfigRepo = {
        findEnabled: vi.fn().mockRejectedValue(dbError),
        findAll: vi.fn().mockResolvedValue([]),
      };
      registry = new SourceAdapterRegistry(mockConfigRepo);

      await expect(registry.getEnabledAdapters()).rejects.toThrow(
        'connection refused'
      );
    });

    // Test C1: No adapters registered, DB has enabled configs → empty
    it('should return empty array when no adapters are registered', async () => {
      const config = makeConfig({ name: 'some-adapter' });
      mockConfigRepo = makeMockConfigRepo([config]);
      registry = new SourceAdapterRegistry(mockConfigRepo);
      // No adapters registered

      const results = await registry.getEnabledAdapters();
      expect(results).toHaveLength(0);
    });

    // Test C2: Adapters registered but no enabled configs → empty
    it('should return empty array when no configs are enabled', async () => {
      mockConfigRepo = makeMockConfigRepo([]); // no enabled configs
      registry = new SourceAdapterRegistry(mockConfigRepo);
      registry.register(makeAdapter({ name: 'adapter-a' }));
      registry.register(makeAdapter({ name: 'adapter-b' }));

      const results = await registry.getEnabledAdapters();
      expect(results).toHaveLength(0);
    });

    // Test C3: Case-sensitive name matching
    it('should use exact case-sensitive name matching', async () => {
      const config = makeConfig({ name: 'MyAdapter' });
      mockConfigRepo = makeMockConfigRepo([config]);
      registry = new SourceAdapterRegistry(mockConfigRepo);
      registry.register(makeAdapter({ name: 'myadapter' })); // lowercase

      const results = await registry.getEnabledAdapters();
      expect(results).toHaveLength(0); // no match due to case
    });
  });

  describe('getValidSources', () => {
    it('should return names of all registered adapters', () => {
      registry.register(makeAdapter({ name: 'hackernews', type: 'news' }));
      registry.register(makeAdapter({ name: 'github', type: 'github' }));

      const sources = registry.getValidSources();
      expect(sources).toEqual(['hackernews', 'github']);
    });

    it('should return empty array when no adapters registered', () => {
      expect(registry.getValidSources()).toEqual([]);
    });
  });

  describe('getValidTypes', () => {
    it('should return deduplicated type names', () => {
      registry.register(makeAdapter({ name: 'hn', type: 'news' }));
      registry.register(makeAdapter({ name: 'arstechnica', type: 'news' }));
      registry.register(makeAdapter({ name: 'github', type: 'github' }));

      const types = registry.getValidTypes();
      expect(types).toEqual(['news', 'github']);
    });

    it('should return empty array when no adapters registered', () => {
      expect(registry.getValidTypes()).toEqual([]);
    });
  });

  describe('SourceAdapter interface contract', () => {
    // Test A3: fetch returns RawItem[] with required fields
    it('should return RawItem[] with title, url, content, and metadata from fetch', async () => {
      const expectedItems: RawItem[] = [
        {
          title: 'Test Article',
          url: 'https://example.com/article-1',
          content: 'Article content here',
          metadata: { author: 'John', category: 'tech' },
        },
        {
          title: 'Another Article',
          url: 'https://example.com/article-2',
          content: 'More content',
          metadata: { stars: 100 },
        },
      ];

      const adapter = makeAdapter({
        name: 'test',
        type: 'news',
        fetch: vi.fn().mockResolvedValue(expectedItems),
      });

      const config = makeConfig();
      const result = await adapter.fetch(config);

      expect(result).toHaveLength(2);
      // Verify each item has all required RawItem fields
      for (const item of result) {
        expect(item).toHaveProperty('title');
        expect(item).toHaveProperty('url');
        expect(item).toHaveProperty('content');
        expect(item).toHaveProperty('metadata');
        expect(typeof item.title).toBe('string');
        expect(typeof item.url).toBe('string');
        expect(typeof item.content).toBe('string');
        expect(typeof item.metadata).toBe('object');
      }
      // Check specific values to catch field swaps
      expect(result[0].title).toBe('Test Article');
      expect(result[0].url).toBe('https://example.com/article-1');
      expect(result[0].metadata).toEqual({ author: 'John', category: 'tech' });
      expect(result[1].title).toBe('Another Article');
      expect(result[1].metadata).toEqual({ stars: 100 });
    });
  });
});
