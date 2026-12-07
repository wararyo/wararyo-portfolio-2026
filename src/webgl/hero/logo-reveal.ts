/*
 * 導入のロゴが現れるアニメーション（プログレッシブブラー。Figma の Intro1）。three にも DOM にも依存しない。
 *
 * 境目が左から右へイーズアウトで動く（始めは速く、終わりはゆっくり）。境目より左はくっきり、右は右へ行くほどぼけて薄くなる。
 * 同時に、ロゴ全体が少し左から今の位置へイーズアウトで動く。
 * ぼけの半径と薄くなり方はどちらもイーズインで変える（境目の近くはあまりぼけず薄くならず、右端の近くで急にぼけて消える）。
 * 境目の位置はロゴの幅に対する割合（0 = 左端、1 = 右端）で表す。
 */

export const LOGO_REVEAL = {
  /** WebGL のロゴに切り替えてから、現れ始めるまで（ミリ秒）。canvas のフェードイン（1秒）を待つ */
  delayMs: 1000,
  /** 現れるのにかかる時間（ミリ秒） */
  durationMs: 1200,
  /** いちばん強いぼけの半径（CSS のピクセル） */
  maxBlurCss: 24,
  /** 境目から、見えなくなるまでの幅（ロゴの幅に対する割合） */
  band: 0.4,
  /**
   * ぼけの半径のイーズインの強さ。半径 = いちばん強いぼけ × (境目からの距離 / band) ^ この値。
   * 1 なら一定の割合で強まり、大きいほど境目の近くはぼけず、右端で急にぼける（3 で半分の強さになるのは band の約 79%）
   */
  blurExponent: 2,
  /**
   * 薄くなり方のイーズインの強さ。不透明度 = 1 − (境目からの距離 / band) ^ この値。
   * 大きいほど、ぼけた部分が見えたまま残り、右端の近くで急に消える（3 で半分の濃さになるのは band の約 79%）
   */
  fadeExponent: 3,
  /**
   * 境目の動きのイーズアウトの強さ。進み具合 = 1 − (1 − 経過の割合) ^ この値。
   * 1 なら一定の速さ、大きいほど始めが速く、終わりがゆっくりになる
   */
  frontEaseExponent: 2,
  /** 現れ始めるときの、ロゴの位置のずれ（CSS のピクセル。負は左） */
  slideFromCss: -80,
  /** ロゴの位置の動きのイーズアウトの強さ（frontEaseExponent と同じ形） */
  slideEaseExponent: 3,
};

export interface LogoRevealTiming {
  delayMs: number;
  durationMs: number;
  band: number;
  frontEaseExponent: number;
  slideFromCss: number;
  slideEaseExponent: number;
}

/** 経過の割合（0〜1）。遅らせる間は 0、現れ終わったら 1 */
function revealTime(elapsedMs: number, timing: LogoRevealTiming): number {
  const progress = timing.durationMs > 0 ? (elapsedMs - timing.delayMs) / timing.durationMs : elapsedMs >= timing.delayMs ? 1 : 0;
  return Math.min(Math.max(progress, 0), 1);
}

/** イーズアウト（始めが速く、終わりがゆっくり）。exponent が 1 なら変えない */
export function easeOut(t: number, exponent: number): number {
  return 1 - (1 - t) ** exponent;
}

/**
 * 切り替えてからの時間（ミリ秒）から、境目の位置を求める。
 * 始めは -band（ロゴ全体が見えない）、終わりは 1（ロゴ全体がくっきり）。その間はイーズアウトで動く。
 */
export function logoRevealFront(elapsedMs: number, timing: LogoRevealTiming = LOGO_REVEAL): number {
  const t = easeOut(revealTime(elapsedMs, timing), timing.frontEaseExponent);
  return -timing.band + t * (1 + timing.band);
}

/** 切り替えてからの時間（ミリ秒）から、ロゴの位置のずれ（CSS のピクセル）を求める。終わりは 0 */
export function logoRevealSlideCss(elapsedMs: number, timing: LogoRevealTiming = LOGO_REVEAL): number {
  const t = easeOut(revealTime(elapsedMs, timing), timing.slideEaseExponent);
  return timing.slideFromCss * (1 - t);
}

/**
 * 切り替えてからの時間（ミリ秒）から、ロゴの現れ具合（0〜1）を求める。境目と同じイーズアウトで進む。
 * ロゴと一緒に現れるもの（画面下部のグラデーション、intro-glow.ts）の不透明度に使う
 */
export function logoRevealFade(elapsedMs: number, timing: LogoRevealTiming = LOGO_REVEAL): number {
  return easeOut(revealTime(elapsedMs, timing), timing.frontEaseExponent);
}

/** 現れ終わったか */
export function isLogoRevealed(elapsedMs: number, timing: LogoRevealTiming = LOGO_REVEAL): boolean {
  return elapsedMs >= timing.delayMs + timing.durationMs;
}

/** 現れ終わった状態の境目の位置 */
export const LOGO_REVEAL_COMPLETE_FRONT = 1;

export const LOGO_VERTEX_GLSL = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

/**
 * ロゴの板のフラグメントシェーダー。テクスチャはロゴのまわりに、いちばん強いぼけの分の透明な余白を持つ。
 * ぼかしは Vogel（黄金角）の円盤の 24 点。画素ごとに円盤を回して、複製の像ではなく細かい粒に見せる（orb-glsl.ts と同じ）。
 * 色はアルファで重み付けして平均する（透明な画素の色で縁が濁らないように）。
 */
export const LOGO_FRAGMENT_GLSL = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uOpacity;
  /** 境目の位置（ロゴの幅に対する割合） */
  uniform float uFront;
  uniform float uBand;
  uniform float uBlurExponent;
  uniform float uFadeExponent;
  /** いちばん強いぼけの半径（テクスチャの画素） */
  uniform float uMaxBlur;
  /** テクスチャの1画素の大きさ（UV） */
  uniform vec2 uTexel;
  /** テクスチャの中のロゴの範囲（UV。左、下、右、上） */
  uniform vec4 uLogoRect;
  varying vec2 vUv;

  void main() {
    float x = (vUv.x - uLogoRect.x) / max(uLogoRect.z - uLogoRect.x, 1e-6);
    float d = (x - uFront) / uBand;
    vec4 color;
    if (d <= 0.0) {
      color = texture2D(uMap, vUv);
    } else {
      float visibility = 1.0 - pow(min(d, 1.0), uFadeExponent);
      if (visibility <= 0.0) discard;
      float radius = uMaxBlur * pow(min(d, 1.0), uBlurExponent);
      float rotation = 6.28318531 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      vec4 sum = vec4(0.0);
      for (int i = 0; i < 24; i++) {
        float fi = float(i) + 0.5;
        float angle = fi * 2.39996323 + rotation;
        vec2 offset = vec2(cos(angle), sin(angle)) * sqrt(fi / 24.0) * radius * uTexel;
        vec4 tap = texture2D(uMap, vUv + offset);
        sum += vec4(tap.rgb * tap.a, tap.a);
      }
      color = sum.a > 0.0 ? vec4(sum.rgb / sum.a, sum.a / 24.0) : vec4(0.0);
      color.a *= visibility;
    }
    gl_FragColor = vec4(color.rgb, color.a * uOpacity);
    #include <colorspace_fragment>
  }
`;
