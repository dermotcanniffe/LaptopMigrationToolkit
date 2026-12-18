import { defineConfig } from 'vitest/config';
export default defineConfig({
  // UI tests (.tsx) opt in to jsdom with a per-file docblock; everything else runs under node.
  test: { include: ['test/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'] },
  esbuild: { jsx: 'automatic' },
});
