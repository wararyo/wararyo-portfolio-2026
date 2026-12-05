import * as THREE from 'three';

/*
 * 背景のグラデーションと Mist（奥行きのフォグ）。Concept.blend のシーン全体で共有する値。
 * godray は WebGL では描かない。ヒーローの CSS の画像を、canvas の上に加算で重ねる（Hero.astro）。
 */

/** 背景の縦グラデーションの色（sRGB）。tokens.css の --color-bg-top / --color-bg-bottom から読む */
export interface BackgroundColors {
  top: string;
  bottom: string;
}

/** tokens.css が読めないときの値（tokens.css と同じ） */
export const DEFAULT_BACKGROUND_COLORS: BackgroundColors = { top: '#f9f9e7', bottom: '#cbd7ab' };

/** CSS の変数から背景の色を読む。CSS の背景と WebGL の背景を1か所（tokens.css）で決めるため */
export function readBackgroundColors(element: Element = document.documentElement): BackgroundColors {
  const style = getComputedStyle(element);
  const top = style.getPropertyValue('--color-bg-top').trim();
  const bottom = style.getPropertyValue('--color-bg-bottom').trim();
  return {
    top: top || DEFAULT_BACKGROUND_COLORS.top,
    bottom: bottom || DEFAULT_BACKGROUND_COLORS.bottom,
  };
}

/** World の Background 色（リニアRGB、Strength 1） */
const WORLD_COLOR = [0.5089, 0.5583, 0.3916] as const;

export function makeWorldColor() {
  const [r, g, b] = WORLD_COLOR;
  return new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
}

/**
 * 画面全体に引き伸ばして使う背景のテクスチャ（画面の上端 = 上の色）。
 * Canvas 2D のグラデーションは sRGB 空間で補間するので、CSS の linear-gradient と同じ見た目になる。
 */
export function makeBackgroundTexture(colors: BackgroundColors) {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 512;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('2D canvas is unavailable for the background gradient');
  const gradient = context.createLinearGradient(0, 0, 0, canvas.height);
  gradient.addColorStop(0, colors.top);
  gradient.addColorStop(1, colors.bottom);
  context.fillStyle = gradient;
  context.fillRect(0, 0, canvas.width, canvas.height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.name = 'hero-background-gradient';
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  return texture;
}

/**
 * Mist。Blender の World > Mist Pass（Start 8 / Depth 5 / Falloff Quadratic）を
 * コンポジターの Float Curve に通し、背景色へ混ぜている構成の移植。
 * 混ぜる先は Blender では World 色だが、Web では背景のグラデーションへ溶けるよう、その画素の背景色を使う。
 */
export const MIST = {
  start: 8,
  depth: 5,
};

/**
 * コンポジターの Float Curve（(0,0) (0.266,0.153) (0.775,0.897) (1,1)、AUTO ハンドル）を
 * 単調3次補間で近似し、0..1 を32分割した値。
 * フラグメントシェーダーの uniform の配列として読む（頂点シェーダーでは読まない。コンセプト8.5）。
 */
const MIST_CURVE = [
  0.0, 0.0098, 0.022, 0.0366, 0.0534, 0.0723, 0.0931, 0.1157, 0.14, 0.1665, 0.1995, 0.2388, 0.2835, 0.3326, 0.385,
  0.4398, 0.496, 0.5526, 0.6086, 0.6631, 0.715, 0.7633, 0.807, 0.8453, 0.877, 0.9013, 0.922, 0.9409, 0.9578, 0.9724,
  0.9844, 0.9937, 1.0,
];

/**
 * フラグメントシェーダーに埋め込むフォグの関数。`applyMist(color, カメラからの距離)`。
 * 混ぜる割合だけが欲しいときは `mistFactor(カメラからの距離)`。
 */
export const MIST_GLSL = /* glsl */ `
  uniform sampler2D uMistBackground;
  uniform vec2 uMistViewport;
  uniform float uMistStart;
  uniform float uMistDepth;
  uniform float uMistStrength;
  uniform float uMistCurve[33];

  // 背景へ混ぜる割合（0 = そのまま、1 = 背景色）
  float mistFactor(float distanceFromCamera) {
    float mist = clamp((distanceFromCamera - uMistStart) / uMistDepth, 0.0, 1.0);
    mist *= mist; // Falloff: Quadratic
    float s = mist * 32.0;
    int i = min(int(s), 31);
    return mix(uMistCurve[i], uMistCurve[i + 1], s - float(i)) * uMistStrength;
  }

  vec3 applyMist(vec3 color, float distanceFromCamera) {
    vec3 background = texture2D(uMistBackground, gl_FragCoord.xy / uMistViewport).rgb;
    return mix(color, background, mistFactor(distanceFromCamera));
  }
`;

export type MistUniforms = ReturnType<typeof makeMistUniforms>;

/**
 * Ribbon と Orb などで共有するフォグの uniform。
 * uMistStrength を 0 にすると、屈折の候補のパスでフォグを外せる
 * （Blender の Mist は最初に当たった面＝ガラスの表面の距離で決まり、Orb 越しの Ribbon には掛からない）。
 * @param viewport 描画バッファの大きさ（画素）。gl_FragCoord を 0..1 にするのに使う
 */
export function makeMistUniforms(background: THREE.Texture, viewport: THREE.Vector2) {
  return {
    uMistBackground: { value: background },
    uMistViewport: { value: viewport },
    uMistStart: { value: MIST.start },
    uMistDepth: { value: MIST.depth },
    uMistStrength: { value: 1 },
    uMistCurve: { value: MIST_CURVE },
  };
}
