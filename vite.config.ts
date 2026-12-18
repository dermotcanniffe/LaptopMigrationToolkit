import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The Dashboard lives in src/ui and builds to dist/ui, which the Fastify server serves.
export default defineConfig({
  root: 'src/ui',
  base: './',
  plugins: [react()],
  build: { outDir: '../../dist/ui', emptyOutDir: true },
  server: { proxy: { '/api': 'http://127.0.0.1:3737' } },
});
