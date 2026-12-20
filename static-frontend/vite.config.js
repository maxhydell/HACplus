import { defineConfig } from 'vite';
import { resolve } from 'node:path';
// The Pages deployment is published at the repository root: /HACplus/.
const base = process.env.VITE_BASE_PATH || '/HACplus/';
if (!base.startsWith('/') || !base.endsWith('/') || base.includes('..')) {
  throw new Error('VITE_BASE_PATH must be an exact absolute path ending in /.');
}
export default defineConfig({
  base,
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: resolve(process.cwd(), 'index.html'),
        app: resolve(process.cwd(), 'app/index.html'),
        admin: resolve(process.cwd(), 'admin/index.html')
      }
    }
  }
});
