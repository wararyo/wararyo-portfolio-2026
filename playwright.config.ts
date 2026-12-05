import { defineConfig, devices } from '@playwright/test';

// E2E テスト。ビルド済みの dist/public/（fixtures でビルドしたもの）を astro preview で配信して確かめる。
// 先に `npm run build:all` を実行しておく。
// 開発サーバー（既定で4321番）と取り違えないよう、別のポートを使う。
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4322',
  },
  projects: [
    {
      name: 'chromium-no-js',
      use: { ...devices['Desktop Chrome'], javaScriptEnabled: false },
    },
  ],
  webServer: {
    command: 'node node_modules/astro/bin/astro.mjs preview --port 4322',
    url: 'http://localhost:4322/',
    reuseExistingServer: !process.env.CI,
    env: { SITE_AUDIENCE: 'public' },
  },
});
