/*
 * ヒーローの導入（実装計画 Phase 3 の H5、5-3。差分整理2.1・D7・D23・D47）。
 *
 * BaseLayout の描画の前の判定で <html data-intro="pending"> が付いたときだけ動く（WebGL2 があり、reduced-motion でない）。
 * ロゴだけの場面で始め、WebGL の準備ができたらロゴを現し（logo-plane.ts）、イントロ画面のボタンを出して選ぶのを待つ。
 * 「音ありで続行」か「音なしで続行」を選んだら群れを横切らせ、群れが画面を最も覆ったところでロゴを消し始め（clearing）、
 * 群れが横切り終えて（画面の上へ抜けて）から少し待って、文字を見せる（done）。何も出ていない間を少し置く。
 * 横切る途中で文字を見せると、一瞬「ロゴ → 群れ → 文字」の重なりになり、群れが手前を横切る感じが弱まるため（2026-12-07）。
 * 「スキップ」（イントロを見たことがあるときだけ出す）では、すぐに文字を見せる。
 * 状態は <html data-intro> に、イントロ画面の状態は <html data-intro-screen> に出し、見た目は Hero.astro の CSS で変える。
 *
 * 音楽はここでは鳴らさない。選んだことを HERO_EVENTS.choose で、文字を見せ始めたことを HERO_EVENTS.contentShown で知らせる
 * （音楽は scripts/music/）。「音ありで続行」では、映像を音楽に合わせるため、音楽の合図（HERO_EVENTS.introCue）を待ってから
 * 群れを横切らせる（差分整理D47）。
 */
import { HERO_EVENTS, type HeroIntroEvent, type HeroIntroState, type IntroChoice, type IntroInput, inputSkipsIntro, nextHeroIntroState } from './hero-intro-state.ts';
import { hasSeenIntro, rememberIntroSeen } from './intro-memory.ts';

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
/** これより WebGL の準備が遅ければ、イントロ画面を出さずに文字を見せる（ミリ秒） */
const READY_TIMEOUT_MS = 4000;
/**
 * 「音ありで続行」の後、音楽の合図（HERO_EVENTS.introCue）を待つ上限（ミリ秒）。
 * 過ぎたら待たずに群れを横切らせる（Intro を読み込めなかったときなど）
 */
const CUE_WAIT_LIMIT_MS = 2000;

export function startHeroIntro() {
  const root = document.documentElement;
  if (root.dataset.intro !== 'pending') return;
  const hero = document.querySelector<HTMLElement>('[data-hero]');
  const screen = hero?.querySelector<HTMLElement>('[data-hero-intro-screen]');
  const soundButton = screen?.querySelector<HTMLButtonElement>('[data-intro-choice="sound"]');
  const silentButton = screen?.querySelector<HTMLButtonElement>('[data-intro-choice="silent"]');
  const skipButton = screen?.querySelector<HTMLButtonElement>('[data-intro-skip]');
  if (!hero || !screen || !soundButton || !silentButton || !skipButton) {
    root.dataset.intro = 'done';
    return;
  }
  // 導入の間は、隠している文字とボタンにフォーカスや読み上げが届かないようにする
  const hidden = hero.querySelectorAll<HTMLElement>('[data-hero-content], [data-hero-logo-toggle], [data-hero-scroll]');
  for (const element of hidden) element.inert = true;
  // JS が動いている印。CSS の「JS が動かなかったときに文字を見せる」仕組みを止める（選ぶのを待つ間に文字が出ないように）
  root.dataset.introScreen = 'loading';
  skipButton.hidden = !hasSeenIntro();

  let state: HeroIntroState = 'pending';
  let choice: IntroChoice = null;
  const timers: number[] = [];
  const cleanups: Array<() => void> = [];
  const listen = (target: EventTarget, type: string, listener: (event: Event) => void, options?: AddEventListenerOptions) => {
    target.addEventListener(type, listener, options);
    cleanups.push(() => target.removeEventListener(type, listener, options));
  };

  const closeScreen = () => {
    delete root.dataset.introScreen;
    screen.inert = true;
  };

  const dispatch = (event: HeroIntroEvent) => {
    const next = nextHeroIntroState(state, event);
    if (next === state) return;
    state = next;
    root.dataset.intro = state;
    closeScreen();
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
      document.dispatchEvent(new CustomEvent(HERO_EVENTS.contentShown));
    }
  };

  const openScreen = () => {
    if (state !== 'pending' || root.dataset.introScreen !== 'loading') return;
    root.dataset.introScreen = 'open';
    screen.inert = false;
    // フォーカスがボタンに当たる状態で開く（差分整理2.1）。閲覧者がほかへフォーカスを移していたら動かさない。
    // 読み込んだだけで枠が出ないよう、focusVisible: false にする（キーを押せば枠が出る）
    if (document.activeElement === document.body || document.activeElement === null) {
      soundButton.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    }
  };

  const choose = (sound: boolean) => {
    if (state !== 'pending' || choice !== null) return;
    choice = sound ? 'sound' : 'silent';
    rememberIntroSeen();
    closeScreen();
    if (sound) {
      // 音楽が Intro を鳴らし始め、決まった時刻に合図を送る。合図を待ってから群れを横切らせる
      listen(document, HERO_EVENTS.introCue, () => dispatch('start'), { once: true });
      timers.push(window.setTimeout(() => dispatch('start'), CUE_WAIT_LIMIT_MS));
    }
    document.dispatchEvent(new CustomEvent(HERO_EVENTS.choose, { detail: { sound } }));
    if (!sound) dispatch('start');
  };

  const onReady = () => {
    window.clearTimeout(readyTimer);
    openScreen();
  };
  const readyTimer = window.setTimeout(() => dispatch('timeout'), READY_TIMEOUT_MS);
  timers.push(readyTimer);

  const backdrop = document.querySelector<HTMLElement>('[data-backdrop]');
  if (backdrop?.dataset.webgl === 'ready') onReady();
  else if (backdrop?.dataset.webgl === 'fallback') dispatch('failed');
  listen(document, HERO_EVENTS.webglReady, onReady);
  listen(document, HERO_EVENTS.webglFallback, () => dispatch('failed'));
  listen(document, HERO_EVENTS.crossingPeak, () => dispatch('peak'));
  listen(document, HERO_EVENTS.crossingExit, () => {
    timers.push(window.setTimeout(() => dispatch('crossed'), HOLD_AFTER_CROSSING_MS));
  });

  listen(soundButton, 'click', () => choose(true));
  listen(silentButton, 'click', () => choose(false));
  listen(skipButton, 'click', () => dispatch('skip'));

  // 閲覧者の操作で、すぐに文字を見せる（どの操作で飛ばすかは、選んだかどうかで変わる。inputSkipsIntro）
  const skipOn = (input: IntroInput) => () => {
    if (inputSkipsIntro(choice, input)) dispatch('skip');
  };
  listen(window, 'keydown', skipOn('key'));
  listen(window, 'pointerdown', skipOn('pointer'));
  listen(window, 'wheel', skipOn('scroll'), { passive: true });
  listen(window, 'touchmove', skipOn('scroll'), { passive: true });
  listen(window, 'scroll', skipOn('scroll'), { passive: true });
}
