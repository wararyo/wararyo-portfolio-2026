/*
 * ヒーローの導入の状態（DOM に依存しない純粋な遷移。単体テストする）。
 *
 * pending（ロゴだけの場面。イントロ画面のボタンで選ぶのを待つ）→ crossing（群れが横切る）
 * → clearing（ロゴを消し、何も出さない間）→ done（ヒーローの文字）
 *
 * - pending → crossing: イントロ画面で「音ありで続行」か「音なしで続行」を選んだ（start。実装計画 5-3）
 * - crossing → clearing: 群れが画面を最も覆った（peak）。ロゴを消し始める
 * - crossing・clearing → done: 群れが横切り終えた（crossed。画面の上へ抜けてから少し待つ）。文字を見せ始める
 * - どちらからでも done: 閲覧者の操作やスキップのボタン（skip）、WebGL の準備が遅すぎる（timeout）、WebGL が使えなくなった（failed）
 */

export type HeroIntroState = 'pending' | 'crossing' | 'clearing' | 'done';
export type HeroIntroEvent = 'start' | 'peak' | 'crossed' | 'skip' | 'timeout' | 'failed';

export function nextHeroIntroState(state: HeroIntroState, event: HeroIntroEvent): HeroIntroState {
  if (state === 'done') return 'done';
  switch (event) {
    case 'start':
      return state === 'pending' ? 'crossing' : state;
    case 'peak':
      return state === 'crossing' ? 'clearing' : state;
    case 'crossed':
      return state === 'crossing' || state === 'clearing' ? 'done' : state;
    case 'skip':
    case 'timeout':
    case 'failed':
      return 'done';
  }
}

/** イントロ画面での選択。選ぶ前は null */
export type IntroChoice = 'sound' | 'silent' | null;
/** 導入を飛ばすきっかけになりうる操作。scroll はホイール・タッチでのスクロール・スクロールそのもの */
export type IntroInput = 'key' | 'pointer' | 'scroll';

/**
 * 閲覧者の操作で、導入を飛ばして文字の場面にするか（差分整理D47）。
 * - 選ぶ前: スクロールだけで飛ばす（キーとクリックは、イントロ画面のボタンを操作するのに使うため）
 * - 「音なしで続行」の後: どの操作でも飛ばす（音を出さないので、映像を最後まで見せる理由がない）
 * - 「音ありで続行」の後: 飛ばさない（映像を音楽に合わせるため）
 */
export function inputSkipsIntro(choice: IntroChoice, input: IntroInput): boolean {
  if (choice === 'sound') return false;
  if (choice === 'silent') return true;
  return input === 'scroll';
}

/** ヒーローの導入と WebGL の間でやりとりするイベント（document に送る） */
export const HERO_EVENTS = {
  /**
   * イントロ画面で、音あり・音なしを選んだ（hero-intro.ts が送る。detail は { sound: boolean }）。
   * スキップのボタンでは送らない（スキップは「音なし」と同じ扱い。差分整理D47）
   */
  choose: 'hero-intro:choose',
  /**
   * 群れを横切らせてよい（音楽が送る。差分整理D47）。「音ありで続行」では、Intro の決まった時刻に合わせて群れを横切らせるため、
   * hero-intro.ts はこれを待ってから群れを横切らせる
   */
  introCue: 'hero-intro:cue',
  /** ヒーローの文字を見せ始めた（hero-intro.ts が送る。音楽はここで Hero を鳴らし始める） */
  contentShown: 'hero-intro:content-shown',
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
  /** 群れの先頭が画面の上へ抜けた（webgl-boot.ts が送る） */
  crossingExit: 'hero-intro:crossing-exit',
  /** 群れが周回に入った（webgl-boot.ts が送る） */
  orbit: 'hero-intro:orbit',
} as const;
