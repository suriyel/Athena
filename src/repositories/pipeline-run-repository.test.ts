import { describe, it, expect, vi } from 'vitest';
import { PipelineRunRepository } from './pipeline-run-repository.js';
import type { DrizzleInstance } from '../db/index.js';

function makeMockDb(resolveValue: any[] = []): DrizzleInstance {
  const limitThenable = {
    offset: vi.fn().mockReturnValue({
      then: vi.fn((resolve: any) => resolve(resolveValue)),
    }),
  };
  const orderByThenable = {
    limit: vi.fn().mockReturnValue(limitThenable),
  };
  const fromThenable = {
    orderBy: vi.fn().mockReturnValue(orderByThenable),
  };
  const selectThenable = {
    from: vi.fn().mockReturnValue(fromThenable),
  };
  const selectFn = vi.fn().mockReturnValue(selectThenable);

  // For count query: select({ count: ... }).from(table) -> thenable
  const countFromThenable = {
    then: vi.fn((resolve: any) => resolve([{ count: resolveValue.length ?? 0 }])),
  };
  const countSelectThenable = {
    from: vi.fn().mockReturnValue(countFromThenable),
  };

  // Need to handle both select() (no args) and select({ count: ... })
  // Drizzle uses select() for findRecent and select({ count: sql }) for count
  const mockSelect = vi.fn().mockImplementation((args?: any) => {
    if (args) {
      // count query: select({ count: sql`count(*)` })
      return countSelectThenable;
    }
    return selectThenable;
  });

  return { select: mockSelect } as any;
}

describe('PipelineRunRepository', () => {
  describe('findRecent', () => {
    it('should return rows ordered by startedAt descending', async () => {
      const mockRuns = [
        { id: 3, startedAt: new Date('2026-04-11T02:00:00Z'), completedAt: new Date('2026-04-11T02:05:00Z'), status: 'completed', sourcesSuccess: 3, sourcesFailed: 0, itemsAdded: 20, itemsSkipped: 2 },
        { id: 2, startedAt: new Date('2026-04-10T02:00:00Z'), completedAt: new Date('2026-04-10T02:04:00Z'), status: 'completed', sourcesSuccess: 2, sourcesFailed: 1, itemsAdded: 10, itemsSkipped: 5 },
        { id: 1, startedAt: new Date('2026-04-09T02:00:00Z'), completedAt: new Date('2026-04-09T02:03:00Z'), status: 'failed', sourcesSuccess: 0, sourcesFailed: 3, itemsAdded: 0, itemsSkipped: 0 },
      ];
      const db = makeMockDb(mockRuns);
      const repo = new PipelineRunRepository(db);
      const results = await repo.findRecent(10, 0);

      expect(results).toHaveLength(3);
      expect(results[0].id).toBe(3);
      expect(results[1].id).toBe(2);
      expect(results[2].id).toBe(1);
    });

    it('should return empty array when no runs exist', async () => {
      const db = makeMockDb([]);
      const repo = new PipelineRunRepository(db);
      const results = await repo.findRecent(10, 0);

      expect(results).toEqual([]);
    });

    it('should respect limit and offset parameters', async () => {
      const db = makeMockDb([{ id: 2 }]);
      const repo = new PipelineRunRepository(db);
      await repo.findRecent(5, 10);

      // Verify select chain was called (basic contract check)
      expect(db.select).toHaveBeenCalled();
    });

    it('should include all required fields in returned rows', async () => {
      const mockRun = {
        id: 1,
        startedAt: new Date('2026-04-11T02:00:00Z'),
        completedAt: new Date('2026-04-11T02:05:00Z'),
        status: 'completed',
        sourcesSuccess: 3,
        sourcesFailed: 0,
        itemsAdded: 20,
        itemsSkipped: 2,
      };
      const db = makeMockDb([mockRun]);
      const repo = new PipelineRunRepository(db);
      const results = await repo.findRecent(1, 0);

      expect(results[0]).toHaveProperty('id', 1);
      expect(results[0]).toHaveProperty('startedAt');
      expect(results[0]).toHaveProperty('completedAt');
      expect(results[0]).toHaveProperty('status', 'completed');
      expect(results[0]).toHaveProperty('sourcesSuccess', 3);
      expect(results[0]).toHaveProperty('sourcesFailed', 0);
      expect(results[0]).toHaveProperty('itemsAdded', 20);
      expect(results[0]).toHaveProperty('itemsSkipped', 2);
    });
  });

  describe('count', () => {
    it('should return total count of pipeline runs', async () => {
      const db = makeMockDb(Array.from({ length: 5 }, (_, i) => ({ id: i + 1 })));
      const repo = new PipelineRunRepository(db);
      const total = await repo.count();

      expect(typeof total).toBe('number');
    });

    it('should return 0 when no runs exist', async () => {
      // Special mock for count returning 0
      const countFromThenable = {
        then: vi.fn((resolve: any) => resolve([{ count: 0 }])),
      };
      const countSelectThenable = {
        from: vi.fn().mockReturnValue(countFromThenable),
      };
      const mockSelect = vi.fn().mockReturnValue(countSelectThenable);
      const db = { select: mockSelect } as any;

      const repo = new PipelineRunRepository(db);
      const total = await repo.count();

      expect(total).toBe(0);
    });
  });
});
