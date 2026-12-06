/*
 * ヒーローの導入（実装計画 Phase 3 の H5、差分整理2.1）。
 *
 * BaseLayout の描画の前の判定で <html data-intro="pending"> が付いたときだけ動く（WebGL2 があり、reduced-motion でない）。
 * ロゴだけの場面で始め、WebGL の準備ができたらロゴを現し（logo-plane.ts）、現れ終わって少し見せたら群れを横切らせ、
 * 群れが画面を最も覆ったところでロゴを消し始め（clearing）、群れが横切り終えて（画面の上へ抜けて）から少し待って、
 * 文字を見せる（done）。何も出ていない間を少し置く。横切る途中で文字を見せると、一瞬「ロゴ → 群れ → 文字」の重なりになり、
 * 群れが手前を横切る感じが弱まるため（2026-12-07）。状態は <html data-intro> に出し、見た目は Hero.astro の CSS で変える。
 *
 * 音声のフェーズ（Phase 5）では、ロゴの場面にイントロ画面のボタンを足し、start をボタンで起こす。
 */
import { HERO_EVENTS, type HeroIntroEvent, type HeroIntroState, nextHeroIntroState } from './hero-intro-state.ts';

/** ロゴが現れ終わってから、群れを横切らせるまで（ミリ秒） */
const HOLD_AFTER_REVEAL_MS = 600;
/**
 * WebGL の準備ができてから、ロゴが現れ終わるのを待つ上限（ミリ秒）。過ぎたら待たずに群れを横切らせる。
 * ロゴが現れるのに 1.8 秒（canvas のフェードインを待つ 1 秒 + 0.8 秒）かかるので、遅い端末の分の余裕を足す
 */
const REVEAL_WAIT_LIMIT_MS = 6000;
/**
 * 群れの先頭が画面の上へ抜けてから、文字を見せ始めるまで（ミリ秒）。
 * ロゴは群れが画面を最も覆ったところ（抜ける約0.1秒前）から0.6秒かけて消えるので、何も出ていない間が約0.3秒できる
 */
const HOLD_AFTER_CROSSING_MS = 800;
/**
 * 群れが横切り始めてから、抜けるのを待つ上限（ミリ秒）。過ぎたら待たずに文字の場面へ切り替える。
 * ふつうは約0.3秒で抜ける。安全のための上限なので、フレームの遅い環境（E2E の SwiftShader など）の分も余裕を持たせる
 */
const CROSSING_WAIT_LIMIT_MS = 8000;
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
      timers.push(window.setTimeout(() => dispatch('crossed'), CROSSING_WAIT_LIMIT_MS));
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

  let revealWaitTimer = 0;
  const onReady = () => {
    window.clearTimeout(readyTimer);
    if (revealWaitTimer) return;
    revealWaitTimer = window.setTimeout(() => dispatch('start'), REVEAL_WAIT_LIMIT_MS);
    timers.push(revealWaitTimer);
  };
  const onRevealed = () => {
    window.clearTimeout(revealWaitTimer);
    timers.push(window.setTimeout(() => dispatch('start'), HOLD_AFTER_REVEAL_MS));
  };
  const readyTimer = window.setTimeout(() => dispatch('timeout'), READY_TIMEOUT_MS);
  timers.push(readyTimer);

  const backdrop = document.querySelector<HTMLElement>('[data-backdrop]');
  if (backdrop?.dataset.webgl === 'ready') onReady();
  else if (backdrop?.dataset.webgl === 'fallback') dispatch('failed');
  listen(document, HERO_EVENTS.webglReady, onReady);
  listen(document, HERO_EVENTS.logoRevealed, onRevealed);
  listen(document, HERO_EVENTS.webglFallback, () => dispatch('failed'));
  listen(document, HERO_EVENTS.crossingPeak, () => dispatch('peak'));
  listen(document, HERO_EVENTS.crossingExit, () => {
    timers.push(window.setTimeout(() => dispatch('crossed'), HOLD_AFTER_CROSSING_MS));
  });

  // 閲覧者が操作したら、すぐに文字を見せる
  const skip = () => dispatch('skip');
  listen(window, 'keydown', skip);
  listen(window, 'pointerdown', skip);
  listen(window, 'wheel', skip, { passive: true });
  listen(window, 'touchmove', skip, { passive: true });
  listen(window, 'scroll', skip, { passive: true });
}
