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
      testMatch: /no-js.spec.ts/,
      use: { ...devices['Desktop Chrome'], javaScriptEnabled: false },
    },
    {
      // WebGL を切り、静止画の経路で確かめる（WebGL の有無で結果が変わらないように）
      name: 'chromium',
      testMatch: /with-js.spec.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 960 },
        launchOptions: { args: ['--disable-webgl', '--disable-webgl2'] },
      },
    },
    {
      // スマートフォンとタブレット（実装計画 Phase 4）。タッチで操作する。WebGL は切る
      name: 'chromium-mobile',
      testMatch: /mobile.spec.ts/,
      use: {
        ...devices['Pixel 7'],
        launchOptions: { args: ['--disable-webgl', '--disable-webgl2'] },
      },
    },
    {
      name: 'chromium-tablet',
      testMatch: /mobile.spec.ts/,
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 768, height: 1024 },
        hasTouch: true,
        launchOptions: { args: ['--disable-webgl', '--disable-webgl2'] },
      },
    },
    {
      // WebGL を SwiftShader（CPU で動く実装）で動かす。正しさの確認だけに使い、性能は見ない。
      // --disable-gpu は付けない（コンセプト13.2）
      name: 'chromium-webgl',
      testMatch: /(^|[\\/])webgl\.spec\.ts$/,
      // CPU で描くので、ほかのテストと並んで動くと準備に時間がかかることがある
      expect: { timeout: 15_000 },
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 960 },
        launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
      },
    },
    {
      // Featured の3Dモデル。ヒーローの WebGL のテストと同時に流すと、SwiftShader の処理を取り合って
      // 準備が間に合わないことがあったので、終わってから流す（2026-12-11）
      name: 'chromium-webgl-featured',
      testMatch: /featured-webgl\.spec\.ts$/,
      dependencies: ['chromium-webgl'],
      expect: { timeout: 15_000 },
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 960 },
        launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] },
      },
    },
    {
      // 音楽（実装計画 Phase 5）。導入（イントロ画面）は WebGL が使えるときだけなので、SwiftShader で動かす。
      // 曲の遷移は小節単位で待つので時間がかかる。SwiftShader を取り合わないよう、Featured の後に流す
      name: 'chromium-music',
      testMatch: /music\.spec\.ts$/,
      dependencies: ['chromium-webgl-featured'],
      expect: { timeout: 15_000 },
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 960 },
        launchOptions: {
          args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
        },
      },
    },
  ],
  webServer: {
    command: 'node node_modules/astro/bin/astro.mjs preview --port 4322',
    url: 'http://localhost:4322/',
    reuseExistingServer: !process.env.CI,
    env: { SITE_AUDIENCE: 'public' },
  },
});
