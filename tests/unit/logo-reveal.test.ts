import { describe, expect, it } from 'vitest';
import {
  easeOut,
  isLogoRevealed,
  LOGO_REVEAL,
  logoRevealFade,
  logoRevealFront,
  logoRevealSlideCss,
} from '../../src/webgl/hero/logo-reveal.ts';

describe('ロゴが現れるアニメーション', () => {
  const { delayMs, durationMs, band, slideFromCss } = LOGO_REVEAL;

  it('始まるまでは、境目が左端の外にあり（ロゴ全体が見えない）、ロゴは左にずれている', () => {
    expect(logoRevealFront(0)).toBeCloseTo(-band);
    expect(logoRevealFront(delayMs)).toBeCloseTo(-band);
    expect(logoRevealSlideCss(delayMs)).toBeCloseTo(slideFromCss);
  });

  it('境目はイーズアウトで動き（始めが速く、終わりがゆっくり）、現れ終わったら右端で止まる', () => {
    const at = (ratio: number) => logoRevealFront(delayMs + durationMs * ratio);
    expect(at(0.25) - at(0)).toBeGreaterThan(at(0.5) - at(0.25));
    expect(at(0.5) - at(0.25)).toBeGreaterThan(at(0.75) - at(0.5));
    expect(at(0.75) - at(0.5)).toBeGreaterThan(at(1) - at(0.75));
    for (let ratio = 0.1; ratio <= 1; ratio += 0.1) expect(at(ratio)).toBeGreaterThan(at(ratio - 0.1));
    expect(at(1)).toBeCloseTo(1);
    expect(logoRevealFront(delayMs + durationMs * 10)).toBeCloseTo(1);
  });

  it('ロゴの位置のずれはイーズアウトで 0 に近づき、現れ終わったら 0', () => {
    const at = (ratio: number) => logoRevealSlideCss(delayMs + durationMs * ratio);
    expect(at(0.5) - at(0)).toBeGreaterThan(at(1) - at(0.5));
    expect(at(1)).toBeCloseTo(0);
    expect(logoRevealSlideCss(delayMs + durationMs * 10)).toBeCloseTo(0);
  });

  it('イーズアウトは 0 で 0、1 で 1。強さ 1 なら変えない', () => {
    expect(easeOut(0, 3)).toBe(0);
    expect(easeOut(1, 3)).toBe(1);
    expect(easeOut(0.3, 1)).toBeCloseTo(0.3);
    expect(easeOut(0.5, 3)).toBeGreaterThan(0.5);
  });

  it('現れ具合は、遅らせる間は 0、現れ終わったら 1 で、その間は増え続ける', () => {
    expect(logoRevealFade(0)).toBe(0);
    expect(logoRevealFade(delayMs)).toBe(0);
    const at = (ratio: number) => logoRevealFade(delayMs + durationMs * ratio);
    for (let ratio = 0.1; ratio <= 1; ratio += 0.1) expect(at(ratio)).toBeGreaterThan(at(ratio - 0.1));
    expect(at(1)).toBeCloseTo(1);
    expect(logoRevealFade(delayMs + durationMs * 10)).toBe(1);
  });

  it('現れ終わったかを返す', () => {
    expect(isLogoRevealed(delayMs + durationMs - 1)).toBe(false);
    expect(isLogoRevealed(delayMs + durationMs)).toBe(true);
  });

  it('時間を 0 にすると、遅らせた後すぐに現れ終わる', () => {
    const timing = { ...LOGO_REVEAL, delayMs: 100, durationMs: 0 };
    expect(logoRevealFront(99, timing)).toBeCloseTo(-band);
    expect(logoRevealFront(100, timing)).toBeCloseTo(1);
    expect(logoRevealSlideCss(100, timing)).toBeCloseTo(0);
  });
});
