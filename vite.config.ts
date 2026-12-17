import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: process.env.GITHUB_ACTIONS === 'true' ? '/Tomato2048/' : '/',
  test: { environment: 'node', include: ['test/**/*.test.ts'] },
});
