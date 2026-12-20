// Home の音楽（差分整理D46・D47、実装計画 5-4）。導入・表示している位置・作品のモーダルを、音楽の再生（engine.ts）につなぐ。
//
// - 導入（イントロ画面）があるときだけ動く（WebGL が使え、reduced-motion でないとき。差分整理D49）。
// - Intro はページを開いたらすぐ読み込んでおく（ユーザーの操作の前なので、OfflineAudioContext でデコードする）。
// - 「音ありで続行」で AudioContext を作り（ユーザーの操作の中で作るので、音を鳴らせる）、Intro を鳴らし、
//   INTRO_CROSSING_AT_SEC の後に群れを横切らせる合図を送る。ほかの曲はここで読み込み始める。
// - ヒーローの文字を見せ始めたら、Hero を鳴らし始める。
// - 聞こえている曲を <html data-music> に出す（E2E と確認用。intro・hero・main・outro・silent）。

import { HERO_EVENTS } from '../hero-intro-state.ts';
import type { Track } from './conductor.ts';
import { type Audible, MusicEngine } from './engine.ts';
import type { MusicId } from './files.ts';
import { loadMusic } from './sources.ts';
import { HERO_START_DELAY_SEC, INTRO_CROSSING_AT_SEC, START_LEAD_SEC } from './timing.ts';
import { type ZoneSection, zoneForView } from './zone.ts';

/** 表示している位置の境目の余裕（px） */
const ZONE_HYSTERESIS_PX = 48;
/** 位置ごとの曲を決めるセクション（ページの上から順） */
const ZONE_SELECTORS: Array<[string, Track]> = [
  ['[data-hero]', 'hero'],
  ['#featured', 'main'],
  ['#capabilities', 'main'],
  ['#archive', 'outro'],
];
const LATER_IDS: MusicId[] = ['hero', 'cymbal', 'main', 'outro'];

export function startMusic() {
  const root = document.documentElement;
  if (root.dataset.intro !== 'pending' || typeof AudioContext === 'undefined') return;

  // 操作の前に Intro をデコードしておく（AudioBuffer は context に結び付かない）
  const introBuffer = loadMusic(new OfflineAudioContext(2, 1, 48000), 'intro').catch((error: unknown) => {
    console.warn('Intro を読み込めなかった', error);
    return null;
  });

  let engine: MusicEngine | null = null;

  const onChoose = (event: Event) => {
    if (!(event as CustomEvent<{ sound: boolean }>).detail.sound) return;
    // ユーザーの操作（クリック）の中で同期して送られるので、ここで作れば音を鳴らせる
    const context = new AudioContext();
    void context.resume();
    const started = new MusicEngine(context, (audible: Audible) => {
      root.dataset.music = audible ?? 'silent';
    });
    engine = started;
    if (import.meta.env.DEV) (window as unknown as { __music?: MusicEngine }).__music = started;
    for (const id of LATER_IDS) {
      loadMusic(context, id)
        .then((buffer) => started.setBuffer(id, buffer))
        .catch((error: unknown) => console.warn(`${id} を読み込めなかった`, error));
    }
    void introBuffer.then((buffer) => {
      if (!buffer) {
        document.dispatchEvent(new CustomEvent(HERO_EVENTS.introCue));
        return;
      }
      started.setBuffer('intro', buffer);
      const when = context.currentTime + START_LEAD_SEC;
      started.playIntro(when);
      // 音が実際に聞こえるのは、出力の遅れの分だけ後になる
      const latency = context.outputLatency || context.baseLatency || 0;
      const delay = when + INTRO_CROSSING_AT_SEC + latency - context.currentTime;
      window.setTimeout(() => document.dispatchEvent(new CustomEvent(HERO_EVENTS.introCue)), Math.max(0, delay * 1000));
    });
    watchZone(started);
    watchModal(started);
  };

  const onContentShown = () => {
    const current = engine;
    if (!current) return;
    // Hero を読み込み終えていなければ、読み込み終えたときに鳴らし始める
    const when = current.context.currentTime + START_LEAD_SEC + HERO_START_DELAY_SEC;
    if (current.start(when)) return;
    const retry = window.setInterval(() => {
      if (current.start()) window.clearInterval(retry);
    }, 100);
  };

  document.addEventListener(HERO_EVENTS.choose, onChoose);
  document.addEventListener(HERO_EVENTS.contentShown, onContentShown, { once: true });
}

/** 表示している位置を見張り、求める曲を知らせる */
function watchZone(engine: MusicEngine) {
  const sections = ZONE_SELECTORS.flatMap(([selector, zone]) => {
    const element = document.querySelector<HTMLElement>(selector);
    return element ? [{ element, zone }] : [];
  });
  let zone: Track = 'hero';
  let frame = 0;
  const update = () => {
    frame = 0;
    const view: ZoneSection[] = sections.map(({ element, zone }) => ({ zone, top: element.getBoundingClientRect().top }));
    zone = zoneForView(view, window.innerHeight / 2, zone, ZONE_HYSTERESIS_PX);
    engine.setZone(zone);
  };
  const request = () => {
    if (!frame) frame = window.requestAnimationFrame(update);
  };
  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', request);
  update();
}

/** 作品のモーダルを開いている間を知らせる */
function watchModal(engine: MusicEngine) {
  document.addEventListener('work-modal:open', () => engine.setModalOpen(true));
  document.addEventListener('work-modal:close', () => engine.setModalOpen(false));
  engine.setModalOpen(document.querySelector('[data-work-modal]')?.matches('[open]') ?? false);
}
