import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    maxWorkers: 2,
    // A hosted Windows runner occasionally stalls for several seconds while it creates or opens a SQLite file, which a
    // test cannot interrupt, and the default 5 second limit then fails a test that is not broken. Tests that need more
    // than this say so themselves, and a test that hangs still fails.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    include: ['server/**/*.test.ts', 'src/**/*.test.ts'],
    exclude: [...configDefaults.exclude, '**/*.smoke.ts', '**/*.smoke.test.ts'],
  },
})