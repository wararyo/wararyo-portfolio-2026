// 音楽の再生（実装計画 5-4）。状態遷移（conductor.ts）の決定を、拍の時計（transport.ts）で時刻に直し、
// AudioBufferSourceNode で予約する。
//
// - ループの位置（loopEnd）は、ファイルの長さではなく、小節と BPM から計算した長さにする（境目に隙間を作らない）。
// - 行き先は境目の1小節前に決める。タイマーの遅れに備えて、COMMIT_LEAD_SEC だけ早めに決め、音は未来の時刻に予約する。
//   タイマーが大きく遅れて決める時刻を過ぎたら（タブが裏にあったときなど）、その境目では遷移せず、次の境目に回す。
// - Main から移るときは、境目の1小節前から行き先の曲を「最後の1小節」から鳴らし、1小節かけて入れ替える。
//   行き先の曲はループの終わりで頭に戻るので、境目でちょうどループの頭になる。

import {
  type ConductorInputs,
  type ConductorState,
  LEAD_BEATS,
  SILENT,
  type Track,
  type Transition,
  applyTransition,
  decideTransition,
  dueBoundary,
  onModalClose,
  onModalOpen,
  startFromSilence,
} from './conductor.ts';
import { MUSIC_FILES, type MusicId, barsToSeconds } from './files.ts';
import { COMMIT_LEAD_SEC, RESUME_DELAY_SEC, START_LEAD_SEC } from './timing.ts';
import { Transport } from './transport.ts';

interface Voice {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

/** 聞こえている曲。無音なら null。Intro は 'intro' */
export type Audible = Track | 'intro' | null;

/** 等パワーのクロスフェードの曲線の点の数 */
const FADE_CURVE_POINTS = 64;
/** 境目を見張る間隔（ミリ秒） */
const TICK_MS = 50;

export class MusicEngine {
  private state: ConductorState = SILENT;
  private readonly inputs: ConductorInputs = { zone: 'hero', modalOpen: false };
  private transport: Transport | null = null;
  private current: Voice | null = null;
  /** 行き先を決め終えた最後の境目（拍）。同じ境目で二度決めないように */
  private committedBoundary = -Infinity;
  /** 無音になる時刻（曲を止めると決めた境目）。これより前に鳴らし始めない */
  private silentFrom = 0;
  /** Hero を鳴らし始めてから true。それまでは、無音からの再開をしない */
  private started = false;
  private readonly buffers = new Map<MusicId, AudioBuffer>();
  private readonly master: GainNode;
  private readonly ticker: number;
  private resumeTimer = 0;
  private readonly notifyTimers = new Set<number>();
  readonly context: AudioContext;
  private readonly onAudible: (audible: Audible) => void;

  constructor(context: AudioContext, onAudible: (audible: Audible) => void = () => {}) {
    this.context = context;
    this.onAudible = onAudible;
    this.master = context.createGain();
    this.master.connect(context.destination);
    this.ticker = window.setInterval(() => this.tick(), TICK_MS);
  }

  setBuffer(id: MusicId, buffer: AudioBuffer) {
    this.buffers.set(id, buffer);
  }

  hasBuffer(id: MusicId) {
    return this.buffers.has(id);
  }

  /** Intro を when（AudioContext の秒）に鳴らす。曲の状態とは別に、1回だけ鳴らす */
  playIntro(when: number) {
    const buffer = this.buffers.get('intro');
    if (!buffer) return false;
    this.oneShot(buffer, when);
    this.notifyAt('intro', when);
    return true;
  }

  /**
   * 無音から鳴らし始める（表示している位置に応じて Hero か Outro。差分整理D46）。
   * @returns 鳴らし始めたか（曲を読み込み終えていなければ false）
   */
  start(when = this.context.currentTime + START_LEAD_SEC) {
    if (this.state.track !== null) return true;
    const next = startFromSilence(this.inputs, 0);
    const buffer = next.track && this.buffers.get(next.track);
    if (!next.track || !buffer) return false;
    window.clearTimeout(this.resumeTimer);
    when = Math.max(when, this.silentFrom);
    this.transport = new Transport(when, 0);
    this.state = next;
    this.committedBoundary = -Infinity;
    this.current = this.loopVoice(next.track, when, 0);
    this.started = true;
    this.notifyAt(next.track, when);
    return true;
  }

  setZone(zone: Track) {
    this.inputs.zone = zone;
  }

  setModalOpen(open: boolean) {
    if (open === this.inputs.modalOpen) return;
    this.inputs.modalOpen = open;
    this.state = open ? onModalOpen(this.state) : onModalClose(this.state);
    if (open) window.clearTimeout(this.resumeTimer);
    else if (this.state.track === null) this.scheduleResume();
  }

  /** 状態を読む（開発とテスト用） */
  get snapshot() {
    return { state: { ...this.state }, inputs: { ...this.inputs }, beat: this.transport?.timeToBeat(this.context.currentTime) ?? null };
  }

  dispose() {
    window.clearInterval(this.ticker);
    window.clearTimeout(this.resumeTimer);
    for (const timer of this.notifyTimers) window.clearTimeout(timer);
    this.notifyTimers.clear();
    try {
      this.current?.source.stop();
    } catch {
      // 始まる前に止めると例外になる環境がある
    }
    this.master.disconnect();
  }

  /** 境目の1小節前（の少し前）に、行き先を決めて予約する */
  private tick() {
    const transport = this.transport;
    if (!transport || this.state.track === null) return;
    const now = this.context.currentTime;
    const boundary = dueBoundary(this.state, transport.timeToBeat(now), this.committedBoundary, COMMIT_LEAD_SEC / transport.secondsPerBeat);
    if (boundary === null) return;
    this.committedBoundary = boundary;
    const transition = decideTransition(this.state, this.inputs, boundary);
    if (!transition || !this.schedule(transition, boundary, transport)) return;
    this.state = applyTransition(this.state, transition, boundary, this.inputs);
  }

  /** 遷移を予約する。行き先の曲を読み込み終えていなければ、遷移しない（false） */
  private schedule(transition: Transition, boundary: number, transport: Transport) {
    const boundaryTime = transport.beatToTime(boundary);
    const leadTime = transport.beatToTime(boundary - LEAD_BEATS);
    const old = this.current;
    const buffer = transition.to && this.buffers.get(transition.to);
    if (transition.to && !buffer) return false;

    const cymbal = this.buffers.get('cymbal');
    if (transition.cymbal && cymbal) this.oneShot(cymbal, leadTime);

    if (transition.to === null) {
      old?.source.stop(boundaryTime);
      this.current = null;
      this.silentFrom = boundaryTime;
      this.notifyAt(null, boundaryTime);
      // モーダルを閉じたまま無音になることはない（モーダルの中の Outro だけが止まる）が、念のため
      if (!this.inputs.modalOpen) this.scheduleResume();
      return true;
    }

    if (transition.crossfade && old) {
      const fade = boundaryTime - leadTime;
      // 行き先の曲の最後の1小節から鳴らし、境目でループの頭に戻す
      const offset = barsToSeconds(MUSIC_FILES[transition.to].bars - 1);
      this.current = this.loopVoice(transition.to, leadTime, offset, 0);
      this.current.gain.gain.setValueCurveAtTime(equalPowerCurve(true), leadTime, fade);
      old.gain.gain.setValueCurveAtTime(equalPowerCurve(false), leadTime, fade);
    } else {
      this.current = this.loopVoice(transition.to, boundaryTime, 0);
    }
    old?.source.stop(boundaryTime);
    this.notifyAt(transition.to, boundaryTime);
    return true;
  }

  /** 無音から、少し待って位置の曲に戻る（差分整理D46） */
  private scheduleResume() {
    if (!this.started) return;
    window.clearTimeout(this.resumeTimer);
    // 無音になってから（曲を止める境目がまだ先なら、その境目から）RESUME_DELAY_SEC 待つ
    const now = this.context.currentTime;
    const delay = Math.max(0, this.silentFrom - now) + RESUME_DELAY_SEC;
    this.resumeTimer = window.setTimeout(() => {
      if (this.state.track === null && !this.inputs.modalOpen) this.start();
    }, delay * 1000);
  }

  private loopVoice(id: Track, when: number, offset: number, initialGain = 1): Voice {
    const gain = this.context.createGain();
    gain.gain.value = initialGain;
    gain.connect(this.master);
    const source = this.context.createBufferSource();
    source.buffer = this.buffers.get(id)!;
    source.loop = true;
    source.loopStart = 0;
    source.loopEnd = barsToSeconds(MUSIC_FILES[id].bars);
    source.connect(gain);
    source.start(when, offset);
    source.addEventListener('ended', () => gain.disconnect(), { once: true });
    return { source, gain };
  }

  private oneShot(buffer: AudioBuffer, when: number) {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.connect(this.master);
    source.start(when);
    source.addEventListener('ended', () => source.disconnect(), { once: true });
  }

  /** 聞こえ始める時刻に知らせる */
  private notifyAt(audible: Audible, when: number) {
    const timer = window.setTimeout(
      () => {
        this.notifyTimers.delete(timer);
        this.onAudible(audible);
      },
      Math.max(0, (when - this.context.currentTime) * 1000),
    );
    this.notifyTimers.add(timer);
  }
}

/** 等パワーのフェードの曲線（fadeIn なら 0 → 1、でなければ 1 → 0） */
function equalPowerCurve(fadeIn: boolean) {
  const curve = new Float32Array(FADE_CURVE_POINTS);
  for (let i = 0; i < FADE_CURVE_POINTS; i++) {
    const x = i / (FADE_CURVE_POINTS - 1);
    curve[i] = fadeIn ? Math.sin((x * Math.PI) / 2) : Math.cos((x * Math.PI) / 2);
  }
  return curve;
}
