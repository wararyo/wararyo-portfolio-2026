import { describe, expect, it } from 'vitest';
import { BLUR_FULL_AT, blurTarget, stepBlur } from '../../src/scripts/backdrop-blur.ts';

describe('背景のぼかしの目標', () => {
  it('スクロール量が 0 ではぼかさない', () => {
    expect(blurTarget(0, 900)).toBe(0);
  });

  it('80lvh までスクロールするにつれて強まり、そこから先は最も強いまま', () => {
    expect(BLUR_FULL_AT).toBe(0.8);
    expect(blurTarget(360, 900)).toBeCloseTo(0.5, 10);
    expect(blurTarget(720, 900)).toBe(1);
    expect(blurTarget(5000, 900)).toBe(1);
  });

  it('負のスクロール量（iOS の引っ張り）や高さ 0 では、ぼかさない', () => {
    expect(blurTarget(-50, 900)).toBe(0);
    expect(blurTarget(100, 0)).toBe(0);
  });
});

describe('ぼかしの追従', () => {
  it('目標へ少しずつ近づき、行き過ぎない', () => {
    let p = 0;
    let previous = 0;
    for (let i = 0; i < 10; i += 1) {
      p = stepBlur(p, 1, 1 / 60);
      expect(p).toBeGreaterThan(previous);
      expect(p).toBeLessThanOrEqual(1);
      previous = p;
    }
    expect(p).toBeLessThan(1);
  });

  it('フレームレートによらず、同じ時間なら同じ強さになる', () => {
    let at30 = 0;
    let at60 = 0;
    for (let i = 0; i < 6; i += 1) at30 = stepBlur(at30, 1, 1 / 30);
    for (let i = 0; i < 12; i += 1) at60 = stepBlur(at60, 1, 1 / 60);
    expect(at30).toBeCloseTo(at60, 10);
  });

  it('十分に近づいたら、目標そのものになって止まる', () => {
    let p = 0;
    for (let i = 0; i < 600 && p !== 1; i += 1) p = stepBlur(p, 1, 1 / 60);
    expect(p).toBe(1);
    expect(stepBlur(0.5, 0.5, 1 / 60)).toBe(0.5);
  });
});
