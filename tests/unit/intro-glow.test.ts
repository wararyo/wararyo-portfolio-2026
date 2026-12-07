import { describe, expect, it } from 'vitest';
import {
  INTRO_GLOW,
  INTRO_GLOW_FRAGMENT_GLSL,
  introGlowBackGradientCss,
  introGlowFrontGradientCss,
  introGlowOpacity,
} from '../../src/webgl/hero/intro-glow.ts';

describe('ロゴの場面の画面下部のグラデーション', () => {
  it('WebGL でロゴを描いている間は、ロゴの現れ具合に合わせて現れる', () => {
    const at = (logoReveal: number) =>
      introGlowOpacity({ logoActive: true, logoReveal, logoSvgOpacity: 0, wrapperOpacity: 1 });
    expect(at(0)).toBe(0);
    expect(at(0.4)).toBeCloseTo(0.4);
    expect(at(1)).toBe(1);
  });

  it('文字の場面へ移るときは、ロゴの入れ物と一緒に消える', () => {
    expect(introGlowOpacity({ logoActive: true, logoReveal: 1, logoSvgOpacity: 0, wrapperOpacity: 0.3 })).toBeCloseTo(0.3);
    expect(introGlowOpacity({ logoActive: true, logoReveal: 1, logoSvgOpacity: 0, wrapperOpacity: 0 })).toBe(0);
  });

  it('WebGL のロゴを描く前（導入の pending で DOM のロゴを隠している間）は出さない', () => {
    expect(introGlowOpacity({ logoActive: false, logoReveal: 0, logoSvgOpacity: 0, wrapperOpacity: 1 })).toBe(0);
  });

  it('「戻る」の場面やロゴを DOM で見せるときは、DOM のロゴの見え方に従う', () => {
    expect(introGlowOpacity({ logoActive: false, logoReveal: 0, logoSvgOpacity: 1, wrapperOpacity: 1 })).toBe(1);
    expect(introGlowOpacity({ logoActive: false, logoReveal: 0, logoSvgOpacity: 1, wrapperOpacity: 0.5 })).toBeCloseTo(0.5);
  });

  it('文字の場面では出さない', () => {
    expect(introGlowOpacity({ logoActive: false, logoReveal: 0, logoSvgOpacity: 1, wrapperOpacity: 0 })).toBe(0);
  });

  it('不正な値は 0〜1 に収める', () => {
    expect(introGlowOpacity({ logoActive: false, logoReveal: 0, logoSvgOpacity: Number.NaN, wrapperOpacity: 1 })).toBe(0);
    expect(introGlowOpacity({ logoActive: true, logoReveal: 2, logoSvgOpacity: 0, wrapperOpacity: 1 })).toBe(1);
  });

  it('CSS のグラデーションは、すべての色の止まりを順に含む', () => {
    const front = introGlowFrontGradientCss();
    expect(front.startsWith('linear-gradient(to right,')).toBe(true);
    let last = -1;
    for (const { color } of INTRO_GLOW.front.stops) {
      const index = front.indexOf(color);
      expect(index).toBeGreaterThan(last);
      last = index;
    }
    const back = introGlowBackGradientCss();
    expect(back).toMatch(/^linear-gradient\(to top, rgb\(255 255 255 \/ 0\.85\) 0%/);
    expect(back).toMatch(/rgb\(255 255 255 \/ 0\) 100%\)$/);
  });

  it('シェーダーに、すべての色の止まりが埋め込まれている', () => {
    expect(INTRO_GLOW_FRAGMENT_GLSL.match(/vec3\(/g)?.length).toBeGreaterThanOrEqual(INTRO_GLOW.front.stops.length);
    expect(INTRO_GLOW_FRAGMENT_GLSL).not.toContain('NaN');
  });
});
