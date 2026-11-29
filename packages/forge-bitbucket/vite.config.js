import { defineConfig } from 'vite';

export default defineConfig({
  root: 'refresh-review',
  base: './',
  build: { outDir: '../static/refresh-review', emptyOutDir: true },
});
