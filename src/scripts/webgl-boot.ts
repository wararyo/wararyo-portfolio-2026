/*
 * ヒーローの WebGL の起動（実装計画3-5・3-6、コンセプト8.7）。three は読み込まない。
 *
 * 初期の HTML は静止画のまま。WebGL2 が使え、reduced-motion でなければ canvas を差し込み、
 * three を含むモジュールを動的 import する。初回の描画が成功してから canvas を見せる。
 * 失敗したとき、context を失ったとき、reduced-motion に変わったときは、canvas を外して静止画へ戻す。
 *
 * 状態は背景の要素の data 属性に出す（E2E で確かめる）。
 * - data-webgl: loading | ready | fallback
 * - data-webgl-paused: 止まっている理由（空白区切り。offscreen | modal | hidden）
 */
import type { PauseReason } from '../webgl/core/Stage.ts';
import type { HeroHandle } from '../webgl/hero/start-hero.ts';
import { createWebGL2Context } from '../webgl/core/context.ts';

type WebGLState = 'loading' | 'ready' | 'fallback';

export function bootHeroWebGL() {
  const backdrop = document.querySelector<HTMLElement>('[data-backdrop]');
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  if (!backdrop || !hero) return;

  const setState = (state: WebGLState) => {
    backdrop.dataset.webgl = state;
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
  const cleanups: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, listener: (event: Event) => void) => {
    target.addEventListener(type, listener);
    cleanups.push(() => target.removeEventListener(type, listener));
  };

  /** 解放し、canvas を外す。`fallback` なら静止画へ戻す */
  const finish = (fallback: boolean, error?: unknown) => {
    if (finished) return;
    finished = true;
    if (error !== undefined) console.error('Hero WebGL failed; switching to the static image.', error);
    for (const cleanup of cleanups.splice(0)) cleanup();
    try {
      handle?.dispose();
    } catch (disposeError) {
      console.error(disposeError);
    }
    handle = null;
    canvas.remove();
    delete backdrop.dataset.webglPaused;
    if (fallback) setState('fallback');
  };

  const setPaused = (reason: PauseReason, paused: boolean) => handle?.setPaused(reason, paused);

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
        onPauseChange: (reasons) => {
          if (reasons.size > 0) backdrop.dataset.webglPaused = [...reasons].join(' ');
          else delete backdrop.dataset.webglPaused;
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

      // ヒーローが画面の外にあるとき
      const observer = new IntersectionObserver(([entry]) => setPaused('offscreen', !entry.isIntersecting));
      observer.observe(hero);
      cleanups.push(() => observer.disconnect());
      // 作品のモーダルを開いている間（work-modal.ts）
      listen(document, 'work-modal:open', () => setPaused('modal', true));
      listen(document, 'work-modal:close', () => setPaused('modal', false));
      // タブが非表示のとき
      const syncHidden = () => setPaused('hidden', document.hidden);
      syncHidden();
      listen(document, 'visibilitychange', syncHidden);
      // ページを離れるとき（BFCache に入るときは止めるだけで、戻ったら続ける）
      listen(window, 'pagehide', (event) => {
        if (!(event as PageTransitionEvent).persisted) finish(false);
      });
    })
    .catch((error: unknown) => finish(true, error));
}
