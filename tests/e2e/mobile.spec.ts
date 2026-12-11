import { expect, test, type Locator, type Page } from '@playwright/test';

// スマートフォンとタブレットの画面（実装計画 Phase 4）。タッチで操作する。WebGL は切り、静止画の経路で確かめる。
// プロジェクト: chromium-mobile（Pixel 7、412×915）、chromium-tablet（768×1024）。320×568・568×320 は、テストの中で画面の大きさを変える

const PAGES = ['/', '/contact/', '/404-does-not-exist/'];

/** ページに横のスクロールが出ていない */
const expectNoHorizontalOverflow = async (page: Page) => {
  const { scrollWidth, clientWidth } = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
};

/** 要素がすべて画面の左右の内側にある（縦はスクロールすれば届けばよい） */
const expectWithinViewportWidth = async (page: Page, locator: Locator) => {
  const box = (await locator.boundingBox())!;
  const width = page.viewportSize()!.width;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
};

/** 最初の作品ページのパス（Archive の最初のカードのリンク） */
const firstWorkPath = async (page: Page) => {
  await page.goto('/');
  return (await page.locator('[data-archive-list] .work-card__link').first().getAttribute('href'))!;
};

test.describe('横のスクロールが出ない', () => {
  for (const size of [null, { width: 320, height: 568 }, { width: 568, height: 320 }]) {
    test(`Home、作品ページ、Contact、404（${size ? `${size.width}×${size.height}` : '既定の大きさ'}）`, async ({ page }) => {
      if (size) await page.setViewportSize(size);
      const workPath = await firstWorkPath(page);
      for (const path of [...PAGES, workPath]) {
        await page.goto(path);
        await expectNoHorizontalOverflow(page);
      }
    });
  }
});

test.describe('主要な導線が画面の外に出ない', () => {
  for (const size of [
    { width: 320, height: 568 },
    { width: 568, height: 320 },
  ]) {
    test(`ヒーローのボタンに届き、押せる（${size.width}×${size.height}）`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      for (const name of ['作品を見る', 'お問い合わせ']) {
        const link = page.locator('[data-hero-content]').getByRole('link', { name });
        await link.scrollIntoViewIfNeeded();
        await expect(link).toBeInViewport();
        await expectWithinViewportWidth(page, link);
      }
      await page.locator('[data-hero-content]').getByRole('link', { name: 'お問い合わせ' }).tap();
      await expect(page.locator('[data-contact-dialog]')).toHaveAttribute('open', '');
      const close = page.locator('[data-contact-dialog] [data-dialog-close]');
      await expect(close).toBeInViewport();
      await close.tap();
      await expect(page.locator('[data-contact-dialog]')).not.toHaveAttribute('open');
    });

    test(`作品のモーダルをタップで開き、「戻る」で閉じる（${size.width}×${size.height}）`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto('/');
      const card = page.locator('[data-archive-list] .work-card__link').first();
      await card.scrollIntoViewIfNeeded();
      await card.tap();
      const modal = page.locator('[data-work-modal]');
      await expect(modal).toHaveAttribute('open', '');
      const close = modal.locator('[data-work-modal-close]');
      await expect(close).toBeInViewport();
      await expectWithinViewportWidth(page, close);
      await close.tap();
      await expect(modal).not.toHaveAttribute('open');
    });
  }
});

test.describe('モーダルはボトムシートの形', () => {
  test('作品のモーダルと Contact は、上に余白を空けて画面の下端まで届き、上だけ角丸', async ({ page }) => {
    await page.goto('/');
    const sheetTop = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sheet-top')));
    const height = page.viewportSize()!.height;

    await page.locator('[data-hero-content]').getByRole('link', { name: 'お問い合わせ' }).tap();
    const contact = page.locator('[data-contact-dialog]');
    await expect(contact).toHaveAttribute('open', '');
    // 開くときのアニメーション（下から 16px ずらして現れる）が終わるのを待つ
    await expect.poll(async () => Math.round((await contact.boundingBox())!.y)).toBe(sheetTop);
    const contactBox = (await contact.boundingBox())!;
    expect(contactBox.y + contactBox.height).toBeCloseTo(height, 0);
    await expect(contact).toHaveCSS('border-bottom-left-radius', '0px');
    await contact.locator('[data-dialog-close]').tap();

    const card = page.locator('[data-archive-list] .work-card__link').first();
    await card.scrollIntoViewIfNeeded();
    await card.tap();
    const panel = page.locator('[data-work-modal] .work-modal__panel');
    await expect(page.locator('[data-work-modal]')).toHaveAttribute('open', '');
    await expect.poll(async () => Math.round((await panel.boundingBox())!.y)).toBe(sheetTop);
  });
});

test.describe('Archive', () => {
  test('絞り込みのチップをタップで選べる', async ({ page }) => {
    await page.goto('/');
    const chip = page.locator('[data-archive-filter="period"][data-value="-2015"]');
    await chip.scrollIntoViewIfNeeded();
    await chip.tap();
    await expect(page).toHaveURL(/period=-2015/);
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expectNoHorizontalOverflow(page);
  });

  test('スマートフォンでは、チップを横にスクロールする1行に並べる', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-mobile', 'スマートフォンだけ');
    await page.goto('/');
    const rows = page.locator('.archive__chips');
    for (const row of await rows.all()) {
      const tops = await row.locator('.chip').evaluateAll((chips) => chips.map((c) => Math.round(c.getBoundingClientRect().top)));
      expect(new Set(tops).size).toBe(1);
      await expect(row).toHaveCSS('overflow-x', 'auto');
    }
  });
});

test.describe('ヒーローの構図', () => {
  test('縦長の画面では、Orb の静止画が左右の中央に来て、幅に合わせて縮む', async ({ page }) => {
    await page.goto('/');
    const still = page.locator('[data-backdrop] img.backdrop__still--default');
    const box = (await still.boundingBox())!;
    const width = page.viewportSize()!.width;
    expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
    expect(box.width).toBeCloseTo(Math.min(984, width * 1.59), 0);
  });

  test('ヒーローの文字は Orb より下から始まる', async ({ page }) => {
    await page.goto('/');
    const still = (await page.locator('[data-backdrop] img.backdrop__still--default').boundingBox())!;
    const title = (await page.locator('#hero-title').boundingBox())!;
    // Orb の直径は静止画の約 0.389 倍
    const orbBottom = still.y + still.height / 2 + (still.width * 0.389) / 2;
    expect(title.y).toBeGreaterThan(orbBottom);
  });
});

test.describe('タブレット', () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== 'chromium-tablet', 'タブレットだけ');
  });

  test('Featured は1列で、3Dモデルの箱が本文の上に来る', async ({ page }) => {
    await page.goto('/');
    const card = page.locator('[data-featured]').first();
    const visual = (await card.locator('[data-featured-visual]').boundingBox())!;
    const title = (await card.locator('.featured-card__title').boundingBox())!;
    expect(visual.y + visual.height).toBeLessThanOrEqual(title.y);
  });

  test('スキルは2列', async ({ page }) => {
    await page.goto('/');
    const lefts = await page
      .locator('.capability')
      .evaluateAll((items) => items.map((i) => Math.round(i.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(2);
  });
});
