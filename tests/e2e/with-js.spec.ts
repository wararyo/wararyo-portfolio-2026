import { expect, test, type Page } from '@playwright/test';

// JSが動くときの、Homeの部品（Archive、作品のモーダル、Contact、ロゴだけの場面）。fixtures の作品で確かめる

const visibleCardTitles = (page: Page) =>
  page.locator('[data-archive-list] [data-archive-item]:not([hidden]) .work-card__title').allTextContents();

const scrollTop = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

/** スクロールが止まるまで待つ（10フレーム続けて位置が変わらなければ止まったとみなす） */
const waitForScrollToSettle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let last = -1;
        let still = 0;
        const tick = () => {
          still = window.scrollY === last ? still + 1 : 0;
          last = window.scrollY;
          if (still >= 10) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );

/**
 * 背後のページのスクロール位置が、しばらく動かないこと。
 * 履歴を戻ってモーダルを閉じると、ブラウザは少し遅れて、戻り先のURLの # の要素へ（scroll-behavior: smooth で）動き出すことがある。
 * 閉じた直後の一度だけを見ると、動き出す前なので見逃す。そのため1秒の間、毎フレームの位置を見る
 */
const expectScrollToStay = async (page: Page, top: number) => {
  const seen = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const values = new Set<number>();
        const start = performance.now();
        const tick = () => {
          values.add(Math.round(window.scrollY));
          if (performance.now() - start < 1000) requestAnimationFrame(tick);
          else resolve([...values]);
        };
        requestAnimationFrame(tick);
      }),
  );
  expect(seen).toEqual([top]);
};

test.describe('Archive', () => {
  test('カテゴリーで絞り込み、URLに反映される', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-archive-filter="category"][data-value="game"]').click();
    await expect(page).toHaveURL(/\?category=game#archive$/);
    expect(await visibleCardTitles(page)).toEqual(['サンプルゲーム']);
    await expect(page.locator('[data-archive-filter="category"][data-value="game"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-archive-status]')).toHaveText('1件の作品を表示しています');
  });

  test('複数のカテゴリーを持つ作品は、どちらのカテゴリーでも出る', async ({ page }) => {
    await page.goto('/?category=music');
    expect(await visibleCardTitles(page)).toEqual(['サンプルゲーム']);
  });

  test('発表時期で絞り込む', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-archive-filter="period"][data-value="-2015"]').click();
    expect(await visibleCardTitles(page)).toEqual(['サンプルその他']);
  });

  test('作品名・タグで検索する（カタカナとひらがな、全角と半角を区別しない）', async ({ page }) => {
    await page.goto('/');
    const search = page.locator('[data-archive-search]');
    await search.fill('げーむ');
    await expect.poll(() => visibleCardTitles(page)).toEqual(['サンプルゲーム']);
    await search.fill('ＲＵＳＴ');
    await expect.poll(() => visibleCardTitles(page)).toEqual(['サンプルアプリ']);
    await expect(page).toHaveURL(/q=%EF%BC%B2|q=RUST|q=/);
  });

  test('該当がなければ案内を出し、条件を外せる', async ({ page }) => {
    await page.goto('/?category=app&period=-2015');
    await expect(page.locator('[data-archive-empty]')).toBeVisible();
    await page.locator('[data-archive-reset]').click();
    await expect(page.locator('[data-archive-empty]')).toBeHidden();
    expect((await visibleCardTitles(page)).length).toBe(4);
  });

  test('並び替え: スイッチのどこを押しても、新しい順と古い順が入れ替わる', async ({ page }) => {
    await page.goto('/');
    const toggle = page.locator('[data-archive-sort-toggle]');
    // 選ばれている側（新しい順）を押しても、古い順に切り替わる
    await toggle.locator('[data-option="new"]').click();
    await expect(toggle).toHaveAttribute('data-sort', 'old');
    await expect(page).toHaveURL(/sort=old/);
    expect(await visibleCardTitles(page)).toEqual(['サンプルその他', 'サンプルゲーム', 'サンプルガジェット', 'サンプルアプリ']);
    await toggle.locator('[data-option="new"]').click();
    await expect(toggle).toHaveAttribute('data-sort', 'new');
    expect(await visibleCardTitles(page)).toEqual(['サンプルアプリ', 'サンプルガジェット', 'サンプルゲーム', 'サンプルその他']);
  });

  test('URLのクエリから状態を復元し、戻るボタンで一つ前の状態に戻る', async ({ page }) => {
    await page.goto('/?category=app&sort=old');
    await expect(page.locator('[data-archive-filter="category"][data-value="app"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-archive-sort-toggle]')).toHaveAttribute('data-sort', 'old');
    expect(await visibleCardTitles(page)).toEqual(['サンプルアプリ']);
    await page.locator('[data-archive-filter="category"][data-value="other"]').click();
    expect(await visibleCardTitles(page)).toEqual(['サンプルその他']);
    await page.goBack();
    expect(await visibleCardTitles(page)).toEqual(['サンプルアプリ']);
  });
});

test.describe('作品のモーダル', () => {
  const openGame = async (page: Page) => {
    await page.goto('/#archive');
    const link = page.locator('[data-archive-list] a[href="/game/sample-music-game/"]');
    await link.click();
    const dialog = page.locator('[data-work-modal]');
    await expect(dialog).toBeVisible();
    return { link, dialog };
  };

  test('開くとURLとタイトルが作品のものになり、「戻る」で閉じると元に戻ってフォーカスがリンクへ戻る', async ({ page }) => {
    const { link, dialog } = await openGame(page);
    await expect(page).toHaveURL('/game/sample-music-game/');
    await expect(page).toHaveTitle('サンプルゲーム - wararyo');
    await expect(dialog.getByRole('heading', { level: 1 })).toHaveText('サンプルゲーム');
    await expect(dialog.locator('[data-work-modal-close]')).toBeFocused();
    await dialog.locator('[data-work-modal-close]').click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL('/#archive');
    await expect(page).toHaveTitle('wararyo');
    await expect(link).toBeFocused();
  });

  test('Escで閉じる', async ({ page }) => {
    const { dialog } = await openGame(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL('/#archive');
  });

  test('ブラウザの戻るで閉じ、進むでまた開く', async ({ page }) => {
    const { dialog } = await openGame(page);
    await page.goBack();
    await expect(dialog).toBeHidden();
    await page.goForward();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { level: 1 })).toHaveText('サンプルゲーム');
  });

  test('URLに # の付いた履歴へ戻って閉じても、背後のページは開く前の位置のまま', async ({ page }) => {
    // ヒーローの「作品を見る」で /#featured が履歴に積まれ、そこから Archive までスクロールして作品を開く
    await page.goto('/');
    await page.getByRole('link', { name: '作品を見る' }).click();
    await expect(page).toHaveURL('/#featured');
    await waitForScrollToSettle(page);
    await page.mouse.move(720, 480);
    await page.locator('#archive').scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 300);
    await waitForScrollToSettle(page);
    const beforeOpen = await scrollTop(page);
    const featuredTop = await page.locator('#featured').evaluate((el) => Math.round(el.getBoundingClientRect().top + window.scrollY));
    expect(beforeOpen - featuredTop).toBeGreaterThan(1000); // Featured へ動いたら見分けがつくほど離れている
    const dialog = page.locator('[data-work-modal]');
    await page.locator('[data-archive-list] a[href="/game/sample-music-game/"]').click();
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL('/#featured');
    await expectScrollToStay(page, beforeOpen);
  });

  test('開いている間は背後のページをスクロールさせない', async ({ page }) => {
    await openGame(page);
    await expect(page.locator('html')).toHaveClass(/is-modal-open/);
  });

  test('パネルの中ではなく、モーダル全体がスクロールする', async ({ page }) => {
    const { dialog } = await openGame(page);
    const scroll = await dialog.evaluate((el) => {
      const panel = el.querySelector<HTMLElement>('.work-modal__panel')!;
      return {
        dialogScrolls: el.scrollHeight > el.clientHeight,
        panelScrolls: panel.scrollHeight > panel.clientHeight,
      };
    });
    expect(scroll).toEqual({ dialogScrolls: true, panelScrolls: false });
  });

  test('パネルの外（上の余白）を押すと閉じる', async ({ page }) => {
    const { dialog } = await openGame(page);
    await page.mouse.click(400, 40);
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL('/#archive');
  });

  test('同じカテゴリの作品が全件並んでいるときは「もっと見る」を出さない', async ({ page }) => {
    await page.goto('/');
    await page.locator('#featured a[href="/product/sample-product/"]').first().click();
    const dialog = page.locator('[data-work-modal]');
    await expect(dialog.locator('.related .work-card').first()).toBeVisible();
    await expect(dialog.locator('.related a[data-archive-more]')).toHaveCount(0);
  });

  test('開いたまま再読み込みすると、単体のページになる', async ({ page }) => {
    await openGame(page);
    await page.reload();
    await expect(page.locator('[data-work-modal]')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('サンプルゲーム');
    await expect(page.getByRole('link', { name: 'トップへ' })).toBeVisible();
  });

  test('モーダルの中で別の作品へ移り、戻るで一つ前の作品に戻る', async ({ page }) => {
    await page.goto('/');
    await page.locator('#featured a[href="/product/sample-product/"]').first().click();
    const dialog = page.locator('[data-work-modal]');
    await expect(dialog.getByRole('heading', { level: 1 })).toHaveText('サンプルプロダクト');
    await dialog.locator('.related a[href="/product/sample-gadget/"]').click();
    await expect(dialog.getByRole('heading', { level: 1 })).toHaveText('サンプルガジェット');
    await expect(page).toHaveURL('/product/sample-gadget/');
    await page.goBack();
    await expect(dialog.getByRole('heading', { level: 1 })).toHaveText('サンプルプロダクト');
    await dialog.locator('[data-work-modal-close]').click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL('/');
  });

  test('キーボードだけで開いて閉じられる', async ({ page }) => {
    await page.goto('/#archive');
    const link = page.locator('[data-archive-list] a[href="/app/sample-app/"]');
    await link.focus();
    await page.keyboard.press('Enter');
    const dialog = page.locator('[data-work-modal]');
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(link).toBeFocused();
  });

  test('埋め込みのプレーヤーは最初から読み込み、音ありの許可がなければ自動では再生しない', async ({ page }) => {
    await page.goto('/game/sample-music-game/');
    const players = page.locator('.work iframe');
    await expect(players).toHaveCount(2); // メインの埋め込みと、本文の中の埋め込み
    await expect(players.first()).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/fixture0001?enablejsapi=1&start=30');

    await page.goto('/#archive');
    await page.locator('[data-archive-list] a[href="/game/sample-music-game/"]').click();
    const main = page.locator('[data-work-modal] [data-embed-main] iframe');
    await expect(main).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/fixture0001?enablejsapi=1&start=30');
  });

  test('自前で置く動画: メインの動画は自動では再生せず、ループの動画は操作ボタンを消して消音で再生する', async ({ page }) => {
    await page.goto('/#archive');
    await page.locator('[data-archive-list] a[href="/product/sample-gadget/"]').click();
    const main = page.locator('[data-work-modal] video[data-embed-main]');
    await expect(main).toHaveJSProperty('paused', true);
    // 再生を始めるまでは、ブラウザの操作ボタンの代わりに中央の再生ボタンを出す
    await expect(main).toHaveJSProperty('controls', false);
    const play = page.locator('[data-work-modal] [data-video-frame]:has(> video[data-embed-main]) > .video-play');
    await expect(play).toBeVisible();
    // 中央の印でなく、端を押しても再生が始まる（<video> と同じ）
    await play.click({ position: { x: 8, y: 8 } });
    await expect(play).toBeHidden();
    await expect(main).toHaveJSProperty('controls', true);
    await expect(main).toHaveJSProperty('paused', false);
    await expect(main).toBeFocused();
    const loop = page.locator('[data-work-modal] .work__body video[data-video="loop"]');
    await loop.scrollIntoViewIfNeeded();
    await expect(loop).toHaveJSProperty('muted', true);
    await expect(loop).toHaveJSProperty('paused', false);
    await expect(loop).toHaveJSProperty('controls', false);
  });

  test('自前で置く動画: 動きを減らす設定では、ループの動画も自動では再生せず操作ボタンを残す', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/product/sample-gadget/');
    const loop = page.locator('.work__body video[data-video="loop"]');
    await loop.scrollIntoViewIfNeeded();
    await expect(loop).toHaveJSProperty('controls', true);
    await page.waitForTimeout(300);
    await expect(loop).toHaveJSProperty('paused', true);
  });
});

test.describe('作品ページの目次', () => {
  test('1281px以上では本文の幅を800pxにして右に目次を出し、1280px以下では出さない', async ({ page }) => {
    await page.goto('/product/sample-product/');
    const toc = page.getByRole('navigation', { name: '目次' });
    await expect(toc).toBeVisible();
    await expect(toc.getByRole('link')).toHaveText(['見出し', '作り方', '部品を選ぶ', 'ふりかえり']);
    await expect(toc.getByRole('link', { name: '作り方' })).toHaveAttribute('href', '#作り方');
    expect((await page.locator('.work__main').boundingBox())?.width).toBe(800);
    await expect(toc).toHaveCSS('position', 'sticky');

    await page.setViewportSize({ width: 1280, height: 960 });
    await expect(toc).toBeHidden();
    expect((await page.locator('.work__main').boundingBox())?.width).toBeGreaterThan(800);
  });

  test('見出しが2つ未満の作品には、目次を出さない', async ({ page }) => {
    await page.goto('/product/sample-gadget/');
    await expect(page.getByRole('navigation', { name: '目次' })).toHaveCount(0);
  });

  test('モーダルの中では、URLを変えずに見出しへ移動し、閉じるとHomeへ戻る', async ({ page }) => {
    await page.goto('/#featured');
    await page.locator('#featured a[href="/product/sample-product/"]').first().click();
    const dialog = page.locator('[data-work-modal]');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('navigation', { name: '目次' }).getByRole('link', { name: 'ふりかえり' }).click();
    const heading = dialog.getByRole('heading', { name: 'ふりかえり' });
    await expect(heading).toBeInViewport();
    await expect(heading).toBeFocused();
    await expect(page).toHaveURL('/product/sample-product/');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL('/#featured');
  });
});

test.describe('Contact', () => {
  test('開くとURLとタイトルが変わり、Escで閉じると元に戻ってフォーカスがボタンへ戻る', async ({ page }) => {
    await page.goto('/');
    const homeTitle = await page.title();
    const button = page.locator('.hero [data-contact-open]');
    await button.click();
    const dialog = page.locator('[data-contact-dialog]');
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL('/contact/');
    await expect(page).toHaveTitle('お問い合わせ - wararyo');
    await expect(dialog.getByRole('link', { name: 'contact@wararyo.com' })).toHaveAttribute('href', 'mailto:contact@wararyo.com');
    await expect(dialog.locator('[data-dialog-close]')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL('/');
    await expect(page).toHaveTitle(homeTitle);
    await expect(button).toBeFocused();
  });

  test('URLに # の付いた履歴へ戻って閉じても、背後のページは開く前の位置のまま', async ({ page }) => {
    // 「作品を見る」で /#featured が履歴に積まれ、ヒーローまで戻ってから Contact を開く
    await page.goto('/');
    await page.getByRole('link', { name: '作品を見る' }).click();
    await expect(page).toHaveURL('/#featured');
    await waitForScrollToSettle(page);
    expect(await scrollTop(page)).toBeGreaterThan(0);
    await page.mouse.move(720, 480);
    await page.mouse.wheel(0, -5000);
    await waitForScrollToSettle(page);
    expect(await scrollTop(page)).toBe(0);
    const dialog = page.locator('[data-contact-dialog]');
    await page.locator('.hero [data-contact-open]').click();
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL('/#featured');
    await expectScrollToStay(page, 0);
  });

  test('「戻る」で閉じる', async ({ page }) => {
    await page.goto('/');
    await page.locator('.hero [data-contact-open]').click();
    const dialog = page.locator('[data-contact-dialog]');
    await dialog.locator('[data-dialog-close]').click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL('/');
  });

  test('ブラウザの戻るで閉じ、進むでまた開く', async ({ page }) => {
    await page.goto('/');
    await page.locator('.hero [data-contact-open]').click();
    const dialog = page.locator('[data-contact-dialog]');
    await expect(dialog).toBeVisible();
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL('/');
    await page.goForward();
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL('/contact/');
  });

  test('開いたまま再読み込みすると、単体のページになる', async ({ page }) => {
    await page.goto('/');
    await page.locator('.hero [data-contact-open]').click();
    await expect(page).toHaveURL('/contact/');
    await page.reload();
    await expect(page.locator('[data-contact-dialog]')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('お問い合わせ');
    await expect(page.getByRole('link', { name: 'トップへ' })).toHaveAttribute('href', '/');
  });
});

// 音（実装計画 Phase 5）。このプロジェクトは WebGL を切っているので、導入（イントロ画面）がなく、音も鳴らさない（差分整理D49）
test.describe('音', () => {
  test('WebGL が使えなければ、音のボタンを出さず、音楽も動かない', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.locator('[data-sound-toggle]')).toBeHidden();
    await expect(page.locator('html')).not.toHaveAttribute('data-music');
  });
});

test.describe('ヒーローのロゴだけの場面', () => {
  test('「戻る」で文字を隠し、Escで元に戻る', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-hero-logo-toggle]').click();
    await expect(page.locator('[data-hero-content]')).toBeHidden();
    await expect(page.locator('[data-hero-logo-only]')).toBeVisible();
    await expect(page.locator('[data-hero-stage-logo]')).toBeVisible();
    // ロゴの場面でも、導入でなければイントロ画面のボタンは出さない（WebGL がないので導入もない）
    await expect(page.locator('[data-hero-intro-screen]')).toBeHidden();
    // 画面下部のグラデーションも、ロゴと一緒に出る（差分整理D37）
    await expect(page.locator('[data-backdrop-intro-glow]')).toHaveCSS('opacity', '1');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-hero-stage-logo]')).toBeHidden();
    await expect(page.locator('[data-hero-content]')).toBeVisible();
    await expect(page.locator('[data-hero-logo-toggle]')).toBeFocused();
    await expect(page.locator('[data-backdrop-intro-glow]')).toHaveCSS('opacity', '0');
  });
});
