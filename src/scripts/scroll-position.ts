// モーダルを開く前のスクロール位置を覚えておき、閉じたあとに戻す。
//
// ブラウザの戻るでモーダルを閉じるとき、戻り先の履歴のURLに `#featured` などのフラグメントが付いていると、
// ブラウザが popstate の少し後（Chromiumで約70ms後）から、その要素へ scroll-behavior: smooth で動き出す。
// モーダルは背後のページを動かさない前提なので、ページから開く前の位置を指定する。指定すると、ブラウザのこの動きは起きない
// （Chromiumで確かめた。E2Eの「URLに # の付いた履歴へ戻って閉じても…」）。念のため次のフレームでも指定し直す。

/** 今のスクロール位置を覚え、その位置へ戻す関数を返す。モーダルで背後のスクロールを止める前に呼ぶ */
export function saveScrollPosition(): () => void {
  const left = window.scrollX;
  const top = window.scrollY;
  return () => {
    // html の scroll-behavior: smooth に関係なく、すぐに戻す
    const restore = () => window.scrollTo({ left, top, behavior: 'instant' });
    restore();
    requestAnimationFrame(restore);
  };
}
