// @ts-nocheck
import { describe, it, expect } from 'vitest';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

// [no integration test] — pure infrastructure verification, no external I/O dependencies
// Security: N/A — internal build toolchain verification

const ROOT = resolve(import.meta.dirname, '..');

describe('Project Skeleton', () => {
  // [unit] — happy path: VS-1 — TypeScript compiles without errors
  it('should compile TypeScript with tsc --noEmit without errors', () => {
    // Given: a valid tsconfig.json and TypeScript source files
    // When: running tsc --noEmit
    const result = execSync('npx tsc --noEmit', {
      cwd: ROOT,
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    // Then: exit code is 0, no output (success)
    expect(result.trim()).toBe('');
  });

  // [unit] — happy path: VS-1 — npm run build produces dist/
  it('should produce dist/index.js after npm run build', () => {
    // Given: the project has a valid tsconfig.json with outDir: "dist"
    // When: running npm run build
    execSync('npm run build', {
      cwd: ROOT,
      encoding: 'utf-8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    // Then: dist/index.js exists
    const distIndexPath = resolve(ROOT, 'dist', 'index.js');
    expect(existsSync(distIndexPath)).toBe(true);
  });

  // [unit] — happy path: VS-3 — all required directories exist
  it('should have all 6 required src subdirectories', () => {
    const requiredDirs = [
      'server',
      'services',
      'repositories',
      'adapters',
      'config',
      'types',
    ];

    for (const dir of requiredDirs) {
      const dirPath = resolve(ROOT, 'src', dir);
      expect(existsSync(dirPath), `src/${dir}/ should exist`).toBe(true);
    }
  });

  // [unit] — boundary: VS-3 — each directory is truly a directory, not a file
  it('should have src subdirectories as actual directories not files', () => {
    const requiredDirs = ['server', 'services', 'repositories', 'adapters', 'config', 'types'];

    for (const dir of requiredDirs) {
      const dirPath = resolve(ROOT, 'src', dir);
      const stat = statSync(dirPath);
      expect(stat.isDirectory(), `src/${dir}/ should be a directory`).toBe(true);
    }
  });

  // [unit] — boundary: tsconfig targets ES2022 module system
  it('should target ESNext module and ES2022 in tsconfig', () => {
    const tsconfigPath = resolve(ROOT, 'tsconfig.json');
    const tsconfig = JSON.parse(readFileSync(tsconfigPath, 'utf-8'));
    expect(tsconfig.compilerOptions.module).toBe('ESNext');
    expect(tsconfig.compilerOptions.target).toBe('ES2022');
    expect(tsconfig.compilerOptions.outDir).toBe('dist');
    expect(tsconfig.compilerOptions.rootDir).toBe('src');
  });

  // [unit] — error: tsconfig.json must have strict mode enabled
  it('should have strict mode enabled in tsconfig', () => {
    const tsconfigPath = resolve(ROOT, 'tsconfig.json');
    const tsconfig = JSON.parse(readFileSync(tsconfigPath, 'utf-8'));
    expect(tsconfig.compilerOptions.strict).toBe(true);
  });

  // [integration] feature #1 — real test: Node.js runtime and npm toolchain are functional
  it('should have a working Node.js runtime with correct version', () => {
    const nodeVersion = execSync('node -v', { cwd: ROOT, encoding: 'utf-8' }).trim();
    const majorVersion = parseInt(nodeVersion.replace('v', '').split('.')[0], 10);
    expect(majorVersion).toBeGreaterThanOrEqual(20);
  });

  // [unit] — boundary: package.json has correct entry point and scripts
  it('should have correct package.json configuration', () => {
    const pkgPath = resolve(ROOT, 'package.json');
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf-8'));
    expect(pkg.main).toBe('dist/index.js');
    expect(pkg.scripts.build).toBe('tsc');
    expect(pkg.scripts.test).toBe('vitest run');
    expect(pkg.type).toBe('module');
  });
});
