// BGM と SE の素材の定義（差分整理D46、実装計画 Phase 5）。
// 配信用のファイルは scripts/encode-audio.ts で src/assets/audio/ に書き出す。

/** すべての曲の BPM（1分間の拍の数） */
export const MUSIC_BPM = 102;
/** 1小節の拍の数（4/4拍子） */
export const BEATS_PER_BAR = 4;
/** 素材の標本化周波数（Hz） */
export const MUSIC_SAMPLE_RATE = 48000;

export type MusicId = 'intro' | 'hero' | 'main' | 'outro' | 'cymbal';

export interface MusicFile {
  /** 元の WAV のファイル名 */
  source: string;
  /** 曲の長さ（小節）。ループの位置はこれと BPM から計算する（ファイルの長さは使わない） */
  bars: number;
  /** ループするか */
  loop: boolean;
}

export const MUSIC_FILES: Record<MusicId, MusicFile> = {
  intro: { source: 'Intro.wav', bars: 2.5, loop: false },
  hero: { source: 'Hero.wav', bars: 4, loop: true },
  main: { source: 'Main.wav', bars: 16, loop: true },
  outro: { source: 'Outro.wav', bars: 4, loop: true },
  cymbal: { source: 'SuspendedCymbal.wav', bars: 4, loop: false },
};

/** 拍の長さ（秒） */
export const secondsPerBeat = (bpm = MUSIC_BPM) => 60 / bpm;

/** 小節の数を秒に直す */
export const barsToSeconds = (bars: number, bpm = MUSIC_BPM) => bars * BEATS_PER_BAR * secondsPerBeat(bpm);

/** 小節の数を、素材の標本化周波数でのサンプル数に直す（端数は四捨五入） */
export const barsToSamples = (bars: number, sampleRate = MUSIC_SAMPLE_RATE, bpm = MUSIC_BPM) =>
  Math.round(barsToSeconds(bars, bpm) * sampleRate);
