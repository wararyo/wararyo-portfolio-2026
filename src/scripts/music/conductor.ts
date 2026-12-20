// BGM の状態遷移（差分整理D46、実装計画 5-4）。DOM にも Web Audio にも触れない純粋な関数（単体テストする）。
// 時間は秒ではなく拍で扱う。
//
// - 表示している位置（zone）に応じて、Hero・Main・Outro を鳴らす。
// - 作品のモーダルを開いている間は Outro。モーダルの中の Outro は1ループで終わり、無音になる。
// - 遷移は、曲の「境目」で行う。境目は、Hero と Outro は曲の頭から2小節ごと、Main は4小節ごとの小節頭。
//   境目の1小節前（LEAD_BEATS）に、行き先を決める。
//   ただし、モーダルの中の Outro を止める（無音にする）のは、ループの終わり（4小節ごと）だけ。
// - 無音から直接 Main へは移らない。Main の位置でも、無音からは Hero を鳴らす。
// - 曲から曲への遷移では SuspendedCymbal を鳴らす（無音との間では鳴らさない）。
// - Main から移るときは、1小節のクロスフェードにする。

import { BEATS_PER_BAR, MUSIC_FILES } from './files.ts';

/** ループする BGM */
export type Track = 'hero' | 'main' | 'outro';
/** 表示している位置が求める曲 */
export type Zone = Track;

export interface ConductorState {
  /** 鳴っている曲。無音なら null */
  track: Track | null;
  /** 鳴っている曲の頭の拍の位置（ループの境目はここから数える） */
  startBeat: number;
  /** 作品のモーダルの中で Outro を鳴らしている（ループの終わりで無音にする） */
  modalOutro: boolean;
}

export interface ConductorInputs {
  zone: Zone;
  modalOpen: boolean;
}

/** 遷移 */
export interface Transition {
  /** 行き先の曲。無音なら null */
  to: Track | null;
  /** 遷移の1小節前から SuspendedCymbal を鳴らすか */
  cymbal: boolean;
  /** 境目の1小節前から、行き先の曲の最後の1小節を重ね、1小節かけて入れ替えるか（Main から移るとき） */
  crossfade: boolean;
}

/** 境目の間隔（拍）。Hero と Outro は2小節、Main は4小節 */
export const BOUNDARY_BEATS: Record<Track, number> = {
  hero: 2 * BEATS_PER_BAR,
  main: 4 * BEATS_PER_BAR,
  outro: 2 * BEATS_PER_BAR,
};

/** 曲の1ループの長さ（拍） */
const loopBeats = (track: Track) => MUSIC_FILES[track].bars * BEATS_PER_BAR;

/** 境目の何拍前に行き先を決めるか（1小節。シンバルとクロスフェードを1小節前から始めるため） */
export const LEAD_BEATS = BEATS_PER_BAR;

export const SILENT: ConductorState = { track: null, startBeat: 0, modalOutro: false };

/**
 * まだ行き先を決めていない、次の境目（拍）。
 * 行き先は境目の LEAD_BEATS 前に決めるので、それを過ぎた境目は次に回す
 * （境目まで1小節を切ってから遷移が決まったときは、次の境目に回す）。
 */
export function nextCommitBoundary(state: ConductorState, beat: number): number | null {
  if (state.track === null) return null;
  const step = BOUNDARY_BEATS[state.track];
  const k = Math.max(1, Math.ceil((beat + LEAD_BEATS - state.startBeat) / step - 1e-9));
  return state.startBeat + k * step;
}

/**
 * 今、行き先を決めるべき境目。まだなら null。
 * 決める時刻（境目の LEAD_BEATS 前）をまだ過ぎていない最初の境目を選び、その決める時刻の commitLeadBeats 前になったら返す。
 * 決める時刻を過ぎていた（タイマーが遅れた）境目は飛ばし、もう決めた境目（committed）は二度返さない
 * @param beat 今の拍の位置
 * @param committed 最後に決めた境目
 * @param commitLeadBeats 決める時刻より、どれだけ早めに決めるか（拍）
 */
export function dueBoundary(state: ConductorState, beat: number, committed: number, commitLeadBeats: number): number | null {
  const boundary = nextCommitBoundary(state, Math.max(beat, committed - LEAD_BEATS + 1e-6));
  if (boundary === null) return null;
  return beat >= boundary - LEAD_BEATS - commitLeadBeats ? boundary : null;
}

/** 今の入力で、次に鳴らしたい曲 */
export function desiredTrack(state: ConductorState, inputs: ConductorInputs): Track | null {
  if (inputs.modalOpen) return state.track === 'outro' && state.modalOutro ? null : 'outro';
  return inputs.zone;
}

/**
 * 境目の1小節前に、境目での遷移を決める。遷移しないなら null。
 * 無音にするのは、ループの終わりの境目だけ（モーダルの中の Outro は1ループ鳴らす）
 */
export function decideTransition(state: ConductorState, inputs: ConductorInputs, boundary: number): Transition | null {
  if (state.track === null) return null;
  const to = desiredTrack(state, inputs);
  if (to === state.track) return null;
  if (to === null && (boundary - state.startBeat) % loopBeats(state.track) !== 0) return null;
  return { to, cymbal: to !== null, crossfade: state.track === 'main' && to !== null };
}

/** 境目で遷移した後の状態 */
export function applyTransition(state: ConductorState, transition: Transition | null, boundary: number, inputs: ConductorInputs): ConductorState {
  if (!transition) return state;
  if (transition.to === null) return SILENT;
  return { track: transition.to, startBeat: boundary, modalOutro: transition.to === 'outro' && inputs.modalOpen };
}

/** 無音から鳴らし始めるときの曲。Main へは直接移らず、Hero から始める。モーダルの中では Outro（1ループで終わる） */
export function startFromSilence(inputs: ConductorInputs, startBeat: number): ConductorState {
  if (inputs.modalOpen) return { track: 'outro', startBeat, modalOutro: true };
  return { track: inputs.zone === 'main' ? 'hero' : inputs.zone, startBeat, modalOutro: false };
}

/** モーダルを開いた。Outro が鳴っていれば、そのループの終わりで止める */
export function onModalOpen(state: ConductorState): ConductorState {
  return state.track === 'outro' ? { ...state, modalOutro: true } : state;
}

/** モーダルを閉じた。Outro を止める予定を取り消す（次の境目で位置の曲へ移る） */
export function onModalClose(state: ConductorState): ConductorState {
  return state.modalOutro ? { ...state, modalOutro: false } : state;
}
