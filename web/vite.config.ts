import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: here,
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: { '^/api/': 'http://127.0.0.1:8788' }
  },
  build: {
    outDir: path.resolve(here, '../dist/web'),
    emptyOutDir: true,
    // Three.js is the one heavy dependency in this single-page slice.
    chunkSizeWarningLimit: 1000
  }
});
