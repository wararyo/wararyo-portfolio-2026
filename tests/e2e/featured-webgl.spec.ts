import { expect, type Page, test } from '@playwright/test';

// Featured の3Dモデルの契約テスト（実装計画3-4、コンセプト8.12）。
// SwiftShader で動かす（playwright.config.ts の chromium-webgl）。見た目や性能ではなく、切り替えと止める条件を確かめる。
// fixtures の Public の Featured では、sample-product のカードに3Dモデルとレンダリング画像がある
// （src/featured/sample-product/featured.yaml）。sample-web のカードには、MameJog のモデルを preset: mamejog で付けている

const card = '[data-featured="sample-product"]';
const visual = `${card} [data-featured-visual]`;
const canvas = `${visual} canvas`;
const image = `${visual} img`;

/** requestAnimationFrame の時刻を 60fps として扱う（webgl.spec.ts と同じ。品質の判定で画像に戻らないように） */
const fakeFrameInterval = (page: Page, intervalMs: number) =>
  page.addInitScript((interval) => {
    const request = window.requestAnimationFrame.bind(window);
    let frameTime: number | null = null;
    let lastFrame = -1;
    window.requestAnimationFrame = (callback) =>
      request((now) => {
        if (frameTime === null) frameTime = now;
        else if (now !== lastFrame) frameTime += interval;
        lastFrame = now;
        callback(frameTime);
      });
  }, intervalMs);

/** ヒーローの導入を飛ばす（Featured は導入が終わってから読み込む）。イントロ画面で選ぶ前は、スクロールで飛ばせる */
async function skipIntro(page: Page) {
  const intro = await page.locator('html').getAttribute('data-intro');
  if (intro !== null && intro !== 'done') await page.evaluate(() => window.dispatchEvent(new Event('scroll')));
  await expect(page.locator('html')).not.toHaveAttribute('data-intro', /pending|crossing|clearing/);
}

// SwiftShader は CPU で描くので、1つずつ順番に流す
test.describe.configure({ mode: 'default' });

test.beforeEach(async ({ page }) => {
  await fakeFrameInterval(page, 1000 / 60);
});

test.describe('Featured の3Dモデル', () => {
  test('カードに近づくまでモデルを読み込まず、近づくと canvas に切り替わる', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const models: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('.glb')) models.push(request.url());
    });
    await page.goto('/');
    await skipIntro(page);
    await expect(page.locator('[data-backdrop]')).toHaveAttribute('data-webgl', 'ready');
    expect(await page.locator(card).getAttribute('data-featured-webgl')).toBeNull();
    expect(models).toEqual([]);

    await page.locator(card).scrollIntoViewIfNeeded();
    await expect(page.locator(card)).toHaveAttribute('data-featured-webgl', 'ready');
    await expect(page.locator(canvas)).toHaveCount(1);
    await expect(page.locator(canvas)).toHaveCSS('opacity', '1');
    await expect(page.locator(image)).toHaveCSS('opacity', '0');
    // canvas は __visual の箱を埋める
    const [box, canvasBox] = await Promise.all([page.locator(visual).boundingBox(), page.locator(canvas).boundingBox()]);
    expect(canvasBox).toEqual(box);
    // このカードのモデルを1回だけ読み込む（下の sample-web のカードも、近づけば読み込む）
    expect(models.filter((url) => url.includes('CapsuleChord2'))).toHaveLength(1);
    expect(errors).toEqual([]);
  });

  test('MameJog の作り込み（preset: mamejog）のシェーダーでも描ける', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const logs: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') logs.push(message.text());
    });
    const mamejog = '[data-featured="sample-web"]';
    await page.goto('/');
    await skipIntro(page);
    await page.locator(mamejog).scrollIntoViewIfNeeded();
    await expect(page.locator(mamejog)).toHaveAttribute('data-featured-webgl', 'ready');
    await expect(page.locator(`${mamejog} [data-featured-visual] canvas`)).toHaveCount(1);
    expect(errors).toEqual([]);
    expect(logs).toEqual([]);
  });

  test('モデルを読み込めなければ、画像のまま', async ({ page }) => {
    await page.route('**/*.glb', (route) => route.abort());
    await page.goto('/');
    await skipIntro(page);
    await page.locator(card).scrollIntoViewIfNeeded();
    await expect(page.locator(card)).toHaveAttribute('data-featured-webgl', 'fallback');
    await expect(page.locator(canvas)).toHaveCount(0);
    await expect(page.locator(image)).toHaveCSS('opacity', '1');
  });

  test('WebGL2 が使えなければ、画像のまま', async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (type === 'webgl2') return null;
        return (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof original;
    });
    await page.goto('/');
    await page.locator(card).scrollIntoViewIfNeeded();
    await expect(page.locator(card)).toHaveAttribute('data-featured-webgl', 'fallback');
    await expect(page.locator(canvas)).toHaveCount(0);
    await expect(page.locator(image)).toBeVisible();
  });

  test('reduced-motion では始めない', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await page.locator(card).scrollIntoViewIfNeeded();
    await expect(page.locator(card)).toHaveAttribute('data-featured-webgl', 'fallback');
    await expect(page.locator(canvas)).toHaveCount(0);
  });

  test('作品のモーダルを開いている間と、カードが画面の外にある間は止まる', async ({ page }) => {
    await page.goto('/');
    await skipIntro(page);
    await page.locator(card).scrollIntoViewIfNeeded();
    await expect(page.locator(card)).toHaveAttribute('data-featured-webgl', 'ready');
    await expect(page.locator(card)).not.toHaveAttribute('data-featured-webgl-paused', /./);

    await page.evaluate(() => document.dispatchEvent(new CustomEvent('work-modal:open')));
    await expect(page.locator(card)).toHaveAttribute('data-featured-webgl-paused', 'modal');
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('work-modal:close')));
    await expect(page.locator(card)).not.toHaveAttribute('data-featured-webgl-paused', /./);

    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator(card)).toHaveAttribute('data-featured-webgl-paused', /offscreen/);
  });

  test('context を失うと画像へ戻る', async ({ page }) => {
    await page.goto('/');
    await skipIntro(page);
    await page.locator(card).scrollIntoViewIfNeeded();
    await expect(page.locator(card)).toHaveAttribute('data-featured-webgl', 'ready');
    await page.locator(canvas).evaluate((element) => {
      (element as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
    });
    await expect(page.locator(card)).toHaveAttribute('data-featured-webgl', 'fallback');
    await expect(page.locator(canvas)).toHaveCount(0);
    await expect(page.locator(image)).toHaveCSS('opacity', '1');
  });

  test('ページを離れると解放する', async ({ page }) => {
    await page.goto('/');
    await skipIntro(page);
    await page.locator(card).scrollIntoViewIfNeeded();
    await expect(page.locator(card)).toHaveAttribute('data-featured-webgl', 'ready');
    // BFCache に入らない形でページを離れたときと同じ処理を起こす（BFCache に入るときは止めるだけ）
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
    await expect(page.locator(canvas)).toHaveCount(1);
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
    await expect(page.locator(canvas)).toHaveCount(0);
    // 失敗ではないので、画像に戻す印（fallback）は付けない
    await expect(page.locator(card)).toHaveAttribute('data-featured-webgl', 'ready');
  });
});

test.describe('タッチ', () => {
  test.use({ hasTouch: true });

  /** CDP でタッチを送る関数を作る（Playwright の touchscreen は tap しかないため）。触れている状態は CDP の接続ごとに持つので、1つの接続で送る */
  async function touchSender(page: Page) {
    const session = await page.context().newCDPSession(page);
    return (type: 'touchStart' | 'touchMove' | 'touchEnd', points: Array<{ x: number; y: number }>) =>
      session.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p, id) => ({ ...p, id })) });
  }

  /** canvas の中で触れたときに、ページのスクロールを止めたか（touchstart の既定の動作を止めたか）を記録する */
  const recordPrevented = (page: Page) =>
    page.evaluate(() => {
      const w = window as unknown as { __prevented: boolean[] };
      w.__prevented = [];
      window.addEventListener('touchstart', (event) => w.__prevented.push(event.defaultPrevented));
    });
  const prevented = (page: Page) => page.evaluate(() => (window as unknown as { __prevented: boolean[] }).__prevented);

  test('canvas の中央の円で触れたときだけ、スクロールを止める', async ({ page }) => {
    await page.goto('/');
    await skipIntro(page);
    await page.locator(card).scrollIntoViewIfNeeded();
    await expect(page.locator(card)).toHaveAttribute('data-featured-webgl', 'ready');
    await expect(page.locator(canvas)).toHaveCSS('pointer-events', 'auto');
    await recordPrevented(page);
    const box = (await page.locator(canvas).boundingBox())!;
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    const touch = await touchSender(page);

    // 中央で触れてドラッグし、離す
    await touch('touchStart', [center]);
    await touch('touchMove', [{ x: center.x + 40, y: center.y + 40 }]);
    await touch('touchEnd', []);
    // 円の外（canvas の角の近く）で触れる
    await touch('touchStart', [{ x: box.x + box.width * 0.08, y: box.y + box.height * 0.08 }]);
    await touch('touchEnd', []);

    expect(await prevented(page)).toEqual([true, false]);
  });
});

