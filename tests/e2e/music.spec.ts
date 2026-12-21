import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, type Page, test } from '@playwright/test';

// 音楽（実装計画 5-4、差分整理D46・D47）。曲の遷移の規則は単体テスト（music-conductor.test.ts）で確かめ、
// ここでは、ページの中でつながっていることを、聞こえている曲（<html data-music>）で確かめる。
// 曲は4小節（約9.4秒）ごとにしか変わらないので、待つ時間を長めにとる。

/** 4小節（秒）。Hero と Outro の1ループ */
const LOOP_SEC = (4 * 4 * 60) / 102;
/** 2小節（秒）。曲の遷移の境目の間隔 */
const STEP_SEC = LOOP_SEC / 2;
const html = 'html';

/** requestAnimationFrame の時刻を 60fps で進むように見せる（webgl.spec.ts と同じ。品質の判定で静止画に戻らないように） */
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const request = window.requestAnimationFrame.bind(window);
    let frameTime: number | null = null;
    let lastFrame = -1;
    window.requestAnimationFrame = (callback) =>
      request((now) => {
        if (frameTime === null) frameTime = now;
        else if (now !== lastFrame) frameTime += 1000 / 60;
        lastFrame = now;
        callback(frameTime);
      });
  });
});

// SwiftShader を使い、時間を測るので、1つずつ順番に流す
test.describe.configure({ mode: 'default' });

/** <html> の属性の変化を、読み込みの最初から時刻付きで記録する */
async function recordAttributes(page: Page) {
  await page.addInitScript(() => {
    const record: Array<{ name: string; value: string | null; time: number }> = [];
    (window as unknown as { __attrs: typeof record }).__attrs = record;
    // 読み込みの最初の <html> は後で入れ替わるので、document の下をまとめて見る
    new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.target !== document.documentElement) continue;
        record.push({ name: mutation.attributeName!, value: document.documentElement.getAttribute(mutation.attributeName!), time: performance.now() });
      }
    }).observe(document, { attributes: true, subtree: true, attributeFilter: ['data-intro', 'data-music'] });
    // 群れを横切らせる合図（音楽が送る）
    document.addEventListener('hero-intro:cue', () => record.push({ name: 'cue', value: null, time: performance.now() }));
  });
}

const attributes = (page: Page) =>
  page.evaluate(() => (window as unknown as { __attrs: Array<{ name: string; value: string | null; time: number }> }).__attrs);

async function chooseSound(page: Page) {
  await expect(page.locator(html)).toHaveAttribute('data-intro-screen', 'open');
  await page.locator('[data-intro-choice="sound"]').click();
}

test.describe('音源', () => {
  test('ブラウザーでデコードすると、長さと最初の音の位置が元の WAV と合う', async ({ page }) => {
    const info = JSON.parse(readFileSync(resolve('src/assets/audio/source-info.json'), 'utf8')) as {
      files: Record<string, { length: number; onset: number }>;
    };
    const assets = readdirSync(resolve('dist/public/_astro'));
    await page.goto('/');
    for (const [id, source] of Object.entries(info.files)) {
      for (const extension of ['ogg', 'm4a']) {
        const file = assets.find((name) => name.startsWith(`${id}.`) && name.endsWith(`.${extension}`));
        expect(file, `${id}.${extension} がビルドに含まれる`).toBeDefined();
        const decoded = await page.evaluate(async (url) => {
          const context = new OfflineAudioContext(2, 1, 48000);
          const buffer = await context.decodeAudioData(await (await fetch(url)).arrayBuffer());
          const left = buffer.getChannelData(0);
          const right = buffer.getChannelData(buffer.numberOfChannels > 1 ? 1 : 0);
          // scripts/encode-audio.ts と同じ測り方（左右のどちらかが -40dB を越えた最初のサンプル）
          let onset = -1;
          for (let i = 0; i < buffer.length; i++) {
            if (Math.max(Math.abs(left[i]), Math.abs(right[i])) > 0.01) {
              onset = i;
              break;
            }
          }
          return { length: buffer.length, onset, sampleRate: buffer.sampleRate };
        }, join('/_astro', file!).replaceAll('\\', '/'));
        expect(decoded.sampleRate).toBe(48000);
        // Opus はサンプル単位で一致する。AAC は頭が数サンプルずれ、末尾が少し短い（短い分は再生の前に無音で補う）
        const tolerance = extension === 'ogg' ? 0 : 8;
        expect(Math.abs(decoded.onset - source.onset), `${id}.${extension} の最初の音`).toBeLessThanOrEqual(tolerance);
        expect(source.length - decoded.length, `${id}.${extension} の長さ`).toBeLessThanOrEqual(extension === 'ogg' ? 0 : 32);
      }
    }
  });
});

test.describe('音楽', () => {
  test('「音ありで続行」で Intro を鳴らし、その後に群れを横切らせ、文字を見せると Hero を鳴らす', async ({ page }) => {
    await recordAttributes(page);
    await page.goto('/');
    await chooseSound(page);
    await expect(page.locator(html)).toHaveAttribute('data-music', 'hero', { timeout: 30_000 });
    const record = await attributes(page);
    const first = (name: string, value: string) => record.find((entry) => entry.name === name && entry.value === value)!;
    const intro = first('data-music', 'intro');
    const cue = record.find((entry) => entry.name === 'cue')!;
    const crossing = first('data-intro', 'crossing');
    const done = first('data-intro', 'done');
    const hero = first('data-music', 'hero');
    // Intro を鳴らしてから、決まった時間（timing.ts の INTRO_CROSSING_AT_SEC）の後に、音楽が合図を送り、
    // 合図で群れを横切らせる（映像を音楽に合わせる）。SwiftShader で描いている間はタイマーが遅れるので、上限の時間は見ない
    expect(cue, '音楽の合図').toBeDefined();
    expect(cue.time - intro.time).toBeGreaterThan(300);
    expect(crossing.time - cue.time).toBeLessThan(100);
    // 文字を見せ始めるのと同じときに Hero を鳴らし始める
    expect(hero.time).toBeGreaterThanOrEqual(done.time);
    expect(hero.time - done.time).toBeLessThan(500);
  });

  test('「音なしで続行」では鳴らさない', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator(html)).toHaveAttribute('data-intro-screen', 'open');
    await page.locator('[data-intro-choice="silent"]').click();
    await expect(page.locator(html)).toHaveAttribute('data-intro', 'done', { timeout: 30_000 });
    await page.waitForTimeout(1000);
    await expect(page.locator(html)).not.toHaveAttribute('data-music');
  });

  test('スクロールすると曲の境目で移り、作品のモーダルでは Outro を1ループ鳴らして止め、閉じると Hero から戻る', async ({ page }) => {
    test.setTimeout(120_000);
    await recordAttributes(page);
    await page.goto('/');
    await chooseSound(page);
    await expect(page.locator(html)).toHaveAttribute('data-music', 'hero', { timeout: 30_000 });

    // Featured へ。Hero の2小節の境目で Main に移る
    await page.evaluate(() => document.querySelector('#featured')!.scrollIntoView({ behavior: 'instant' }));
    await expect(page.locator(html)).toHaveAttribute('data-music', 'main', { timeout: (STEP_SEC * 2 + 3) * 1000 });

    // Featured の作品をモーダルで開く。Main の4小節の境目で Outro に移り、1ループ（4小節）で止まる
    await page.locator('#featured a[data-work-link]').first().click();
    await expect(page.locator('[data-work-modal]')).toHaveAttribute('open', '');
    await expect(page.locator(html)).toHaveAttribute('data-music', 'outro', { timeout: (LOOP_SEC + 3) * 1000 });
    await expect(page.locator(html)).toHaveAttribute('data-music', 'silent', { timeout: (LOOP_SEC + 3) * 1000 });

    // 閉じると、少し待ってから位置の曲に戻る。Featured の位置でも、無音からは Main ではなく Hero から始める
    await page.keyboard.press('Escape');
    await expect(page.locator(html)).toHaveAttribute('data-music', 'hero', { timeout: 5000 });

    const record = (await attributes(page)).filter((entry) => entry.name === 'data-music');
    const at = (value: string, from = 0) => record.find((entry, index) => index >= from && entry.value === value)!;
    const hero = at('hero');
    const main = at('main');
    const outro = at('outro');
    // 移る時刻は、Hero の頭から 2小節の倍数（Main からも、Main の頭が2小節の倍数なので同じ。タイマーの誤差の分だけ余裕を見る）
    for (const entry of [main, outro]) {
      const steps = (entry.time - hero.time) / 1000 / STEP_SEC;
      expect(Math.abs(steps - Math.round(steps)), `${entry.value} に移った時刻`).toBeLessThan(0.1);
    }
    // モーダルの中の Outro は1ループ（4小節）で止まる
    const silent = at('silent');
    expect((silent.time - outro.time) / 1000).toBeCloseTo(LOOP_SEC, 0);
  });
});

// 音のボタンと、作品の動画との関係（実装計画 5-5、差分整理D48・D49）
test.describe('音のボタンと動画', () => {
  const toggle = '[data-sound-toggle]';

  test('音のボタンは文字の場面になってから出し、オフですべて止め、オンで位置の曲から鳴らし直す', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator(toggle)).toBeHidden();
    await chooseSound(page);
    await expect(page.locator(html)).toHaveAttribute('data-music', 'hero', { timeout: 30_000 });
    await expect(page.locator(toggle)).toBeVisible();
    await expect(page.locator(toggle)).toHaveAttribute('aria-pressed', 'true');

    await page.locator(toggle).click();
    await expect(page.locator(toggle)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator(html)).toHaveAttribute('data-music', 'silent');
    // オフの間は、境目が来ても鳴らさない
    await page.waitForTimeout(STEP_SEC * 1000 + 500);
    await expect(page.locator(html)).toHaveAttribute('data-music', 'silent');

    await page.locator(toggle).click();
    await expect(page.locator(toggle)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator(html)).toHaveAttribute('data-music', 'hero');
  });

  test('「音なしで続行」の後でも、音のボタンでオンにできる', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator(html)).toHaveAttribute('data-intro-screen', 'open');
    await page.locator('[data-intro-choice="silent"]').click();
    await expect(page.locator(toggle)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(toggle)).toHaveAttribute('aria-pressed', 'false');
    await page.locator(toggle).click();
    await expect(page.locator(html)).toHaveAttribute('data-music', 'hero');
  });

  test('作品のモーダルでは、メインの動画を音ありで自動再生し、再生が始まったら BGM を止め、閉じたら戻る', async ({ page }) => {
    await page.goto('/');
    await chooseSound(page);
    await expect(page.locator(html)).toHaveAttribute('data-music', 'hero', { timeout: 30_000 });

    await page.evaluate(() => document.querySelector('#archive')!.scrollIntoView({ behavior: 'instant' }));
    await page.locator('[data-archive-list] a[href="/game/sample-music-game/"]').click();
    await expect(page.locator('[data-work-modal]')).toHaveAttribute('open', '');
    // 音がオンなので、メインの YouTube は自動再生の URL に差し替わる（差分整理D43）
    const main = page.locator('[data-work-modal] [data-embed-main] iframe');
    await expect(main).toHaveAttribute('src', /autoplay=1/);

    // プレーヤーから「再生中」のメッセージが届いたことにする（テストでは YouTube を読み込めないため）
    await main.evaluate((iframe) => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: 'https://www.youtube-nocookie.com',
          source: (iframe as HTMLIFrameElement).contentWindow,
          data: JSON.stringify({ event: 'onStateChange', info: 1 }),
        }),
      );
    });
    await expect(page.locator(html)).toHaveAttribute('data-music', 'silent', { timeout: 2000 });
    // モーダルを開いている間は、鳴らし直さない
    await page.waitForTimeout(STEP_SEC * 1000 + 500);
    await expect(page.locator(html)).toHaveAttribute('data-music', 'silent');

    // 閉じたら、少し待ってから位置の曲（Archive なので Outro）に戻る
    await page.keyboard.press('Escape');
    await expect(page.locator(html)).toHaveAttribute('data-music', 'outro', { timeout: 5000 });
  });

  test('ほかの iframe から届いたメッセージでは止めない', async ({ page }) => {
    await page.goto('/');
    await chooseSound(page);
    await expect(page.locator(html)).toHaveAttribute('data-music', 'hero', { timeout: 30_000 });
    await page.evaluate(() => document.querySelector('#archive')!.scrollIntoView({ behavior: 'instant' }));
    await page.locator('[data-archive-list] a[href="/game/sample-music-game/"]').click();
    await expect(page.locator('[data-work-modal]')).toHaveAttribute('open', '');
    const before = await page.locator(html).getAttribute('data-music');
    // 送り主がモーダルの中の iframe でなければ、同じ形のメッセージでも無視する
    await page.evaluate(() => {
      window.dispatchEvent(
        new MessageEvent('message', { origin: 'https://www.youtube-nocookie.com', source: window, data: JSON.stringify({ event: 'onStateChange', info: 1 }) }),
      );
    });
    await page.waitForTimeout(1000);
    expect(await page.locator(html).getAttribute('data-music')).not.toBe('silent');
    expect(before).not.toBe('silent');
  });
});
