// Home の音楽（差分整理D46・D47、実装計画 5-4）。導入・表示している位置・作品のモーダルを、音楽の再生（engine.ts）につなぐ。
//
// - 導入（イントロ画面）があるときだけ動く（WebGL が使え、reduced-motion でないとき。差分整理D49）。
// - Intro はページを開いたらすぐ読み込んでおく（ユーザーの操作の前なので、OfflineAudioContext でデコードする）。
// - 「音ありで続行」で AudioContext を作り（ユーザーの操作の中で作るので、音を鳴らせる）、Intro を鳴らし、
//   INTRO_CROSSING_AT_SEC の後に群れを横切らせる合図を送る。ほかの曲はここで読み込み始める。
// - ヒーローの文字を見せ始めたら、Hero を鳴らし始める。
// - 文字を見せ始めたら、音のオン／オフのボタンを出す（差分整理D49）。「音なしで続行」やスキップの後でも、ボタンでオンにできる。
//   オンにしたら無音から鳴らし始めるときと同じ規則で鳴らし、オフにしたらすべての音を止める。
// - タブが非表示の間は AudioContext ごと止め、表示に戻ったら続きから鳴らす。
// - 作品のモーダルで動画の再生が始まったら BGM を止め、モーダルを閉じるまで鳴らさない（差分整理D48）。
// - 聞こえている曲を <html data-music> に出す（E2E と確認用。intro・hero・main・outro・silent）。

import { HERO_EVENTS } from '../hero-intro-state.ts';
import { watchMediaPlayback } from '../media-playback.ts';
import { setSoundOn } from '../sound-permission.ts';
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
  const toggle = document.querySelector<HTMLButtonElement>('[data-sound-toggle]');

  const setOn = (on: boolean) => {
    setSoundOn(on);
    toggle?.setAttribute('aria-pressed', String(on));
  };

  /** 音を鳴らす準備をする。ユーザーの操作（クリック）の中で呼ぶ（そうしないと、ブラウザが音を鳴らさせない） */
  const createEngine = () => {
    if (engine) return engine;
    const context = new AudioContext();
    void context.resume();
    const created = new MusicEngine(context, (audible: Audible) => {
      root.dataset.music = audible ?? 'silent';
    });
    engine = created;
    if (import.meta.env.DEV) (window as unknown as { __music?: MusicEngine }).__music = created;
    for (const id of LATER_IDS) {
      loadMusic(context, id)
        .then((buffer) => created.setBuffer(id, buffer))
        .catch((error: unknown) => console.warn(`${id} を読み込めなかった`, error));
    }
    watchZone(created);
    watchModal(created);
    watchVisibility(created);
    return created;
  };

  const onChoose = (event: Event) => {
    if (!(event as CustomEvent<{ sound: boolean }>).detail.sound) {
      setOn(false);
      return;
    }
    // ユーザーの操作（クリック）の中で同期して送られるので、ここで作れば音を鳴らせる
    const created = createEngine();
    const context = created.context;
    setOn(true);
    void introBuffer.then((buffer) => {
      if (!buffer) {
        document.dispatchEvent(new CustomEvent(HERO_EVENTS.introCue));
        return;
      }
      created.setBuffer('intro', buffer);
      const when = context.currentTime + START_LEAD_SEC;
      created.playIntro(when);
      // 音が実際に聞こえるのは、出力の遅れの分だけ後になる
      const latency = context.outputLatency || context.baseLatency || 0;
      const delay = when + INTRO_CROSSING_AT_SEC + latency - context.currentTime;
      window.setTimeout(() => document.dispatchEvent(new CustomEvent(HERO_EVENTS.introCue)), Math.max(0, delay * 1000));
    });
  };

  const onContentShown = () => {
    if (toggle) toggle.hidden = false;
    if (engine?.isEnabled) startWhenLoaded(engine, engine.context.currentTime + START_LEAD_SEC + HERO_START_DELAY_SEC);
  };

  const onToggle = () => {
    const on = !(engine?.isEnabled ?? false);
    if (on) {
      const created = createEngine();
      void created.context.resume();
      created.setEnabled(true);
      startWhenLoaded(created);
    } else {
      engine?.setEnabled(false);
    }
    setOn(on);
  };

  document.addEventListener(HERO_EVENTS.choose, onChoose);
  document.addEventListener(HERO_EVENTS.contentShown, onContentShown, { once: true });
  toggle?.addEventListener('click', onToggle);
}

/** 鳴らし始める。曲を読み込み終えていなければ、読み込み終えたときに鳴らし始める */
function startWhenLoaded(engine: MusicEngine, when?: number) {
  if (engine.start(when)) return;
  const retry = window.setInterval(() => {
    if (!engine.isEnabled || engine.start()) window.clearInterval(retry);
  }, 100);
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

/** 作品のモーダルを開いている間と、その中で動画の再生が始まったことを知らせる */
function watchModal(engine: MusicEngine) {
  const modal = document.querySelector<HTMLElement>('[data-work-modal]');
  let stopWatching: (() => void) | null = null;
  const open = () => {
    engine.setModalOpen(true);
    // 中身は開くたびに差し替わるので、見張り直す
    stopWatching?.();
    stopWatching = modal ? watchMediaPlayback(modal, () => engine.stopForMedia()) : null;
  };
  const close = () => {
    stopWatching?.();
    stopWatching = null;
    engine.setModalOpen(false);
  };
  document.addEventListener('work-modal:open', open);
  document.addEventListener('work-modal:close', close);
  if (modal?.matches('[open]')) open();
}

/** タブが非表示の間は止め、表示に戻ったら続きから鳴らす（拍の時計も一緒に止まる） */
function watchVisibility(engine: MusicEngine) {
  const sync = () => {
    if (document.hidden) void engine.context.suspend();
    else void engine.context.resume();
  };
  document.addEventListener('visibilitychange', sync);
  sync();
}
