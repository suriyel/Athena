import { execSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

// ============================================================================
// Types
// ============================================================================

export interface ModuleTestResult {
  passed: boolean;
  testCount: number;
  exitCode: number;
}

export interface CrossImportResult {
  violations: string[];
}

export interface TestRunResult {
  exitCode: number;
  passed: number;
  failed: number;
  output: string;
}

export interface RunModuleTestsOptions {
  coverage?: boolean;
  excludePattern?: string;
}

// ============================================================================
// Errors
// ============================================================================

export class ModuleIsolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModuleIsolationError';
  }
}

export class TestExecutionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TestExecutionError';
  }
}

// ============================================================================
// Module boundaries
// ============================================================================

const VALID_MODULES = ['src/adapters/', 'src/services/', 'src/server/'];

const MODULE_DIRS = [
  'src/adapters/',
  'src/services/',
  'src/server/',
  'src/repositories/',
  'src/db/',
  'src/config/',
  'src/logger/',
];

// ============================================================================
// runModuleTests — spawns vitest scoped to a module directory
// ============================================================================

export async function runModuleTests(
  moduleDir: string,
  options: RunModuleTestsOptions = {},
): Promise<TestRunResult> {
  const args = ['npx', 'vitest', 'run', moduleDir];

  if (options.coverage) {
    args.push('--coverage');
  }

  if (options.excludePattern) {
    args.push(`--exclude`, `**/${options.excludePattern}/**`);
  }

  const cmd = args.join(' ');

  try {
    const output = execSync(cmd, {
      cwd: path.resolve(__dirname, '..', '..'),
      encoding: 'utf-8',
      timeout: 120_000,
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const { passed, failed } = parseVitestOutput(output);
    return { exitCode: 0, passed, failed, output };
  } catch (err: any) {
    if (err.code === 'ENOENT') {
      throw new TestExecutionError('vitest not found');
    }

    const output = (err.stdout ?? '') + (err.stderr ?? '');

    // Check if vitest actually ran but tests failed
    if (output.includes('Tests') || output.includes('FAIL')) {
      const { passed, failed } = parseVitestOutput(output);
      return { exitCode: err.status ?? 1, passed, failed, output };
    }

    throw new TestExecutionError(
      err.message?.includes('vitest') ? 'vitest not found' : err.message,
    );
  }
}

function parseVitestOutput(output: string): { passed: number; failed: number } {
  // Match "Tests  N failed | M passed" or "Tests  M passed"
  const testsMatch = output.match(/Tests\s+(?:(\d+)\s+failed\s*\|\s*)?(\d+)\s+passed/);
  if (testsMatch) {
    return {
      failed: parseInt(testsMatch[1] || '0', 10),
      passed: parseInt(testsMatch[2], 10),
    };
  }

  // Fallback: check for "no tests" or zero tests
  if (output.includes('no tests') || output.includes('0 passed')) {
    return { passed: 0, failed: 0 };
  }

  return { passed: 0, failed: 0 };
}

// ============================================================================
// checkNoUnmockedCrossImports — static analysis of test file imports
// ============================================================================

export function checkNoUnmockedCrossImports(
  testFile: string,
  moduleDir: string,
): CrossImportResult {
  const content = fs.readFileSync(testFile, 'utf-8');
  const violations: string[] = [];

  // Normalize moduleDir to consistent format (e.g., "src/adapters/")
  const normalizedModuleDir = moduleDir.replace(/\/$/, '');

  // Extract all import statements
  const importRegex = /^import\s+(?!type\s).*from\s+['"]([^'"]+)['"]/gm;
  const typeImportRegex = /^import\s+type\s/;

  // Extract vi.mock calls
  const mockRegex = /vi\.mock\(['"]([^'"]+)['"]/g;
  const mockedModules = new Set<string>();
  let mockMatch;
  while ((mockMatch = mockRegex.exec(content)) !== null) {
    mockedModules.add(mockMatch[1]);
  }

  // Process each line to check imports
  const lines = content.split('\n');
  for (const line of lines) {
    const trimmed = line.trim();

    // Skip type-only imports
    if (typeImportRegex.test(trimmed)) continue;

    // Check for value imports
    const importMatch = trimmed.match(/^import\s+.*from\s+['"]([^'"]+)['"]/);
    if (!importMatch) continue;

    const importPath = importMatch[1];

    // Skip node_modules / external packages
    if (!importPath.startsWith('.') && !importPath.startsWith('/')) continue;

    // Skip vitest imports
    if (importPath === 'vitest') continue;

    // Resolve the import path relative to the test file
    const testFileDir = path.dirname(testFile);
    const resolvedImport = path.resolve(testFileDir, importPath);
    const projectRoot = path.resolve(__dirname, '..', '..');
    const relativeImport = path.relative(projectRoot, resolvedImport).replace(/\\/g, '/');

    // Check if import is from a different module
    if (isCrossModule(relativeImport, normalizedModuleDir)) {
      // Check if it's mocked
      if (!mockedModules.has(importPath)) {
        violations.push(relativeImport);
      }
    }
  }

  return { violations };
}

function isCrossModule(importPath: string, moduleDir: string): boolean {
  const normalizedModule = moduleDir.replace(/\/$/, '');

  // Check if the import is within the same module
  if (importPath.startsWith(normalizedModule + '/') || importPath.startsWith(normalizedModule + '.')) {
    return false;
  }

  // Check if the import targets another known module
  for (const dir of MODULE_DIRS) {
    const normalized = dir.replace(/\/$/, '');
    if (importPath.startsWith(normalized + '/') || importPath.startsWith(normalized + '.')) {
      return true;
    }
  }

  return false;
}

// ============================================================================
// verifyModuleIsolation — orchestrator
// ============================================================================

interface VerifyDeps {
  runTests: (moduleDir: string, options?: RunModuleTestsOptions) => Promise<TestRunResult>;
  checkImports: (testFile: string, moduleDir: string) => CrossImportResult;
  globTestFiles?: (moduleDir: string) => string[];
}

function defaultGlobTestFiles(moduleDir: string): string[] {
  const projectRoot = path.resolve(__dirname, '..', '..');
  const fullDir = path.resolve(projectRoot, moduleDir);

  if (!fs.existsSync(fullDir)) return [];

  const files: string[] = [];
  const scan = (dir: string) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isFile() && entry.name.endsWith('.test.ts')) {
        files.push(fullPath);
      } else if (entry.isDirectory()) {
        scan(fullPath);
      }
    }
  };
  scan(fullDir);
  return files;
}

export function createVerifyModuleIsolation(deps: VerifyDeps) {
  return async function verifyModuleIsolation(modulePath: string): Promise<ModuleTestResult> {
    // Step 1: Validate module path
    if (!VALID_MODULES.includes(modulePath)) {
      throw new ModuleIsolationError(`Invalid module path: ${modulePath}`);
    }

    // Step 2: Run tests scoped to this module
    const result = await deps.runTests(modulePath);

    if (result.exitCode !== 0) {
      throw new ModuleIsolationError(`${modulePath}: ${result.failed} test${result.failed === 1 ? '' : 's'} failed`);
    }

    if (result.passed === 0) {
      throw new ModuleIsolationError(`no test files found in ${modulePath}`);
    }

    // Step 3: Check for unmocked cross-module imports
    const globFn = deps.globTestFiles ?? defaultGlobTestFiles;
    const testFiles = globFn(modulePath);

    for (const testFile of testFiles) {
      const crossResult = deps.checkImports(testFile, modulePath);
      if (crossResult.violations.length > 0) {
        throw new ModuleIsolationError(
          `Unmocked cross-imports in ${path.basename(testFile)}: ${crossResult.violations.join(', ')}`,
        );
      }
    }

    // Step 4: Return success
    return { passed: true, testCount: result.passed, exitCode: 0 };
  };
}

// Default instance using real implementations
export async function verifyModuleIsolation(modulePath: string): Promise<ModuleTestResult> {
  const verify = createVerifyModuleIsolation({
    runTests: runModuleTests,
    checkImports: checkNoUnmockedCrossImports,
  });
  return verify(modulePath);
}
