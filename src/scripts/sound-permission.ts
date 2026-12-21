// 音ありで自動再生してよいか（差分整理D43・D49）。
// このページで音がオンのとき（イントロ画面で「音ありで続行」を選んだか、音のボタンでオンにしたとき）に true。
// どちらもユーザーの操作なので、ブラウザがこのページでの音の再生を許している。
// 音の状態は、音楽（scripts/music/start-music.ts）が setSoundOn で知らせる。

let soundOn = false;

export function setSoundOn(on: boolean) {
  soundOn = on;
}

export function canAutoplayWithSound(): boolean {
  return soundOn;
}
