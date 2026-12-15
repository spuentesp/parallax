import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    name: '@parallax/web',
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    // `pnpm test` runs every package at once; a test that walks several screens takes under 1 s alone
    // but can pass the default 5 s when they all compete for the CPU.
    testTimeout: 20_000,
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'html'],
      thresholds: { lines: 60, functions: 60, branches: 60, statements: 60 },
    },
  },
});
