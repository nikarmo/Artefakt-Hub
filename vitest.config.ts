import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts: the tests need neither the PWA nor the CSS plugins.
export default defineConfig({
  test: { include: ['tests/**/*.test.ts'] },
});
