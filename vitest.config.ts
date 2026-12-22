import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The templates folder contains test files of its own; only run skff's tests.
    include: ['test/**/*.test.ts'],
  },
});
