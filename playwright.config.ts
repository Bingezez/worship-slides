import { defineConfig, devices } from '@playwright/test';

/**
 * E2E-тести: імпорт → сетліст → показ (розділ 16, етап 4).
 * Потрібні запущені сервіси: `pnpm dev:local` (або `pnpm services` + `pnpm dev`).
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: '.data/test-results',
  use: {
    baseURL: process.env.APP_URL ?? 'http://localhost:3000',
    locale: 'uk-UA',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } },
    },
  ],
});
