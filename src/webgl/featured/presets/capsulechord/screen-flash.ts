// CapsuleChord の画面の、拍に合わせて光る枠（純粋な関数。three にも DOM にも依存しない）。

export const SCREEN_FLASH = {
  bpm: 110,
  beatsPerBar: 4,
  /** 光ってから消えるまで（秒） */
  durationSec: 0.4,
  /** 小節の頭の色（RGB） */
  barHeadColor: [127, 110, 0] as const,
  /** ほかの拍の色（RGB） */
  beatColor: [127, 127, 127] as const,
};

/**
 * @param time 動き始めてからの秒
 * @returns 枠の色（0〜255 の整数）。光っていなければ null
 */
export function screenFlash(time: number): { color: [number, number, number] } | null {
  const beat = 60 / SCREEN_FLASH.bpm;
  const index = Math.floor(Math.max(time, 0) / beat);
  const t = Math.min(1, (time - index * beat) / SCREEN_FLASH.durationSec);
  const intensity = (1 - t) * (1 - t);
  const base = index % SCREEN_FLASH.beatsPerBar === 0 ? SCREEN_FLASH.barHeadColor : SCREEN_FLASH.beatColor;
  const color = base.map((c) => Math.round(c * intensity)) as [number, number, number];
  return color.every((c) => c === 0) ? null : { color };
}
