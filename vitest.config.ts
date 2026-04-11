import { defineConfig } from 'vitest/config';
import { config } from 'dotenv';

config(); // Load .env before tests run

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.spec.ts'],
    testTimeout: 120000, // 2 minutes for docker integration tests
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      reportsDirectory: 'coverage',
      include: ['src/**/*.ts'],
      exclude: [
        'src/**/*.test.ts',
        'src/**/*.spec.ts',
        'src/types/**',
        'src/index.ts',
        // Barrel exports — no logic to test
        'src/**/index.ts',
        // Type definitions only
        'src/**/types.ts',
        // Crawl utilities — not core business logic
        'src/crawl/**',
        // Module isolation verification scripts
        'src/module-isolation/**',
        // Database seed script
        'src/db/seed.ts',
      ],
      thresholds: {
        lines: 90,
        branches: 80,
      },
    },
  },
});
