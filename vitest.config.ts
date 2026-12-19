import { defineConfig } from 'vitest/config';

// Tests for the money, weight and sale maths: npm test
export default defineConfig({
  test: { include: ['src/**/*.test.ts'], setupFiles: ['src/test/setup.ts'] },
});
