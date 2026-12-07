import { expect, test, type Page } from '@playwright/test';

// JSが動くときの、Homeの部品（Archive、作品のモーダル、Contact、ロゴだけの場面）。fixtures の作品で確かめる

const visibleCardTitles = (page: Page) =>
  page.locator('[data-archive-list] [data-archive-item]:not([hidden]) .work-card__title').allTextContents();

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

  test('埋め込みは押すまで読み込まず、押すと再生する', async ({ page }) => {
    await page.goto('/game/sample-music-game/');
    await expect(page.locator('iframe')).toHaveCount(0);
    await page.locator('.work .embed__fallback').first().click();
    await expect(page.locator('.work iframe')).toHaveAttribute('src', /youtube-nocookie\.com\/embed\/fixture0001/);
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

test.describe('ヒーローのロゴだけの場面', () => {
  test('「戻る」で文字を隠し、Escで元に戻る', async ({ page }) => {
    await page.goto('/');
    await page.locator('[data-hero-logo-toggle]').click();
    await expect(page.locator('[data-hero-content]')).toBeHidden();
    await expect(page.locator('[data-hero-logo-only]')).toBeVisible();
    await expect(page.locator('[data-hero-stage-logo]')).toBeVisible();
    // 画面下部のグラデーションも、ロゴと一緒に出る（差分整理D37）
    await expect(page.locator('[data-backdrop-intro-glow]')).toHaveCSS('opacity', '1');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-hero-stage-logo]')).toBeHidden();
    await expect(page.locator('[data-hero-content]')).toBeVisible();
    await expect(page.locator('[data-hero-logo-toggle]')).toBeFocused();
    await expect(page.locator('[data-backdrop-intro-glow]')).toHaveCSS('opacity', '0');
  });
});
