import { defineConfig } from 'vitest/config';

// Database tests (security rules on a real Postgres): npm run test:db
export default defineConfig({
  test: {
    include: ['supabase/tests/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 120_000,
  },
});
