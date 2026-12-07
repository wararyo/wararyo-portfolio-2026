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
    // 埋め込みは押すまで読み込まない。JSなしでは外部のページへのリンクになる
    await expect(page.locator('iframe')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'SoundCloudで聴く' })).toBeVisible();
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
