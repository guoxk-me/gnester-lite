import { defineConfig } from 'vitest/config';

export default defineConfig({
  // AI modified: ESM relative imports need no alias plugin or its TypeScript 5-only dependency.
  test: {
    globals: true,
    root: './',
    include: ['src/**/*.spec.ts', 'examples/**/*.spec.ts'],
  },
});
