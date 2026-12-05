import { expect, test } from '@playwright/test';

// ヒーローの WebGL の契約テスト（実装計画3-5・3-6、コンセプト8.7）。
// SwiftShader で動かす。見た目や性能ではなく、切り替えと止める条件を確かめる。

const backdrop = '[data-backdrop]';
const canvas = '[data-backdrop] canvas.backdrop__canvas';

test.describe('ヒーローの WebGL', () => {
  test('初回の描画が済むと canvas に切り替わる', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'ready');
    await expect(page.locator(canvas)).toHaveCount(1);
    await expect(page.locator(canvas)).toHaveCSS('opacity', '1');
    // 静止画は初期の HTML に残っている（失敗したときに戻る先）
    await expect(page.locator('[data-backdrop] img')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('reduced-motion では始めない', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'fallback');
    await expect(page.locator(canvas)).toHaveCount(0);
    await expect(page.locator('[data-backdrop] img')).toBeVisible();
  });

  test('閲覧の途中で reduced-motion に変わったら、静止画へ戻る', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'ready');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'fallback');
    await expect(page.locator(canvas)).toHaveCount(0);
  });

  test('WebGL2 が使えなければ静止画のまま', async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
        if (type === 'webgl2') return null;
        return (original as (...args: unknown[]) => unknown).call(this, type, ...rest);
      } as typeof original;
    });
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'fallback');
    await expect(page.locator(canvas)).toHaveCount(0);
    await expect(page.locator('[data-backdrop] img')).toBeVisible();
  });

  test('context を失うと静止画へ戻る', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'ready');
    await page.evaluate(() => {
      const element = document.querySelector<HTMLCanvasElement>('[data-backdrop] canvas')!;
      element.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
    });
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'fallback');
    await expect(page.locator(canvas)).toHaveCount(0);
  });

  test('ヒーローが画面の外にある間は止まる', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'ready');
    await expect(page.locator(backdrop)).not.toHaveAttribute('data-webgl-paused', /./);
    await page.locator('#archive').scrollIntoViewIfNeeded();
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl-paused', /offscreen/);
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator(backdrop)).not.toHaveAttribute('data-webgl-paused', /./);
  });

  test('作品のモーダルを開いている間は止まる', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'ready');
    // ヒーローが見えたまま開くため、イベントだけを送る（モーダル自体の動きは with-js.spec.ts で確かめる）
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('work-modal:open')));
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl-paused', 'modal');
    await page.evaluate(() => document.dispatchEvent(new CustomEvent('work-modal:close')));
    await expect(page.locator(backdrop)).not.toHaveAttribute('data-webgl-paused', /./);
  });

  test('作品のモーダルが open と close のイベントを出す', async ({ page }) => {
    await page.goto('/#archive');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'ready');
    await page.locator('[data-archive-list] a[href="/game/sample-music-game/"]').click();
    await expect(page.locator('[data-work-modal]')).toBeVisible();
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl-paused', /modal/);
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-work-modal]')).toBeHidden();
    await expect(page.locator(backdrop)).not.toHaveAttribute('data-webgl-paused', /modal/);
  });

  test('ページを離れると解放する', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'ready');
    // BFCache に入らない形でページを離れたときと同じ処理を起こす
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
    await expect(page.locator(canvas)).toHaveCount(0);
  });
});
