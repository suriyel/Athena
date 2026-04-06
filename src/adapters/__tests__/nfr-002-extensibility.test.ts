/**
 * NFR-002: Data Source Extensibility Test
 *
 * This test verifies that a new data source can be added with only:
 * 1. A new adapter class implementing SourceAdapter interface
 * 2. A row in source_configs table
 *
 * No changes to PipelineService or QueryService code should be required.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SourceAdapter, SourceConfig, RawItem } from '../types.js';
import { SourceAdapterRegistry } from '../source-adapter-registry.js';
import type { SourceConfigRepository } from '../../repositories/source-config-repository.js';

// ============================================================================
// STEP 1: Define a NEW adapter (this is what a developer would do)
// ============================================================================

/**
 * TestAdapter - A minimal adapter implementation for extensibility testing.
 * In a real scenario, this would fetch data from an actual source.
 */
class TestAdapter implements SourceAdapter {
  readonly name = 'test-source';
  readonly type = 'news' as const;

  async fetch(_config: SourceConfig): Promise<RawItem[]> {
    return [
      {
        title: 'Test Article from New Source',
        url: 'https://test-source.example/article-1',
        content: 'This is content from the newly added data source.',
        metadata: {
          author: 'Test Author',
          category: 'test',
        },
      },
    ];
  }
}

// ============================================================================
// STEP 2: Test that the new adapter works without modifying existing code
// ============================================================================

describe('NFR-002: Data Source Extensibility', () => {
  let registry: SourceAdapterRegistry;
  let mockConfigRepo: SourceConfigRepository;

  beforeEach(() => {
    // Mock the config repository to simulate adding a new source_configs row
    mockConfigRepo = {
      findEnabled: vi.fn().mockResolvedValue([
        {
          id: 999,
          name: 'test-source', // matches TestAdapter.name
          type: 'news',
          enabled: true,
          config: { url: 'https://test-source.example' },
          createdAt: new Date(),
        },
      ]),
      findAll: vi.fn().mockResolvedValue([]),
    };

    registry = new SourceAdapterRegistry(mockConfigRepo);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('GIVEN a new TestAdapter implementing SourceAdapter', () => {
    describe('WHEN registered in SourceAdapterRegistry with a source_configs row', () => {
      it('THEN PipelineService.getEnabledAdapters() picks it up', async () => {
        // Register the new adapter (step 1 of adding a new source)
        const testAdapter = new TestAdapter();
        registry.register(testAdapter);

        // Get enabled adapters (what PipelineService does)
        const adapters = await registry.getEnabledAdapters();

        // Verify the new adapter is included
        expect(adapters).toHaveLength(1);
        expect(adapters[0].adapter.name).toBe('test-source');
        expect(adapters[0].adapter.type).toBe('news');
        expect(adapters[0].config.name).toBe('test-source');
      });

      it('THEN the adapter can fetch data through its fetch() method', async () => {
        const testAdapter = new TestAdapter();
        registry.register(testAdapter);

        const adapters = await registry.getEnabledAdapters();
        const config = adapters[0].config;

        // Verify fetch works
        const items = await testAdapter.fetch(config);

        expect(items).toHaveLength(1);
        expect(items[0].title).toBe('Test Article from New Source');
        expect(items[0].url).toBe('https://test-source.example/article-1');
        expect(items[0].content).toContain('newly added data source');
      });
    });

    describe('WHEN multiple new adapters are registered', () => {
      it('THEN all enabled adapters are returned', async () => {
        // Set up multiple configs
        mockConfigRepo = {
          findEnabled: vi.fn().mockResolvedValue([
            {
              id: 1,
              name: 'test-source',
              type: 'news',
              enabled: true,
              config: { url: 'https://test-source.example' },
              createdAt: new Date(),
            },
            {
              id: 2,
              name: 'another-source',
              type: 'github',
              enabled: true,
              config: { url: 'https://another.example' },
              createdAt: new Date(),
            },
          ]),
          findAll: vi.fn().mockResolvedValue([]),
        };
        registry = new SourceAdapterRegistry(mockConfigRepo);

        // Register multiple adapters
        registry.register(new TestAdapter());
        registry.register({
          name: 'another-source',
          type: 'github',
          fetch: vi.fn().mockResolvedValue([]),
        });

        const adapters = await registry.getEnabledAdapters();

        expect(adapters).toHaveLength(2);
        const names = adapters.map((a) => a.adapter.name);
        expect(names).toContain('test-source');
        expect(names).toContain('another-source');
      });
    });

    describe('WHEN adapter is disabled in config', () => {
      it('THEN it is NOT returned by getEnabledAdapters()', async () => {
        // Config exists but is disabled
        mockConfigRepo = {
          findEnabled: vi.fn().mockResolvedValue([]), // no enabled configs
          findAll: vi.fn().mockResolvedValue([
            {
              id: 1,
              name: 'test-source',
              type: 'news',
              enabled: false, // disabled
              config: { url: 'https://test-source.example' },
              createdAt: new Date(),
            },
          ]),
        };
        registry = new SourceAdapterRegistry(mockConfigRepo);

        registry.register(new TestAdapter());

        const adapters = await registry.getEnabledAdapters();

        expect(adapters).toHaveLength(0);
      });
    });
  });

  describe('Verification: No code changes required to existing services', () => {
    it('SourceAdapterRegistry works with any SourceAdapter implementation', async () => {
      // This test demonstrates that the registry doesn't care about
      // the specific adapter implementation - only that it implements
      // the SourceAdapter interface

      const customAdapter: SourceAdapter = {
        name: 'custom-source',
        type: 'news',
        fetch: async () => [
          {
            title: 'Custom Item',
            url: 'https://custom.example/1',
            content: 'Content',
            metadata: {},
          },
        ],
      };

      mockConfigRepo = {
        findEnabled: vi.fn().mockResolvedValue([
          {
            id: 1,
            name: 'custom-source',
            type: 'news',
            enabled: true,
            config: {},
            createdAt: new Date(),
          },
        ]),
        findAll: vi.fn().mockResolvedValue([]),
      };
      registry = new SourceAdapterRegistry(mockConfigRepo);
      registry.register(customAdapter);

      const adapters = await registry.getEnabledAdapters();
      expect(adapters).toHaveLength(1);

      // Verify the custom adapter works
      const items = await adapters[0].adapter.fetch(adapters[0].config);
      expect(items[0].title).toBe('Custom Item');
    });
  });
});
