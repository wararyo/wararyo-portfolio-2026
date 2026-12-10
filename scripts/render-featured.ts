// Featured のレンダリング画像を、WebGL で描いた絵から書き出す（2026-12-11）。
//
//   npm run render:featured                        http://localhost:4321/ の開発サーバーから書き出す
//   npm run render:featured -- --url <URL>         開発サーバーの URL を指定する
//   npm run render:featured -- --size 1382         画像の大きさ（画素。既定は 1382 = 691px × 画素の比 2）
//   npm run render:featured -- --only mamejog      書き出す作品を絞る（カンマ区切り）
//
// 先に `npm run dev` で開発サーバーを動かしておく（本物のコンテンツで書き出すなら CONTENT_DIR も指定する）。
// 開発サーバーでだけ使える書き出しの関数（start-featured.ts の window.__featuredCapture）を、
// ブラウザー（Playwright の Chromium）から呼び、src/featured/<slug>/render.png に背景透過の PNG を書く。
// マウスの傾きはなし。書き出した画像は、featured.yaml の image に指定する。
// テスト用の作品（sample- で始まるもの）と、src/featured/ にない作品（Private の Featured）は書き出さない。

import { existsSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const args = process.argv.slice(2);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const baseUrl = option('--url') ?? 'http://localhost:4321/';
const size = Number(option('--size') ?? 1382);
const only = option('--only')?.split(',').map((s) => s.trim()).filter(Boolean);
if (!Number.isInteger(size) || size < 64 || size > 4096) throw new Error(`--size は 64〜4096 の整数にする（${size}）`);

const featuredRoot = resolve('src', 'featured');
const url = new URL(baseUrl);
// 導入を飛ばし、品質を固定する（ソフトウェアで描くと遅く、品質の判定で静止画に戻らないように）
url.searchParams.set('intro', '0');
url.searchParams.set('quality', 'high');

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (error) => console.error(`ページのエラー: ${error.message}`));
  await page.goto(url.href);
  const ids = await page.locator('[data-featured-model]').evaluateAll((cards) =>
    cards.map((card) => (card as HTMLElement).dataset.featured ?? ''),
  );
  const targets = ids.filter((id) => id && !id.startsWith('sample-') && (!only || only.includes(id)));
  if (targets.length === 0) console.warn('書き出す作品がない（3Dモデルのある Featured のカードが見つからない）');

  for (const id of targets) {
    const dir = join(featuredRoot, id);
    if (!existsSync(join(dir, 'featured.yaml'))) {
      console.warn(`${id}: src/featured/${id}/featured.yaml がないので飛ばす（Private の Featured など）`);
      continue;
    }
    const card = page.locator(`[data-featured="${id}"]`);
    await card.scrollIntoViewIfNeeded();
    await page.waitForFunction(
      (cardId) => {
        const element = document.querySelector<HTMLElement>(`[data-featured="${cardId}"]`);
        const state = element?.dataset.featuredWebgl;
        if (state === 'fallback') throw new Error(`${cardId}: WebGL で描けなかった`);
        const registry = (window as unknown as { __featuredCapture?: Record<string, unknown> }).__featuredCapture;
        return state === 'ready' && !!registry?.[cardId];
      },
      id,
      { timeout: 120_000 },
    );
    const dataUrl = await page.evaluate(
      ({ cardId, captureSize }) =>
        (window as unknown as { __featuredCapture: Record<string, (size: number) => string> }).__featuredCapture[cardId](captureSize),
      { cardId: id, captureSize: size },
    );
    const png = Buffer.from(dataUrl.replace(/^data:image\/png;base64,/, ''), 'base64');
    const file = join(dir, 'render.png');
    writeFileSync(file, png);
    console.log(`${id}: src/featured/${id}/render.png（${size}×${size}、${Math.round(png.length / 1024)}KB）`);
  }
} finally {
  await browser.close();
}
