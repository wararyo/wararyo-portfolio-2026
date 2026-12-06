/*
 * ヒーローの導入の状態（DOM に依存しない純粋な遷移。単体テストする）。
 *
 * pending（ロゴだけの場面）→ crossing（群れが横切る）→ done（ヒーローの文字）
 *
 * - pending → crossing: WebGL の準備ができ、ロゴを一定の時間見せた（start）
 * - crossing → done: 群れが画面を最も覆った（peak）
 * - どちらからでも done: 閲覧者の操作（skip）、WebGL の準備が遅すぎる（timeout）、WebGL が使えなくなった（failed）
 */

export type HeroIntroState = 'pending' | 'crossing' | 'done';
export type HeroIntroEvent = 'start' | 'peak' | 'skip' | 'timeout' | 'failed';

export function nextHeroIntroState(state: HeroIntroState, event: HeroIntroEvent): HeroIntroState {
  if (state === 'done') return 'done';
  switch (event) {
    case 'start':
      return state === 'pending' ? 'crossing' : state;
    case 'peak':
      return state === 'crossing' ? 'done' : state;
    case 'skip':
    case 'timeout':
    case 'failed':
      return 'done';
  }
}

/** ヒーローの導入と WebGL の間でやりとりするイベント（document に送る） */
export const HERO_EVENTS = {
  /** WebGL の初回の描画が済んだ（webgl-boot.ts が送る） */
  webglReady: 'hero-webgl:ready',
  /** WebGL をやめて静止画に戻った（webgl-boot.ts が送る） */
  webglFallback: 'hero-webgl:fallback',
  /** 導入のロゴが現れ終わった（webgl-boot.ts が送る。ロゴを WebGL で描けなかったときも送る） */
  logoRevealed: 'hero-intro:logo-revealed',
  /** 群れを横切らせてほしい（hero-intro.ts が送る。準備の前に送られたら、準備ができたときに始める） */
  requestCrossing: 'hero-intro:request-crossing',
  /** 群れが横切り始めた（webgl-boot.ts が送る。音声のフェーズで SE を合わせるのに使う） */
  crossingStart: 'hero-intro:crossing-start',
  /** 群れが画面を最も覆った（webgl-boot.ts が送る） */
  crossingPeak: 'hero-intro:crossing-peak',
  /** 群れが周回に入った（webgl-boot.ts が送る） */
  orbit: 'hero-intro:orbit',
} as const;
