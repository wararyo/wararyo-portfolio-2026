/*
 * ヒーローの導入（実装計画 Phase 3 の H5、差分整理2.1）。
 *
 * BaseLayout の描画の前の判定で <html data-intro="pending"> が付いたときだけ動く（WebGL2 があり、reduced-motion でない）。
 * ロゴだけの場面で始め、WebGL の準備ができてロゴを少し見せたら群れを横切らせ、
 * 群れが画面を最も覆ったところで文字の場面へ切り替える。状態は <html data-intro> に出し、見た目は Hero.astro の CSS で変える。
 *
 * 音声のフェーズ（Phase 5）では、ロゴの場面にイントロ画面のボタンを足し、start をボタンで起こす。
 */
import { HERO_EVENTS, type HeroIntroEvent, type HeroIntroState, nextHeroIntroState } from './hero-intro-state.ts';

/** WebGL の準備ができてから、群れを横切らせるまで（ミリ秒）。canvas のフェードイン（1秒）の後にする */
const HOLD_AFTER_READY_MS = 1200;
/** これより WebGL の準備が遅ければ、待たずに文字を見せる（ミリ秒） */
const READY_TIMEOUT_MS = 4000;

export function startHeroIntro() {
  const root = document.documentElement;
  if (root.dataset.intro !== 'pending') return;
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  if (!hero) {
    root.dataset.intro = 'done';
    return;
  }
  // 導入の間は、隠している文字とボタンにフォーカスや読み上げが届かないようにする
  const hidden = hero.querySelectorAll<HTMLElement>('[data-hero-content], [data-hero-logo-toggle], [data-hero-scroll]');
  for (const element of hidden) element.inert = true;

  let state: HeroIntroState = 'pending';
  const timers: number[] = [];
  const cleanups: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, listener: (event: Event) => void, options?: AddEventListenerOptions) => {
    target.addEventListener(type, listener, options);
    cleanups.push(() => target.removeEventListener(type, listener, options));
  };

  const dispatch = (event: HeroIntroEvent) => {
    const next = nextHeroIntroState(state, event);
    if (next === state) return;
    state = next;
    root.dataset.intro = state;
    if (state === 'crossing') {
      document.dispatchEvent(new CustomEvent(HERO_EVENTS.requestCrossing));
    }
    if (state === 'done') {
      for (const timer of timers.splice(0)) window.clearTimeout(timer);
      for (const cleanup of cleanups.splice(0)) cleanup();
      for (const element of hidden) element.inert = false;
      // 横切る前に飛ばしたときも、群れは横切ってから周回に入る（文字の後ろを通る）
      document.dispatchEvent(new CustomEvent(HERO_EVENTS.requestCrossing));
    }
  };

  const onReady = () => {
    window.clearTimeout(readyTimer);
    timers.push(window.setTimeout(() => dispatch('start'), HOLD_AFTER_READY_MS));
  };
  const readyTimer = window.setTimeout(() => dispatch('timeout'), READY_TIMEOUT_MS);
  timers.push(readyTimer);

  const backdrop = document.querySelector<HTMLElement>('[data-backdrop]');
  if (backdrop?.dataset.webgl === 'ready') onReady();
  else if (backdrop?.dataset.webgl === 'fallback') dispatch('failed');
  listen(document, HERO_EVENTS.webglReady, onReady);
  listen(document, HERO_EVENTS.webglFallback, () => dispatch('failed'));
  listen(document, HERO_EVENTS.crossingPeak, () => dispatch('peak'));

  // 閲覧者が操作したら、すぐに文字を見せる
  const skip = () => dispatch('skip');
  listen(window, 'keydown', skip);
  listen(window, 'pointerdown', skip);
  listen(window, 'wheel', skip, { passive: true });
  listen(window, 'touchmove', skip, { passive: true });
  listen(window, 'scroll', skip, { passive: true });
}
