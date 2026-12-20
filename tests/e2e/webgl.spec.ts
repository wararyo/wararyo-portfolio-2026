import { expect, type Page, test } from '@playwright/test';

// ヒーローの WebGL の契約テスト（実装計画3-5・3-6、コンセプト8.7）。
// SwiftShader で動かす。見た目や性能ではなく、切り替えと止める条件を確かめる。

const backdrop = '[data-backdrop]';
const canvas = '[data-backdrop] canvas.backdrop__canvas';
/** 画面下部のグラデーションの DOM の層 */
const introGlow = '[data-backdrop-intro-glow]';

/**
 * requestAnimationFrame に渡る時刻を、1フレームあたり intervalMs ずつ進むように見せかける。
 * SwiftShader は CPU で描くので数 fps しか出ず、そのままでは品質の判定で静止画に戻ってしまう。
 * テストでは品質の判定の結果を決まったものにするため、フレームの間隔を固定する（実際の描画の速さは変わらない）。
 * 途中で間隔を変えるときは、window.__frameInterval に入れる（setFrameInterval）。
 */
const fakeFrameInterval = (page: Page, intervalMs: number) =>
  page.addInitScript((interval) => {
    const request = window.requestAnimationFrame.bind(window);
    let frameTime: number | null = null;
    let lastFrame = -1;
    window.requestAnimationFrame = (callback) =>
      request((now) => {
        // 同じフレームの中のコールバックには、同じ時刻を渡す
        if (frameTime === null) frameTime = now;
        else if (now !== lastFrame) frameTime += (window as unknown as { __frameInterval?: number }).__frameInterval ?? interval;
        lastFrame = now;
        callback(frameTime);
      });
  }, intervalMs);

/** 見せかけのフレームの間隔を途中で変える */
const setFrameInterval = (page: Page, intervalMs: number) =>
  page.evaluate((interval) => {
    (window as unknown as { __frameInterval?: number }).__frameInterval = interval;
  }, intervalMs);

// SwiftShader は CPU で描くので、WebGL のテストどうしを同時に動かすと、時間で結果が変わる。このファイルは1つずつ順番に流す
test.describe.configure({ mode: 'default' });

// ほかのテストでは、60fps として扱う（品質は high のまま）
test.beforeEach(async ({ page }, testInfo) => {
  if (!testInfo.title.includes('品質')) await fakeFrameInterval(page, 1000 / 60);
});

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

  test('スマートフォンの縦長の画面でも準備でき、構図を静止画とそろえる', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'ready');
    const box = (await page.locator(canvas).boundingBox())!;
    expect(box.width).toBe(375);
    expect(box.height).toBe(812);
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

  test('背景のぼかしが最大の間は、ヒーローが画面の中にあっても止まる', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'ready');
    // ぼかしは 80lvh で最大になる。ヒーロー（高さは画面以上）はまだ画面に残っている
    // ぼかしの強さは時刻に合わせて目標へ追いつく。SwiftShader では数 fps しか出ないので、1フレームの見せかけの間隔を
    // 長くして、すぐに追いつかせる（品質の判定は3秒の中央値なので、この間だけでは変わらない）
    await setFrameInterval(page, 200);
    await page.evaluate(() => window.scrollTo(0, window.innerHeight * 0.9));
    await expect(page.locator(backdrop)).toHaveAttribute('data-blur', 'full');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl-paused', 'blurred');
    await setFrameInterval(page, 1000 / 60);
    await page.evaluate(() => window.scrollTo(0, window.innerHeight * 0.4));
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

// ヒーローの導入（実装計画 Phase 3 の H5、5-3）: ロゴだけの場面（イントロ画面）→ 群れの横断 → 文字の場面
test.describe('ヒーローの導入', () => {
  const html = 'html';
  const content = '[data-hero-content]';
  const stageLogo = '[data-hero-stage-logo]';
  const screen = '[data-hero-intro-screen]';
  const soundButton = '[data-intro-choice="sound"]';
  const silentButton = '[data-intro-choice="silent"]';
  const skipButton = '[data-intro-skip]';

  /** イントロ画面が開くのを待つ（WebGL の準備ができてから開く） */
  const waitForScreen = (page: Page) => expect(page.locator(html)).toHaveAttribute('data-intro-screen', 'open');

  test('イントロ画面で選ぶまで待ち、「音なしで続行」で群れが横切って文字の場面になる', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'pending');
    await expect(page.locator(stageLogo)).toBeVisible();
    // 導入の間は、文字とボタンにフォーカスや読み上げが届かない
    expect(await page.locator(content).evaluate((element) => (element as HTMLElement).inert)).toBe(true);
    // ロゴの読み上げの名前は、ロゴの場面の大きなロゴに残る（文字の側の小さいロゴは inert で読み上げから外れる。
    // Playwright のロールの検索は inert を考えないので、場面のロゴの中で数える）
    await expect(page.locator(stageLogo).getByRole('img', { name: 'wararyo' })).toHaveCount(1);

    await waitForScreen(page);
    await expect(page.locator(soundButton)).toBeVisible();
    await expect(page.locator(silentButton)).toBeVisible();
    // フォーカスが「音ありで続行」に当たった状態で開く（差分整理2.1）
    await expect(page.locator(soundButton)).toBeFocused();
    // イントロを見たことがなければ、スキップは出さない
    await expect(page.locator(skipButton)).toBeHidden();
    // 選ぶまでは、時間が経っても文字の場面にしない（JS が動かなかったときの仕組みで文字が出ないこと）
    await page.waitForTimeout(2000);
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'pending');
    await expect(page.locator(content)).toHaveCSS('opacity', '0');

    await page.locator(silentButton).click();
    await expect(page.locator(html)).not.toHaveAttribute('data-intro-screen');
    await expect(page.locator(screen)).toBeHidden();
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done', { timeout: 30_000 });
    await expect(page.locator(content)).toHaveCSS('opacity', '1');
    await expect(page.locator(stageLogo)).toBeHidden();
    expect(await page.locator(content).evaluate((element) => (element as HTMLElement).inert)).toBe(false);
    await expect(page.getByRole('img', { name: 'wararyo' })).toHaveCount(1);
  });

  test('選んだら記録し、次からはスキップを出す。スキップではすぐに文字の場面になる', async ({ page }) => {
    await page.goto('/');
    await waitForScreen(page);
    await page.locator(silentButton).click();
    expect(await page.evaluate(() => localStorage.getItem('wararyo:intro-seen'))).toBe('1');

    await page.reload();
    await waitForScreen(page);
    await expect(page.locator(skipButton)).toBeVisible();
    await page.locator(skipButton).click();
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done');
    await expect(page.locator(content)).toHaveCSS('opacity', '1');
    // 横切る前に飛ばしたときは、ロゴを WebGL で描かない
    await expect(page.locator(html)).not.toHaveAttribute('data-hero-logo');
  });

  test('選んだことを知らせる。スキップは「音なし」と同じ扱いで、知らせない', async ({ page }) => {
    await page.addInitScript(() => {
      const record: unknown[] = [];
      (window as unknown as { __choices: unknown[] }).__choices = record;
      document.addEventListener('hero-intro:choose', (event) => record.push((event as CustomEvent).detail));
    });
    await page.goto('/');
    await waitForScreen(page);
    await page.locator(soundButton).click();
    expect(await page.evaluate(() => (window as unknown as { __choices: unknown[] }).__choices)).toEqual([{ sound: true }]);

    await page.reload();
    await waitForScreen(page);
    await page.locator(skipButton).click();
    expect(await page.evaluate(() => (window as unknown as { __choices: unknown[] }).__choices)).toEqual([]);
  });

  test('選ぶ前は、キーでは飛ばさず（ボタンの操作に使う）、スクロールで飛ばす', async ({ page }) => {
    await page.goto('/');
    await waitForScreen(page);
    await page.keyboard.press('Tab');
    await expect(page.locator(silentButton)).toBeFocused();
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'pending');
    await page.mouse.wheel(0, 200);
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done');
    // スクロールで飛ばしただけでは、イントロを見たことにしない
    expect(await page.evaluate(() => localStorage.getItem('wararyo:intro-seen'))).toBeNull();
  });

  test('「音なしで続行」の後は、キーを押すとすぐに文字の場面になる', async ({ page }) => {
    await page.goto('/');
    await waitForScreen(page);
    await page.locator(silentButton).click();
    await expect(page.locator(html)).toHaveAttribute('data-intro', /crossing|clearing/);
    await page.keyboard.press('Tab');
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done');
  });

  test('「音ありで続行」の後は、操作しても導入を飛ばさない', async ({ page }) => {
    await page.goto('/');
    await waitForScreen(page);
    await page.locator(soundButton).click();
    await page.keyboard.press('Tab');
    await page.mouse.click(10, 10);
    await page.mouse.wheel(0, 200);
    // 操作の後も、導入は続いている（飛ばしていれば、すぐに done になる）。
    // SwiftShader では横断に数秒かかるので、少し待っても横断の途中にいる
    await page.waitForTimeout(500);
    await expect(page.locator(html)).toHaveAttribute('data-intro', /crossing|clearing/);
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done', { timeout: 30_000 });
  });

  test('群れが横切る間はロゴを WebGL で描き、文字の場面になったら DOM のロゴに戻す', async ({ page }) => {
    await page.goto('/');
    await waitForScreen(page);
    await page.locator(silentButton).click();
    // 横切り始めてから、文字の場面へのフェードが終わるまで（1秒ほど）は WebGL で描く
    await expect(page.locator(html)).toHaveAttribute('data-hero-logo', 'webgl');
    await expect(page.locator(stageLogo).locator('svg')).toHaveCSS('opacity', '0');
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done', { timeout: 30_000 });
    await expect(page.locator(html)).not.toHaveAttribute('data-hero-logo');
    await expect(page.locator(stageLogo).locator('svg')).toHaveCSS('opacity', '1');
  });

  test('ロゴは WebGL で左から右へ現れ、選んでから群れが横切る', async ({ page }) => {
    // 導入の節目のイベントを、読み込みの最初から記録する
    await page.addInitScript(() => {
      const record: string[] = [];
      (window as unknown as { __heroEvents: string[] }).__heroEvents = record;
      // 節目ごとに、そのときの導入の状態も記録する
      for (const type of ['hero-intro:logo-revealed', 'hero-intro:crossing-start', 'hero-intro:crossing-peak', 'hero-intro:crossing-exit']) {
        document.addEventListener(type, () => record.push(`${type} (${document.documentElement.dataset.intro})`));
      }
    });
    await page.goto('/');
    // ロゴの場面の間、DOM のロゴは隠し（WebGL で描く）、読み上げの名前は残す
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'pending');
    await expect(page.locator(stageLogo).locator('svg')).toHaveCSS('opacity', '0');
    await expect(page.locator(stageLogo).getByRole('img', { name: 'wararyo' })).toHaveCount(1);

    // ロゴが現れ終わってから選ぶ
    await expect.poll(() => page.evaluate(() => (window as unknown as { __heroEvents: string[] }).__heroEvents), { timeout: 30_000 }).toEqual([
      'hero-intro:logo-revealed (pending)',
    ]);
    await page.locator(silentButton).click();
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done', { timeout: 30_000 });
    const events = await page.evaluate(() => (window as unknown as { __heroEvents: string[] }).__heroEvents);
    // 選んでから群れが横切り、最も覆ったところでロゴを消し始め（clearing）、
    // 群れが画面の上へ抜けるまでは文字の場面にしない
    expect(events).toEqual([
      'hero-intro:logo-revealed (pending)',
      'hero-intro:crossing-start (crossing)',
      'hero-intro:crossing-peak (crossing)',
      'hero-intro:crossing-exit (clearing)',
    ]);
  });

  test('ロゴを画像にできなければ、DOM のロゴを見せて導入を進める', async ({ page }) => {
    // SVG を画像にする処理（logo-plane.ts）だけを失敗させる
    await page.addInitScript(() => {
      const decode = HTMLImageElement.prototype.decode;
      HTMLImageElement.prototype.decode = function (this: HTMLImageElement) {
        if (this.src.startsWith('data:image/svg+xml')) return Promise.reject(new Error('test: decode failed'));
        return decode.call(this);
      };
    });
    await page.goto('/');
    await expect(page.locator(html)).toHaveAttribute('data-hero-logo', 'dom');
    await expect(page.locator(stageLogo).locator('svg')).toHaveCSS('opacity', '1');
    // 画面下部のグラデーションも DOM の層で見せ、文字の場面で消す（差分整理D37）
    await expect(page.locator(introGlow)).toHaveCSS('opacity', '1');
    await waitForScreen(page);
    await page.locator(silentButton).click();
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done', { timeout: 30_000 });
    await expect(page.locator(content)).toHaveCSS('opacity', '1');
    await expect(page.locator(introGlow)).toHaveCSS('opacity', '0');
  });

  test('WebGL の準備が遅すぎれば、イントロ画面を出さずに文字の場面になる', async ({ page }) => {
    // three を含むモジュールの読み込みを遅らせる
    await page.route('**/start-hero.*.js', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 7000));
      await route.continue();
    });
    await page.goto('/');
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'loading');
    await expect(page.locator(screen)).toBeHidden();
  });

  test('WebGL を始められなければ、すぐに文字の場面になる', async ({ page }) => {
    await page.route('**/start-hero.*.js', (route) => route.abort());
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'fallback');
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done');
    await expect(page.locator(screen)).toBeHidden();
  });
});

// 品質の自動の切り替え（実装計画3-6、コンセプト8.9）。段ごとの判定は単体テスト（quality.test.ts）で確かめる
test.describe('品質', () => {
  test('品質: 最低の段でも 20fps に届かなければ、静止画に戻して文字を見せる', async ({ page }) => {
    const logs: string[] = [];
    page.on('console', (message) => logs.push(`${message.type()}: ${message.text()}`));
    // 1フレーム 200ms（5fps）として扱う。SwiftShader は実際にも数 fps なので、測る区間（3.5 秒）を少ないフレームで済ませる
    test.setTimeout(90_000);
    await fakeFrameInterval(page, 200);
    await page.goto('/');
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'ready');
    // 品質は群れが横切り始めてから測るので、イントロ画面で選ぶ
    await expect(page.locator('html')).toHaveAttribute('data-intro-screen', 'open');
    await page.locator('[data-intro-choice="silent"]').click();
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl-quality', 'low', { timeout: 40_000 });
    await expect(page.locator(backdrop)).toHaveAttribute('data-webgl', 'fallback', { timeout: 40_000 });
    await expect(page.locator(canvas)).toHaveCount(0);
    await expect(page.locator('[data-backdrop] img.backdrop__still--default')).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-intro', 'done');
    await expect(page.locator('[data-hero-content]')).toHaveCSS('opacity', '1');
    // 失敗ではないので、エラーとしては出さない
    expect(logs.filter((log) => log.startsWith('error'))).toEqual([]);
  });
});
