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
    await expect(page.locator('[data-backdrop] img.backdrop__still--default')).toHaveCount(1);
    expect(errors).toEqual([]);
  });

  test('reduced-motion では始めず、導入もせずに最初から文字を見せる', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'fallback');
    await expect(page.locator(canvas)).toHaveCount(0);
    await expect(page.locator('[data-backdrop] img.backdrop__still--default')).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-intro');
    await expect(page.locator('[data-hero-content]')).toHaveCSS('opacity', '1');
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
    await expect(page.locator('[data-backdrop] img.backdrop__still--default')).toBeVisible();
    await expect(page.locator('html')).not.toHaveAttribute('data-intro');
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

// ヒーローの導入（実装計画 Phase 3 の H5）: ロゴだけの場面 → 群れの横断 → 文字の場面
test.describe('ヒーローの導入', () => {
  const html = 'html';
  const content = '[data-hero-content]';
  const stageLogo = '[data-hero-stage-logo]';

  test('ロゴだけの場面から始まり、群れが横切ると文字の場面になる', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator(html)).toHaveAttribute('data-intro', /pending|crossing/);
    await expect(page.locator(stageLogo)).toBeVisible();
    // 導入の間は、文字とボタンにフォーカスや読み上げが届かない（状態と inert を同時に読む。
    // 並んで動くテストで WebGL の準備が遅れると、待ちすぎで先に文字の場面になることがあるため）
    const during = await page.locator(content).evaluate((element) => ({
      intro: document.documentElement.dataset.intro,
      inert: (element as HTMLElement).inert,
    }));
    expect(during.inert).toBe(during.intro !== 'done');
    await expect(page.getByRole('img', { name: 'wararyo' })).toHaveCount(1);

    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done');
    await expect(page.locator(content)).toHaveCSS('opacity', '1');
    await expect(page.locator(stageLogo)).toBeHidden();
    expect(await page.locator(content).evaluate((element) => (element as HTMLElement).inert)).toBe(false);
    await expect(page.getByRole('img', { name: 'wararyo' })).toHaveCount(1);
  });

  test('群れが横切る間はロゴを WebGL で描き、文字の場面になったら DOM のロゴに戻す', async ({ page }) => {
    await page.goto('/');
    // 横切り始めてから、文字の場面へのフェードが終わるまで（1秒ほど）は WebGL で描く
    await expect(page.locator(html)).toHaveAttribute('data-hero-logo', 'webgl');
    await expect(page.locator(stageLogo).locator('svg')).toHaveCSS('opacity', '0');
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done');
    await expect(page.locator(html)).not.toHaveAttribute('data-hero-logo');
    await expect(page.locator(stageLogo).locator('svg')).toHaveCSS('opacity', '1');
  });

  test('キーを押すと、すぐに文字の場面になる', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'pending');
    await page.keyboard.press('Tab');
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done');
    await expect(page.locator(content)).toHaveCSS('opacity', '1');
    // 横切る前に飛ばしたときは、ロゴを WebGL で描かない
    await expect(page.locator(html)).not.toHaveAttribute('data-hero-logo');
  });

  test('WebGL の準備が遅すぎれば、待たずに文字の場面になる', async ({ page }) => {
    // three を含むモジュールの読み込みを遅らせる
    await page.route('**/start-hero.*.js', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 7000));
      await route.continue();
    });
    await page.goto('/');
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'loading');
  });

  test('WebGL を始められなければ、すぐに文字の場面になる', async ({ page }) => {
    await page.route('**/start-hero.*.js', (route) => route.abort());
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'fallback');
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done');
  });
});
