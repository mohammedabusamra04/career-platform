import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

export default defineConfig({
  root: __dirname,
  plugins: [react()],
  resolve: {
    alias: {
      '@shared': path.resolve(repoRoot, 'src', 'shared'),
      '@taxonomy': path.resolve(repoRoot, 'src', 'modules', 'preferences'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000',
      '/go': 'http://localhost:3000',
    },
  },
  build: {
    outDir: path.resolve(repoRoot, 'dist', 'web'),
    emptyOutDir: true,
  },
});

