// 拍の時計（トランスポート。実装計画 5-4）。拍の位置と、AudioContext の時刻（秒）を相互に変える。
// Web Audio には触れない（単体テストする）。
//
// 将来、MameJog のジョグで止めたり早送りしたりするときは、ここに速さ（rate）を足し、
// 速さを変えた時刻を新しい基準（anchor）にして、区間ごとに直線で変える形にする（差分整理D46）。

import { MUSIC_BPM, secondsPerBeat } from './files.ts';

export class Transport {
  /** 基準の時刻（AudioContext の秒） */
  readonly anchorTime: number;
  /** 基準の時刻での拍の位置 */
  readonly anchorBeat: number;
  readonly bpm: number;

  constructor(anchorTime: number, anchorBeat = 0, bpm = MUSIC_BPM) {
    this.anchorTime = anchorTime;
    this.anchorBeat = anchorBeat;
    this.bpm = bpm;
  }

  get secondsPerBeat() {
    return secondsPerBeat(this.bpm);
  }

  beatToTime(beat: number) {
    return this.anchorTime + (beat - this.anchorBeat) * this.secondsPerBeat;
  }

  timeToBeat(time: number) {
    return this.anchorBeat + (time - this.anchorTime) / this.secondsPerBeat;
  }
}
