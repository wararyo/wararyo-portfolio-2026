/*
 * タッチのドラッグで、Featured の3Dモデルを傾ける（2026-12-11、差分整理D39を改めた）。
 *
 * - canvas の中央の円（直径は canvas の幅・高さの 60%）の中で触れたときだけ、ページをスクロールさせずに傾ける。
 *   円の外で触れたときは、いつもどおりスクロールする
 * - 最初に触れた位置からの差だけ傾ける。画面の幅の半分を動かすと、マウスで画面の端まで動かしたときの位置になる。
 *   傾く角度は、マウスの2倍（作品ごとの pointerTilt × TOUCH_TILT_SCALE）。マウスと同じでは、指で動かしても分かりにくかったため（2026-12-11、wararyoの要望）
 * - 指を離すと、元の向きへ戻る。戻る速さと追従の平滑は、マウスと同じ（ModelView の followFactor）
 * - 複数の指で触れたときは、最初の指だけに従う。2本目以降の指では向きを変えない。
 *   円の中では、ピンチでの拡大もしない（指が増えても、ページが拡大されて傾けている途中の指が外れないように）
 *
 * スクロールを止めるには touchstart で preventDefault するしかない（touch-action は要素全体にしか指定できない）ので、
 * Pointer Events ではなく Touch Events を使う。touchstart で止めると、そのタッチではスクロールも、
 * 互換のためのマウスのイベント（click など）も起きない。
 */

/** 傾ける操作を受ける円の直径（canvas の幅・高さに対する割合） */
export const TOUCH_AREA_DIAMETER = 0.6;

/** タッチで傾ける角度の倍率（マウスの何倍か） */
export const TOUCH_TILT_SCALE = 2;

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 点（CSS のピクセル、画面の左上から）が、矩形の中央の円の中にあるか。矩形が正方形でなければ、短い辺に合わせる */
export function isInTouchArea(x: number, y: number, rect: Rect, diameter = TOUCH_AREA_DIAMETER): boolean {
  const radius = (Math.min(rect.width, rect.height) * diameter) / 2;
  const dx = x - (rect.left + rect.width / 2);
  const dy = y - (rect.top + rect.height / 2);
  return dx * dx + dy * dy <= radius * radius;
}

/**
 * ドラッグの差を、マウスの位置と同じ形（画面の中央を 0、端を ±1。下が +y）にする。
 * マウスでは画面の中央から端までが 0 → 1 なので、画面の幅（高さ）の半分の差を 1 にする。±1 を超えた分は傾ける側で切る
 */
export function dragToPointer(
  start: { x: number; y: number },
  current: { x: number; y: number },
  viewport: { width: number; height: number },
): { x: number; y: number } {
  return {
    x: ((current.x - start.x) * 2) / viewport.width,
    y: ((current.y - start.y) * 2) / viewport.height,
  };
}

interface TouchTiltTarget {
  setPointer(x: number, y: number, tiltScale?: number): void;
}

/** canvas でタッチのドラッグを受ける。戻り値を呼ぶと外す */
export function attachTouchTilt(canvas: HTMLElement, target: TouchTiltTarget): () => void {
  /** 従っている指（最初に円の中で触れた指） */
  let tracking: { id: number; startX: number; startY: number } | null = null;

  const find = (list: TouchList, id: number) => {
    for (let i = 0; i < list.length; i += 1) if (list[i].identifier === id) return list[i];
    return null;
  };

  const handleStart = (event: TouchEvent) => {
    const rect = canvas.getBoundingClientRect();
    let inArea = false;
    for (let i = 0; i < event.changedTouches.length; i += 1) {
      const touch = event.changedTouches[i];
      if (!isInTouchArea(touch.clientX, touch.clientY, rect)) continue;
      inArea = true;
      if (!tracking) tracking = { id: touch.identifier, startX: touch.clientX, startY: touch.clientY };
    }
    // 傾けている間に増えた指も止める（ピンチでの拡大やスクロールで、傾けている指が外れないように）
    if (inArea || tracking) event.preventDefault();
  };

  const handleMove = (event: TouchEvent) => {
    if (!tracking) return;
    const touch = find(event.changedTouches, tracking.id);
    if (!touch) return;
    const p = dragToPointer(
      { x: tracking.startX, y: tracking.startY },
      { x: touch.clientX, y: touch.clientY },
      { width: window.innerWidth, height: window.innerHeight },
    );
    target.setPointer(p.x, p.y, TOUCH_TILT_SCALE);
  };

  const handleEnd = (event: TouchEvent) => {
    if (!tracking || !find(event.changedTouches, tracking.id)) return;
    tracking = null;
    // 倍率はそのままにして、同じ角度の大きさのまま中央へ戻す（戻る目標は 0 なので、倍率によらない）
    target.setPointer(0, 0, TOUCH_TILT_SCALE);
  };

  // touchstart で preventDefault するため、passive にしない。
  // タッチのイベントは、指が canvas の外へ出ても、触れ始めた要素に届き続ける
  canvas.addEventListener('touchstart', handleStart, { passive: false });
  canvas.addEventListener('touchmove', handleMove, { passive: true });
  canvas.addEventListener('touchend', handleEnd);
  canvas.addEventListener('touchcancel', handleEnd);
  return () => {
    canvas.removeEventListener('touchstart', handleStart);
    canvas.removeEventListener('touchmove', handleMove);
    canvas.removeEventListener('touchend', handleEnd);
    canvas.removeEventListener('touchcancel', handleEnd);
    if (tracking) target.setPointer(0, 0);
    tracking = null;
  };
}
