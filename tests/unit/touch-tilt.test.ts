import { describe, expect, it } from 'vitest';
import { pointerTiltAngles } from '../../src/webgl/featured/framing.ts';
import { dragToPointer, isInTouchArea, TOUCH_AREA_DIAMETER, TOUCH_TILT_SCALE } from '../../src/webgl/featured/touch-tilt.ts';

describe('タッチで傾ける円', () => {
  const rect = { left: 100, top: 200, width: 400, height: 400 };

  it('直径は canvas の 60%', () => {
    expect(TOUCH_AREA_DIAMETER).toBe(0.6);
  });

  it('中央の円の中だけを受ける', () => {
    expect(isInTouchArea(300, 400, rect)).toBe(true);
    // 半径は 120px
    expect(isInTouchArea(300 + 119, 400, rect)).toBe(true);
    expect(isInTouchArea(300 + 121, 400, rect)).toBe(false);
    expect(isInTouchArea(300, 400 - 121, rect)).toBe(false);
    // 円の外の角（矩形の中だが円の外）
    expect(isInTouchArea(300 + 100, 400 + 100, rect)).toBe(false);
    expect(isInTouchArea(110, 210, rect)).toBe(false);
  });

  it('正方形でなければ、短い辺に合わせる', () => {
    const wide = { left: 0, top: 0, width: 800, height: 400 };
    expect(isInTouchArea(400 + 119, 200, wide)).toBe(true);
    expect(isInTouchArea(400 + 121, 200, wide)).toBe(false);
  });
});

describe('ドラッグの差から傾ける量', () => {
  const viewport = { width: 400, height: 800 };

  it('触れた位置では傾けない', () => {
    expect(dragToPointer({ x: 120, y: 300 }, { x: 120, y: 300 }, viewport)).toEqual({ x: 0, y: 0 });
  });

  it('画面の幅・高さの半分を動かすと、マウスで画面の中央から端まで動かしたときと同じになる', () => {
    expect(dragToPointer({ x: 100, y: 100 }, { x: 300, y: 500 }, viewport)).toEqual({ x: 1, y: 1 });
    expect(dragToPointer({ x: 300, y: 500 }, { x: 200, y: 300 }, viewport)).toEqual({ x: -0.5, y: -0.5 });
  });

  it('それより大きく動かしても、画面の端に置いたときより傾かない', () => {
    const far = dragToPointer({ x: 0, y: 0 }, { x: 1000, y: 0 }, viewport);
    expect(pointerTiltAngles(3.4, far)).toEqual(pointerTiltAngles(3.4, { x: 1, y: 0 }));
  });

  it('タッチで傾く角度は、マウスの2倍', () => {
    expect(TOUCH_TILT_SCALE).toBe(2);
    const touch = pointerTiltAngles(3.4 * TOUCH_TILT_SCALE, { x: 1, y: 1 });
    const mouse = pointerTiltAngles(3.4, { x: 1, y: 1 });
    expect(touch.x).toBeCloseTo(mouse.x * 2, 10);
    expect(touch.z).toBeCloseTo(mouse.z * 2, 10);
  });
});
