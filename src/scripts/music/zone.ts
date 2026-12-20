// 表示している位置から、求める曲を決める（差分整理D46、実装計画 5-4）。DOM に触れない（単体テストする）。
// 画面の中央の線にかかっているセクションで決める。境目では少し余裕（hysteresis）を持たせ、
// 中央の線が境目の上下 hysteresis の範囲にある間は、今の曲を変えない（行ったり来たりしても切り替わり続けないように）。

import type { Zone } from './conductor.ts';

export interface ZoneSection {
  zone: Zone;
  /** 画面の上端からの、セクションの上端の位置（px） */
  top: number;
}

/** 中央の線の位置 y にあるセクションの曲。最初のセクションより上は最初の、最後のセクションより下は最後の曲 */
function zoneAt(sections: readonly ZoneSection[], y: number): Zone {
  let zone = sections[0].zone;
  for (const section of sections) {
    if (section.top <= y) zone = section.zone;
  }
  return zone;
}

/**
 * @param sections ページの上から順のセクション
 * @param centerY 画面の中央の線の位置（px）
 * @param current 今の曲
 * @param hysteresis 境目の余裕（px）
 */
export function zoneForView(sections: readonly ZoneSection[], centerY: number, current: Zone, hysteresis: number): Zone {
  if (sections.length === 0) return current;
  const above = zoneAt(sections, centerY - hysteresis);
  const below = zoneAt(sections, centerY + hysteresis);
  return above === below ? above : current;
}
