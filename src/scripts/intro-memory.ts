// イントロを見たことがあるかの記録（差分整理D7・2.1、実装計画 5-3）。
// 「音ありで続行」か「音なしで続行」を選んだら記録し、次から「スキップ」を出す。
// 音の設定は記録しない（スキップは「音なし」と同じ扱い。差分整理D47）。
// localStorage が使えない環境（プライベートブラウズの一部など）では、毎回スキップなしでイントロを出す。

const KEY = 'wararyo:intro-seen';

export function hasSeenIntro(): boolean {
  try {
    return window.localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function rememberIntroSeen() {
  try {
    window.localStorage.setItem(KEY, '1');
  } catch {
    // 記録できなくても、イントロは進める
  }
}
