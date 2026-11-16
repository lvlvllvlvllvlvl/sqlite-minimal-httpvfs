import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  root: 'examples',
  server: {
    port: 9000,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  optimizeDeps: {
    exclude: ['@sqlite.org/sqlite-wasm'],
  },
  build: {
    outDir: '../docs/examples',
    emptyOutDir: true,
  },
  resolve: {
    alias: {
      'sqlite-minimal-httpvfs': resolve(__dirname, 'src/index.ts'),
      '#XMLHttpRequest.cjs': resolve(__dirname, 'deps/XMLHttpRequest-stub.js'),
    },
  },
});
