/*
 * ヒーローの WebGL の起動（実装計画3-5・3-6、コンセプト8.7）。three は読み込まない。
 *
 * 初期の HTML は静止画のまま。WebGL2 が使え、reduced-motion でなければ canvas を差し込み、
 * three を含むモジュールを動的 import する。初回の描画が成功してから canvas を見せる。
 * 失敗したとき、context を失ったとき、reduced-motion に変わったときは、canvas を外して静止画へ戻す。
 *
 * 導入（hero-intro.ts）とは document のイベント（HERO_EVENTS）でやりとりする。
 *
 * 状態は背景の要素の data 属性に出す（E2E で確かめる）。
 * - data-webgl: loading | ready | fallback
 * - data-webgl-paused: 止まっている理由（空白区切り。offscreen | modal | hidden | blurred）
 * - data-webgl-quality: 品質の段（high | medium | low）。最低の段でも遅ければ静止画に戻す
 */
import type { PauseReason } from '../webgl/core/Stage.ts';
import type { HeroHandle } from '../webgl/hero/start-hero.ts';
import { createWebGL2Context } from '../webgl/core/context.ts';
import { QualityFallbackError } from '../webgl/core/quality.ts';
import { BACKDROP_BLUR_FULL_EVENT, isBackdropBlurFull } from './backdrop-blur.ts';
import { HERO_EVENTS } from './hero-intro-state.ts';
import { watchPauseReasons } from './webgl-pause.ts';

type WebGLState = 'loading' | 'ready' | 'fallback';

export function bootHeroWebGL() {
  const backdrop = document.querySelector<HTMLElement>('[data-backdrop]');
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  if (!backdrop || !hero) return;

  const setState = (state: WebGLState) => {
    backdrop.dataset.webgl = state;
    if (state === 'ready') document.dispatchEvent(new CustomEvent(HERO_EVENTS.webglReady));
    if (state === 'fallback') document.dispatchEvent(new CustomEvent(HERO_EVENTS.webglFallback));
  };

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (reducedMotion.matches) {
    setState('fallback');
    return;
  }

  const canvas = document.createElement('canvas');
  canvas.className = 'backdrop__canvas';
  canvas.setAttribute('aria-hidden', 'true');
  const context = createWebGL2Context(canvas);
  if (!context) {
    setState('fallback');
    return;
  }

  setState('loading');
  backdrop.append(canvas);

  let handle: HeroHandle | null = null;
  let finished = false;
  /** 準備ができる前に、群れを横切らせるよう頼まれたか */
  let crossingRequested = false;
  const cleanups: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, listener: (event: Event) => void) => {
    target.addEventListener(type, listener);
    cleanups.push(() => target.removeEventListener(type, listener));
  };

  /** 解放し、canvas を外す。`fallback` なら静止画へ戻す */
  const finish = (fallback: boolean, error?: unknown) => {
    if (finished) return;
    finished = true;
    if (error instanceof QualityFallbackError) console.info(`${error.message}; switching to the static image.`);
    else if (error !== undefined) console.error('Hero WebGL failed; switching to the static image.', error);
    for (const cleanup of cleanups.splice(0)) cleanup();
    try {
      handle?.dispose();
    } catch (disposeError) {
      console.error(disposeError);
    }
    handle = null;
    canvas.remove();
    delete backdrop.dataset.webglPaused;
    delete backdrop.dataset.webglQuality;
    if (fallback) setState('fallback');
  };

  const setPaused = (reason: PauseReason, paused: boolean) => handle?.setPaused(reason, paused);

  // 導入から頼まれたら群れを横切らせる（準備の前なら、準備ができたときに始める）
  listen(document, HERO_EVENTS.requestCrossing, () => {
    crossingRequested = true;
    handle?.startIntro();
  });
  // 導入をしないとき（data-intro が付いていない）は、すぐに横切らせる
  if (document.documentElement.dataset.intro === undefined) crossingRequested = true;

  // 読み込みの間に reduced-motion へ変わっても止める
  listen(reducedMotion, 'change', () => {
    if (reducedMotion.matches) finish(true);
  });

  import('../webgl/hero/start-hero.ts')
    .then(({ startHero }) =>
      startHero({
        canvas,
        context,
        onFatal: (error) => {
          // Stage はすでに解放されている
          handle = null;
          finish(true, error);
        },
        onQualityChange: (level) => {
          backdrop.dataset.webglQuality = level;
        },
        onPauseChange: (reasons) => {
          if (reasons.size > 0) backdrop.dataset.webglPaused = [...reasons].join(' ');
          else delete backdrop.dataset.webglPaused;
        },
        onIntroMilestone: (milestone) => {
          const type = {
            'logo-revealed': HERO_EVENTS.logoRevealed,
            'crossing-start': HERO_EVENTS.crossingStart,
            'crossing-peak': HERO_EVENTS.crossingPeak,
            'crossing-exit': HERO_EVENTS.crossingExit,
            orbit: HERO_EVENTS.orbit,
          }[milestone];
          document.dispatchEvent(new CustomEvent(type));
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
      if (crossingRequested) started.startIntro();

      // ヒーローが画面の外にあるとき、作品のモーダルを開いている間、タブが非表示のとき
      cleanups.push(watchPauseReasons(hero, setPaused));
      // 背景のぼかしが最大の間（80lvh より下までスクロールしたとき）。背景はほとんど見えないので描かない。
      // ヒーローが画面の外に出る（offscreen）より先にそうなる。offscreen も残すのは、ぼかしが目標に追いつくまでの間
      // （一気にスクロールしたとき）も止めるため
      setPaused('blurred', isBackdropBlurFull(backdrop));
      listen(backdrop, BACKDROP_BLUR_FULL_EVENT, (event) => setPaused('blurred', (event as CustomEvent<boolean>).detail));
      // ページを離れるとき（BFCache に入るときは止めるだけで、戻ったら続ける）
      listen(window, 'pagehide', (event) => {
        if (!(event as PageTransitionEvent).persisted) finish(false);
      });
    })
    .catch((error: unknown) => finish(true, error));
}
