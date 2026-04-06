import { describe, it, expect, vi } from 'vitest';
import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

// SEC: N/A — internal verification utility with no user-facing input
// INTG: N/A — spawns local vitest CLI, no external services (DB, HTTP, API)
// Pure-function exemption: verification logic reads local files and spawns local CLI

// ============================================================================
// Types
// ============================================================================

interface ModuleTestResult {
  passed: boolean;
  testCount: number;
  exitCode: number;
}

interface CrossImportResult {
  violations: string[];
}

interface TestRunResult {
  exitCode: number;
  passed: number;
  failed: number;
  output: string;
}

// ============================================================================
// Import the functions under test (will fail until implemented)
// ============================================================================

import {
  verifyModuleIsolation,
  checkNoUnmockedCrossImports,
  runModuleTests,
} from '../module-isolation/verify.js';

// ============================================================================
// Helpers
// ============================================================================

const PROJECT_ROOT = path.resolve(__dirname, '..', '..');

/**
 * Counts .test.ts files in a directory (non-recursive for top-level,
 * recursive for __tests__ subdirs).
 */
function countTestFiles(dir: string): number {
  const fullDir = path.resolve(PROJECT_ROOT, dir);
  let count = 0;
  const entries = fs.readdirSync(fullDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isFile() && entry.name.endsWith('.test.ts')) count++;
    if (entry.isDirectory()) {
      const subEntries = fs.readdirSync(path.join(fullDir, entry.name), { withFileTypes: true });
      for (const sub of subEntries) {
        if (sub.isFile() && sub.name.endsWith('.test.ts')) count++;
      }
    }
  }
  return count;
}

// ============================================================================
// T1: FUNC/happy — Adapters module tests run independently (AC-1)
// ============================================================================

describe('Module Independence (NFR-003)', () => {
  describe('T1: Adapters module isolation [integration]', () => {
    it('should run adapter tests independently without MCP server or pipeline', async () => {
      const result = await runModuleTests('src/adapters/');
      expect(result.exitCode).toBe(0);
      expect(result.passed).toBeGreaterThan(0);
      expect(result.failed).toBe(0);
    });

    it('should find adapter test files in the module directory', () => {
      const testCount = countTestFiles('src/adapters');
      expect(testCount).toBeGreaterThan(0);
    });
  });

  // ============================================================================
  // T2: FUNC/happy — Services module tests run independently (AC-2)
  // ============================================================================

  describe('T2: Services module isolation [integration]', () => {
    it('should run service tests independently with mocked repositories', async () => {
      // Only run non-integration tests (those that don't need DB)
      const result = await runModuleTests('src/services/', { excludePattern: '__tests__' });
      expect(result.exitCode).toBe(0);
      expect(result.passed).toBeGreaterThan(0);
      expect(result.failed).toBe(0);
    });

    it('should find service test files in the module directory', () => {
      const testCount = countTestFiles('src/services');
      expect(testCount).toBeGreaterThan(0);
    });
  });

  // ============================================================================
  // T3: FUNC/happy — Server module tests run independently (AC-3)
  // ============================================================================

  describe('T3: Server module isolation [integration]', () => {
    it('should run server tests independently with mocked services', async () => {
      const result = await runModuleTests('src/server/');
      expect(result.exitCode).toBe(0);
      expect(result.passed).toBeGreaterThan(0);
      expect(result.failed).toBe(0);
    });

    it('should find server test files in the module directory', () => {
      const testCount = countTestFiles('src/server');
      expect(testCount).toBeGreaterThan(0);
    });
  });

  // ============================================================================
  // T4: FUNC/isolation — Adapters have no unmocked cross-imports
  // ============================================================================

  describe('T4: Adapter cross-import isolation', () => {
    it('should have no unmocked cross-module imports in adapter test files', async () => {
      const testDir = path.resolve(PROJECT_ROOT, 'src/adapters');
      const testFiles = fs.readdirSync(testDir)
        .filter(f => f.endsWith('.test.ts'))
        .map(f => path.join(testDir, f));

      for (const testFile of testFiles) {
        const result = checkNoUnmockedCrossImports(testFile, 'src/adapters/');
        expect(result.violations, `Violations in ${path.basename(testFile)}`).toEqual([]);
      }
    });
  });

  // ============================================================================
  // T5: FUNC/isolation — Services have no unmocked cross-imports to server
  // ============================================================================

  describe('T5: Services cross-import isolation', () => {
    it('should have no unmocked cross-module imports in service test files', async () => {
      const testDir = path.resolve(PROJECT_ROOT, 'src/services');
      const testFiles = fs.readdirSync(testDir)
        .filter(f => f.endsWith('.test.ts'))
        .map(f => path.join(testDir, f));

      for (const testFile of testFiles) {
        const result = checkNoUnmockedCrossImports(testFile, 'src/services/');
        expect(result.violations, `Violations in ${path.basename(testFile)}`).toEqual([]);
      }
    });
  });

  // ============================================================================
  // T6: FUNC/isolation — Server has no unmocked cross-imports to adapters
  // ============================================================================

  describe('T6: Server cross-import isolation', () => {
    it('should have no unmocked cross-module imports in server test files', async () => {
      const testDir = path.resolve(PROJECT_ROOT, 'src/server');
      const testFiles = fs.readdirSync(testDir)
        .filter(f => f.endsWith('.test.ts'))
        .map(f => path.join(testDir, f));

      for (const testFile of testFiles) {
        const result = checkNoUnmockedCrossImports(testFile, 'src/server/');
        expect(result.violations, `Violations in ${path.basename(testFile)}`).toEqual([]);
      }
    });
  });

  // ============================================================================
  // T7: FUNC/error — Invalid module path raises error
  // ============================================================================

  describe('T7: Invalid module path', () => {
    it('should throw ModuleIsolationError for nonexistent module path', async () => {
      await expect(verifyModuleIsolation('src/nonexistent/')).rejects.toThrow(
        /Invalid module path/
      );
    });

    it('should throw ModuleIsolationError for empty string path', async () => {
      await expect(verifyModuleIsolation('')).rejects.toThrow(
        /Invalid module path/
      );
    });

    it('should reject paths outside the allowed module list', async () => {
      await expect(verifyModuleIsolation('src/config/')).rejects.toThrow(
        /Invalid module path/
      );
    });
  });

  // ============================================================================
  // T8: FUNC/error — Test failure in module raises error
  // ============================================================================

  describe('T8: Module test failure detection', () => {
    it('should throw ModuleIsolationError when a module has failing tests', async () => {
      // We test this by verifying the error handling path of verifyModuleIsolation
      // with a mocked runModuleTests that returns failures
      const mockRunModuleTests = vi.fn().mockResolvedValue({
        exitCode: 1,
        passed: 5,
        failed: 2,
        output: 'Some tests failed',
      });

      // Import and test the error handling directly
      const { createVerifyModuleIsolation } = await import('../module-isolation/verify.js');
      const verify = createVerifyModuleIsolation({
        runTests: mockRunModuleTests,
        checkImports: vi.fn(),
      });

      await expect(verify('src/adapters/')).rejects.toThrow(/2 tests? failed/);
    });
  });

  // ============================================================================
  // T9: BNDRY/empty — Module with no test files raises error
  // ============================================================================

  describe('T9: Empty module directory', () => {
    it('should throw ModuleIsolationError when module has no test files', async () => {
      const mockRunModuleTests = vi.fn().mockResolvedValue({
        exitCode: 0,
        passed: 0,
        failed: 0,
        output: 'No test files found',
      });

      const { createVerifyModuleIsolation } = await import('../module-isolation/verify.js');
      const verify = createVerifyModuleIsolation({
        runTests: mockRunModuleTests,
        checkImports: vi.fn().mockReturnValue({ violations: [] }),
      });

      await expect(verify('src/adapters/')).rejects.toThrow(/no test files/i);
    });
  });

  // ============================================================================
  // T10: BNDRY/edge — Single test file still validates
  // ============================================================================

  describe('T10: Single test file minimum', () => {
    it('should pass when module has exactly 1 test file that passes', async () => {
      const mockRunModuleTests = vi.fn().mockResolvedValue({
        exitCode: 0,
        passed: 1,
        failed: 0,
        output: '1 test passed',
      });

      const { createVerifyModuleIsolation } = await import('../module-isolation/verify.js');
      const verify = createVerifyModuleIsolation({
        runTests: mockRunModuleTests,
        checkImports: vi.fn().mockReturnValue({ violations: [] }),
        globTestFiles: vi.fn().mockReturnValue(['/fake/test.test.ts']),
      });

      const result = await verify('src/adapters/');
      expect(result.passed).toBe(true);
      expect(result.testCount).toBe(1);
      expect(result.exitCode).toBe(0);
    });
  });

  // ============================================================================
  // T11: FUNC/error — Unmocked cross-module import detected
  // ============================================================================

  describe('T11: Unmocked cross-module import detection', () => {
    it('should detect unmocked import from repositories in adapter test', () => {
      // Create a fake test file content with unmocked cross-module import
      const testContent = `
import { describe, it, expect } from 'vitest';
import { ContentRepository } from '../repositories/content-repository.js';

describe('some test', () => {
  it('does something', () => {
    const repo = new ContentRepository();
  });
});
`;
      const tmpFile = path.join(PROJECT_ROOT, 'src/__tests__/tmp-cross-import-test.ts');
      fs.writeFileSync(tmpFile, testContent);

      try {
        const result = checkNoUnmockedCrossImports(tmpFile, 'src/adapters/');
        expect(result.violations).toHaveLength(1);
        expect(result.violations[0]).toContain('repositories/content-repository');
      } finally {
        fs.unlinkSync(tmpFile);
      }
    });
  });

  // ============================================================================
  // T12: BNDRY/type-import — Type-only imports are allowed
  // ============================================================================

  describe('T12: Type-only imports allowed', () => {
    it('should not flag type-only imports as violations', () => {
      const testContent = `
import { describe, it, expect } from 'vitest';
import type { QueryService } from '../services/query-service.js';

describe('some test', () => {
  it('does something', () => {
    const mock: QueryService = {} as QueryService;
  });
});
`;
      const tmpFile = path.join(PROJECT_ROOT, 'src/__tests__/tmp-type-import-test.ts');
      fs.writeFileSync(tmpFile, testContent);

      try {
        const result = checkNoUnmockedCrossImports(tmpFile, 'src/server/');
        expect(result.violations).toEqual([]);
      } finally {
        fs.unlinkSync(tmpFile);
      }
    });
  });

  // ============================================================================
  // T13: FUNC/error — vitest not found
  // ============================================================================

  describe('T13: vitest not found error', () => {
    it('should throw TestExecutionError when vitest binary is not found', async () => {
      const mockRunModuleTests = vi.fn().mockRejectedValue(
        new Error('vitest not found')
      );

      const { createVerifyModuleIsolation } = await import('../module-isolation/verify.js');
      const verify = createVerifyModuleIsolation({
        runTests: mockRunModuleTests,
        checkImports: vi.fn(),
      });

      await expect(verify('src/adapters/')).rejects.toThrow(/vitest not found/);
    });
  });

  // ============================================================================
  // T14: FUNC/coverage — Coverage scoped to module only
  // ============================================================================

  describe('T14: Module-scoped coverage', () => {
    it('should run coverage scoped to adapters module only', async () => {
      const result = await runModuleTests('src/adapters/', { coverage: true });
      expect(result.exitCode).toBe(0);
      // Verify the output contains coverage data (not checking exact files,
      // just that coverage ran successfully)
      expect(result.output).toBeDefined();
      expect(result.passed).toBeGreaterThan(0);
    });
  });
});
