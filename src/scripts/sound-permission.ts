// 音ありで自動再生してよいか（差分整理D43）。
// イントロ画面で「音ありで続行」を選ぶと、ブラウザがこのページでの音の再生を許す。
// イントロ画面と音の設定はPhase 5で入れるので、それまでは常に false を返す。
// Phase 5では、このページで「音あり」が選ばれていて、音がオンのときに true を返すようにする。

export function canAutoplayWithSound(): boolean {
  return false;
}
