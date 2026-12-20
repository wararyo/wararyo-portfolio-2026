import { expect, test } from '@playwright/test';

// fixtures の作品のうち、Public に載るもの（下書きと限定公開の作品は載らない）
const PUBLIC_WORKS: Record<string, string> = {
  '/product/sample-product/': 'サンプルプロダクト',
  '/product/sample-gadget/': 'サンプルガジェット',
  '/web/sample-web/': 'サンプルWebサイト',
  '/game/sample-music-game/': 'サンプルゲーム',
  '/app/sample-app/': 'サンプルアプリ',
  '/other/sample-other/': 'サンプルその他',
};

test.describe('JavaScriptなしで閲覧できる', () => {
  test('Homeから、Publicのすべての作品へリンクがある', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('自分でカタチにしています');
    // 導入（ロゴだけの場面）は JS と WebGL が使えるときだけ。JS がなければ最初から文字を見せる
    await expect(page.locator('html')).not.toHaveAttribute('data-intro');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // イントロ画面のボタンも出さない（音を鳴らせないため）
    await expect(page.getByRole('button', { name: '音ありで続行' })).toBeHidden();
    const hrefs = await page.locator('main a[href^="/"]').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    const workLinks = new Set(hrefs.filter((h): h is string => !!h && /^\/[a-z]+\/[a-z0-9-]+\/$/.test(h)));
    expect([...workLinks].sort()).toEqual(Object.keys(PUBLIC_WORKS).sort());
  });

  for (const [path, title] of Object.entries(PUBLIC_WORKS)) {
    test(`Homeからたどって作品ページを開ける: ${path}`, async ({ page }) => {
      await page.goto('/');
      await page.locator(`main a[href="${path}"]`).first().click();
      await expect(page).toHaveURL(path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
      await expect(page.getByRole('link', { name: 'トップへ' })).toHaveAttribute('href', '/');
    });
  }

  test('作品ページを直接開ける', async ({ page }) => {
    const res = await page.goto('/app/sample-app/');
    expect(res?.status()).toBe(200);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('サンプルアプリ');
    // 埋め込みのプレーヤーは、JSなしでもHTMLに入っている
    await expect(page.locator('.work iframe[title="SoundCloudのプレーヤー"]')).toHaveAttribute('src', /^https:\/\/w\.soundcloud\.com\/player\//);
  });

  test('自前で置く動画は、JSなしでも操作ボタンから再生でき、ファイルが配信されている', async ({ page, request }) => {
    await page.goto('/product/sample-gadget/');
    const main = page.locator('.work video[data-embed-main]');
    await expect(main).toHaveAttribute('src', /^\/_videos\/sample-gadget\/demo\.mp4\?v=/);
    await expect(main).toHaveAttribute('controls', '');
    await expect(main).toHaveAttribute('poster', /^\/_astro\/.+\.webp$/);
    // 中央の再生ボタンはJSがないと使えないので、隠したまま
    await expect(page.locator('.work .video-play')).toHaveCount(1); // ループの動画には付けない
    await expect(page.locator('.work .video-play').first()).toBeHidden();
    // ループの動画も、JSがなければ操作ボタンを残す（自動では再生しない）
    const loop = page.locator('.work__body video[data-video="loop"]');
    await expect(loop).toHaveAttribute('controls', '');
    await expect(loop).not.toHaveAttribute('autoplay');
    for (const video of [main, loop]) {
      const res = await request.get((await video.getAttribute('src'))!);
      expect(res.status()).toBe(200);
      expect(res.headers()['content-type']).toBe('video/mp4');
    }
  });

  test('下書きと限定公開の作品は開けない', async ({ page }) => {
    for (const path of ['/product/sample-draft/', '/product/sample-private/']) {
      const res = await page.goto(path);
      expect(res?.status()).toBe(404);
    }
  });

  test('存在しないページは404で、Homeへの導線がある', async ({ page }) => {
    const res = await page.goto('/no-such-page/');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('ページが見つかりません');
    await expect(page.getByRole('link', { name: 'トップへ' })).toHaveAttribute('href', '/');
  });

  test('お問い合わせの導線があり、単体のページへ移動する', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'お問い合わせ' }).first().click();
    await expect(page).toHaveURL('/contact/');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('お問い合わせ');
    await expect(page.getByRole('link', { name: 'contact@wararyo.com' })).toHaveAttribute('href', 'mailto:contact@wararyo.com');
    await expect(page.getByRole('link', { name: 'トップへ' })).toHaveAttribute('href', '/');
  });
});

// 区切りの記法（差分整理D42）。Featured のカードだけが区切りを使い、ほかの場所には漏らさない
test.describe('文章の区切りの記法', () => {
  test('Home と作品ページに、区切りの記号が出ない', async ({ page }) => {
    for (const path of ['/', '/product/sample-product/']) {
      await page.goto(path);
      expect(await page.locator('body').innerText()).not.toContain('|');
      expect(await page.locator('meta[name="description"]').getAttribute('content')).not.toContain('|');
    }
  });

  test('デスクトップでは、書いた改行の位置で改行する', async ({ page }) => {
    await page.goto('/');
    const paragraph = page.locator('[data-featured="sample-product"] .featured-card__description p').first();
    await expect(paragraph.locator('.phrase-br')).toHaveCount(1);
    const tops = await paragraph.locator('.phrase').evaluateAll((spans) => spans.map((s) => s.getBoundingClientRect().top));
    // 1行目の最後の文節（4つ目）と、2行目の最初の文節（5つ目）は別の行
    expect(tops[4]).toBeGreaterThan(tops[3]);
  });

  test('幅の狭いデスクトップでも、文節の途中で折り返さない', async ({ page }) => {
    await page.setViewportSize({ width: 1025, height: 800 });
    await page.goto('/');
    const card = page.locator('[data-featured="sample-product"]');
    // <br> は大きさを持たないので、toBeVisible ではなく display で確かめる
    await expect(card.locator('.phrase-br').first()).not.toHaveCSS('display', 'none');
    // 文節は inline-block なので、中で折り返すと高さが2行分になる。高さが文字の大きさの2倍より低ければ1行
    const ratios = await card.locator('.featured-card__summary .phrase, .featured-card__description .phrase').evaluateAll((spans) =>
      spans.map((s) => s.getBoundingClientRect().height / (parseFloat(getComputedStyle(s).fontSize) * 2)),
    );
    expect(ratios.length).toBeGreaterThan(0);
    for (const ratio of ratios) expect(ratio).toBeLessThan(1);
  });
});
