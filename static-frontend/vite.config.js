import { defineConfig } from 'vite';
// Set VITE_BASE_PATH to the exact repository subpath, e.g. /REPO/.
// No wildcard hosting or redirect assumptions are made.
const base = process.env.VITE_BASE_PATH || '/';
if (!base.startsWith('/') || !base.endsWith('/') || base.includes('..')) {
  throw new Error('VITE_BASE_PATH must be an exact absolute path ending in /.');
}
export default defineConfig({ base, build: { outDir: 'dist', emptyOutDir: true } });
