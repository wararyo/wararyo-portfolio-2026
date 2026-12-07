/*
 * 導入のロゴの場面の、画面下部のグラデーション（Figma の Intro1。差分整理D37）。three にも DOM にも依存しない。
 *
 * 2つの層からなる。
 * - 後方: 下が白で、上へ向かって透明になる縦のグラデーション
 * - 前方: 横向きのグラデーションの矩形を、強くぼかしたもの（下端の少し上から下を覆う）
 *
 * 同じ形を2か所で描く。WebGL のときは画面全体の板として描き（intro-glow-plane.ts）、Orb と群れを手前に通し、
 * Constellation（点と線）より手前に見せる。
 * WebGL がないときやロゴを DOM で見せるときは、HomeBackdrop.astro の DOM の層（CSS のグラデーションと blur()）で描く。
 * 値はこのファイルにだけ置き、DOM の層には HomeBackdrop.astro がインラインのスタイルで渡す。
 *
 * 見え方は大きなロゴの見え方に従う（introGlowOpacity）。ロゴと一緒に現れ、ロゴと一緒に消える。
 */

/**
 * 形の値。長さは CSS のピクセル。
 * Figma の書き出し（docs/design/figma/intro-1.png、1440×960）の色を測って合わせた仮の値（2026-12-07）
 */
export const INTRO_GLOW = {
  front: {
    /** 色の止まり（左から右。位置は矩形の幅に対する割合） */
    stops: [
      { at: 0, color: '#678d3d' },
      { at: 0.25, color: '#59c500' },
      { at: 0.5, color: '#e9e900' },
      { at: 0.75, color: '#ffa900' },
      { at: 1, color: '#e88544' },
    ],
    /** 矩形の左右の端の、画面の左右の端からの距離 */
    insetInline: 20,
    /** 矩形の上辺の、画面の下端からの高さ。矩形は画面の下の外まで伸ばす */
    top: 20,
    /** ぼかしの標準偏差（CSS の blur() に渡す値と同じ） */
    blur: 120,
    opacity: 1,
  },
  back: {
    /** 白の不透明度の止まり（下端からの高さの順）。最後の止まりより上は透明 */
    stops: [
      { height: 0, alpha: 0.85 },
      { height: 180, alpha: 0.72 },
      { height: 260, alpha: 0.5 },
      { height: 360, alpha: 0 },
    ],
  },
} as const;

/** 前方の矩形を、画面の下の外へ伸ばす長さ（ぼかしで下端が見えないよう、ぼかしの4倍より長くする） */
export const INTRO_GLOW_FRONT_OVERHANG = INTRO_GLOW.front.blur * 4;

export interface IntroGlowVisibilityInput {
  /** WebGL でロゴを描いているか（logo-plane.ts） */
  logoActive: boolean;
  /** WebGL のロゴの現れ具合（0〜1） */
  logoReveal: number;
  /** DOM のロゴ（SVG）の不透明度 */
  logoSvgOpacity: number;
  /** 大きなロゴの入れ物（[data-hero-stage-logo]）の不透明度 */
  wrapperOpacity: number;
}

/**
 * グラデーションの不透明度（0〜1）。大きなロゴの見え方と同じにする。
 * - WebGL でロゴを描いている間: 現れ具合 × 入れ物の不透明度（文字の場面へ移るときは入れ物と一緒に消える）
 * - それ以外: DOM のロゴの見え方そのもの（導入の pending では SVG が 0、「戻る」の場面では 1、文字の場面では入れ物が 0）
 */
export function introGlowOpacity({ logoActive, logoReveal, logoSvgOpacity, wrapperOpacity }: IntroGlowVisibilityInput): number {
  const logo = logoActive ? logoReveal : logoSvgOpacity;
  return clamp01(clamp01(logo) * clamp01(wrapperOpacity));
}

function clamp01(value: number) {
  return Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 0;
}

/** CSS の linear-gradient の色の止まり（前方の層） */
export function introGlowFrontGradientCss() {
  const stops = INTRO_GLOW.front.stops.map(({ at, color }) => `${color} ${at * 100}%`).join(', ');
  return `linear-gradient(to right, ${stops})`;
}

/** CSS の linear-gradient（後方の層。下から上へ）。層の高さは最後の止まりの高さ */
export function introGlowBackGradientCss() {
  const stops = INTRO_GLOW.back.stops;
  const height = stops[stops.length - 1].height;
  const list = stops.map(({ height: h, alpha }) => `rgb(255 255 255 / ${alpha}) ${(h / height) * 100}%`).join(', ');
  return `linear-gradient(to top, ${list})`;
}

/** '#rrggbb' を 0〜1 の sRGB の値へ */
function hexToRgb(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
}

function glslFloat(value: number) {
  return Number.isInteger(value) ? `${value}.0` : String(value);
}

function glslVec3([r, g, b]: [number, number, number]) {
  return `vec3(${[r, g, b].map((v) => glslFloat(Number(v.toFixed(5)))).join(', ')})`;
}

/** 色の止まりを、区間ごとの mix の連なりにする（定数の配列を可変の添字で読まない。コンセプト8.5） */
function frontColorGlsl() {
  const stops = INTRO_GLOW.front.stops;
  const lines = [`vec3 color = ${glslVec3(hexToRgb(stops[0].color))};`];
  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1];
    const to = stops[i];
    lines.push(
      `color = mix(color, ${glslVec3(hexToRgb(to.color))}, clamp((t - ${glslFloat(from.at)}) / ${glslFloat(to.at - from.at)}, 0.0, 1.0));`,
    );
  }
  return lines.join('\n      ');
}

/** 後方の白の不透明度（下端からの高さ h の関数） */
function backAlphaGlsl() {
  const stops = INTRO_GLOW.back.stops;
  const lines = [`float alpha = ${glslFloat(stops[0].alpha)};`];
  for (let i = 1; i < stops.length; i++) {
    const from = stops[i - 1];
    const to = stops[i];
    lines.push(
      `alpha = mix(alpha, ${glslFloat(to.alpha)}, clamp((h - ${glslFloat(from.height)}) / ${glslFloat(to.height - from.height)}, 0.0, 1.0));`,
    );
  }
  return lines.join('\n      ');
}

/**
 * 画面全体を覆う板。PlaneGeometry(1, 1) をそのままクリップ空間に置く（カメラの影響を受けない）。
 * 深度はいちばん奥（遠い面のわずかに手前）にする。深度テストをすると、深度を書いたもの（Orb と群れ）の画素だけを避けて描ける
 */
export const INTRO_GLOW_VERTEX_GLSL = /* glsl */ `
  varying vec2 vScreenUv;
  void main() {
    vScreenUv = position.xy + 0.5;
    gl_Position = vec4(position.xy * 2.0, 0.9999, 1.0);
  }
`;

/**
 * 板のフラグメントシェーダー。座標は画面に対する割合（vScreenUv）から CSS のピクセルにする
 * （屈折のパスは解像度の違う RenderTarget に描くので、gl_FragCoord は使わない）。
 * 前方の層のぼかしは、ガウスぼかしを掛けた矩形の覆い具合（誤差関数の差）で出す。色はぼかしても線形の部分は変わらないので、
 * 止まりの補間のままにする。色は CSS と同じく sRGB で混ぜ、最後にリニアへ戻して three の出力の変換に渡す。
 */
export const INTRO_GLOW_FRAGMENT_GLSL = /* glsl */ `
  uniform vec2 uViewportCss;
  uniform float uOpacity;
  varying vec2 vScreenUv;

  // 誤差関数の近似（Winitzki。誤差は 1e-3 程度）
  float erfApprox(float x) {
    float x2 = x * x;
    float a = 0.147;
    float ax2 = a * x2;
    return sign(x) * sqrt(1.0 - exp(-x2 * (1.27323954 + ax2) / (1.0 + ax2)));
  }

  // [from, to] の矩形を標準偏差 sigma でぼかしたときの覆い具合（1次元）
  float blurredSpan(float x, float from, float to, float sigma) {
    float k = 1.0 / (1.41421356 * sigma);
    return 0.5 * (erfApprox((to - x) * k) - erfApprox((from - x) * k));
  }

  void main() {
    vec2 css = vScreenUv * uViewportCss;
    // 下端からの高さ
    float h = css.y;

    // 後方: 白 → 透明
    vec4 back;
    {
      ${backAlphaGlsl()}
      back = vec4(vec3(1.0), alpha);
    }

    // 前方: 横向きのグラデーションの矩形をぼかしたもの
    float left = ${glslFloat(INTRO_GLOW.front.insetInline)};
    float right = uViewportCss.x - ${glslFloat(INTRO_GLOW.front.insetInline)};
    float t = clamp((css.x - left) / max(right - left, 1.0), 0.0, 1.0);
    vec4 front;
    {
      ${frontColorGlsl()}
      float sigma = ${glslFloat(INTRO_GLOW.front.blur)};
      float coverage = blurredSpan(css.x, left, right, sigma)
        * blurredSpan(h, -${glslFloat(INTRO_GLOW_FRONT_OVERHANG)}, ${glslFloat(INTRO_GLOW.front.top)}, sigma);
      front = vec4(color, coverage * ${glslFloat(INTRO_GLOW.front.opacity)});
    }

    // 前方を後方の上に重ねる（sRGB で）
    float alpha = front.a + back.a * (1.0 - front.a);
    if (alpha * uOpacity <= 0.0) discard;
    vec3 color = (front.rgb * front.a + back.rgb * back.a * (1.0 - front.a)) / alpha;
    gl_FragColor = vec4(sRGBTransferEOTF(vec4(color, 1.0)).rgb, alpha * uOpacity);
    #include <colorspace_fragment>
  }
`;
