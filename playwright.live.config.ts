// Smoke test of the deployed site (GitHub Pages). Run: npm run e2e:live (needs ./dados).
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/live',
  timeout: 120_000,
  use: { viewport: { width: 1400, height: 860 } },
});
