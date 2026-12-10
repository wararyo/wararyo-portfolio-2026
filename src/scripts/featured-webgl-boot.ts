/*
 * Featured の3Dモデルの起動（実装計画3-4、コンセプト8.12、差分整理2.7）。three は読み込まない。
 *
 * 初期の HTML は画像（レンダリング画像、なければ作品の eyecatch）のまま。
 * ヒーローの導入が終わり、カードが画面に近づいたら、canvas を差し込んで three を含むモジュールを動的 import する
 * （ヒーローの表示を遅らせない）。初回の描画が成功してから canvas に切り替える。
 * 失敗したとき、context を失ったとき、reduced-motion に変わったときは、canvas を外して画像へ戻す。
 *
 * 実装計画3-2で rendererを共有するまでは、カードごとに canvas（WebGL のコンテキスト）を持つ。
 *
 * 状態はカードの data 属性に出す（E2E で確かめる）。
 * - data-featured-webgl: loading | ready | fallback（近づく前は付かない）
 * - data-featured-webgl-paused: 止まっている理由（空白区切り。offscreen | modal | hidden）
 */
import type { PauseReason } from '../webgl/core/Stage.ts';
import type { FeaturedHandle } from '../webgl/featured/start-featured.ts';
import { createWebGL2Context } from '../webgl/core/context.ts';
import { QualityFallbackError } from '../webgl/core/quality.ts';
import { parseFeaturedModelConfig } from '../webgl/featured/config.ts';
import { watchPauseReasons } from './webgl-pause.ts';

type FeaturedWebGLState = 'loading' | 'ready' | 'fallback';

/** カードがこの距離（画面の下端から）まで近づいたら読み込み始める */
const LOAD_ROOT_MARGIN = '0px 0px 200px 0px';

export function bootFeaturedWebGL() {
  const cards = document.querySelectorAll<HTMLElement>('[data-featured-model]');
  if (cards.length === 0) return;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  whenHeroIntroDone(() => {
    for (const card of cards) bootCard(card, reducedMotion);
  });
}

/** ヒーローの導入が終わってから（導入がなければすぐに）呼ぶ */
function whenHeroIntroDone(callback: () => void) {
  const root = document.documentElement;
  const done = () => root.dataset.intro === undefined || root.dataset.intro === 'done';
  if (done()) {
    callback();
    return;
  }
  const observer = new MutationObserver(() => {
    if (!done()) return;
    observer.disconnect();
    callback();
  });
  observer.observe(root, { attributes: true, attributeFilter: ['data-intro'] });
}

/** ヒーローの WebGL が静止画に戻っていれば（遅い端末、使えない環境）、Featured も始めない */
const heroFellBack = () => document.querySelector<HTMLElement>('[data-backdrop]')?.dataset.webgl === 'fallback';

function bootCard(card: HTMLElement, reducedMotion: MediaQueryList) {
  const box = card.querySelector<HTMLElement>('[data-featured-visual]');
  const config = parseFeaturedModelConfig(card.dataset.featuredModel);
  if (!box || !config) return;

  const setState = (state: FeaturedWebGLState) => {
    card.dataset.featuredWebgl = state;
  };

  const near = new IntersectionObserver(
    (entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      near.disconnect();
      start();
    },
    { rootMargin: LOAD_ROOT_MARGIN },
  );
  near.observe(card);

  function start() {
    if (reducedMotion.matches || heroFellBack()) {
      setState('fallback');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    const context = createWebGL2Context(canvas, { alpha: true });
    if (!context) {
      setState('fallback');
      return;
    }
    setState('loading');
    box!.append(canvas);

    let handle: FeaturedHandle | null = null;
    let finished = false;
    const cleanups: Array<() => void> = [];
    const listen = (target: EventTarget, type: string, listener: (event: Event) => void) => {
      target.addEventListener(type, listener);
      cleanups.push(() => target.removeEventListener(type, listener));
    };

    /** 解放し、canvas を外す。`fallback` なら画像へ戻す */
    const finish = (fallback: boolean, error?: unknown) => {
      if (finished) return;
      finished = true;
      if (error instanceof QualityFallbackError) console.info(`${error.message}; switching to the image.`);
      else if (error !== undefined) console.error('Featured WebGL failed; switching to the image.', error);
      for (const cleanup of cleanups.splice(0)) cleanup();
      try {
        handle?.dispose();
      } catch (disposeError) {
        console.error(disposeError);
      }
      handle = null;
      canvas.remove();
      delete card.dataset.featuredWebglPaused;
      if (fallback) setState('fallback');
    };

    listen(reducedMotion, 'change', () => {
      if (reducedMotion.matches) finish(true);
    });

    import('../webgl/featured/start-featured.ts')
      .then(({ startFeatured }) =>
        startFeatured({
          id: card.dataset.featured,
          canvas,
          context,
          config: config!,
          onFatal: (error) => {
            // Stage はすでに解放されている
            handle = null;
            finish(true, error);
          },
          onPauseChange: (reasons: ReadonlySet<PauseReason>) => {
            if (reasons.size > 0) card.dataset.featuredWebglPaused = [...reasons].join(' ');
            else delete card.dataset.featuredWebglPaused;
          },
          isCancelled: () => finished,
        }),
      )
      .then((started) => {
        if (!started || finished) {
          started?.dispose();
          return;
        }
        handle = started;
        setState('ready');
        // カードが画面の外にあるとき、作品のモーダルを開いている間、タブが非表示のとき
        cleanups.push(watchPauseReasons(card, (reason, paused) => handle?.setPaused(reason, paused)));
        // ページを離れるとき（BFCache に入るときは止めるだけで、戻ったら続ける）
        listen(window, 'pagehide', (event) => {
          if (!(event as PageTransitionEvent).persisted) finish(false);
        });
      })
      .catch((error: unknown) => finish(true, error));
  }
}
