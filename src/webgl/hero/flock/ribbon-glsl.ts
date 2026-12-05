import { MIST_GLSL } from '../background.ts';
import { RIBBON_PARAMS, RIBBON_POINTS } from './params.ts';

/** GLSL の float の値（必ず小数点を付ける） */
function glslFloat(value: number) {
  const text = Number(value.toPrecision(7)).toString();
  return /[.e]/.test(text) ? text : `${text}.0`;
}

/**
 * Ribbon の頂点シェーダー。ロール・うねり・正方形の断面・ふたを作る。
 * CPU が書いた中心線・side と bank・太さを、テクスチャから texelFetch で読む
 * （太さのカーブを頂点シェーダーの定数の配列にしない。一部の Android で MSAA のときに読めなくなったため。コンセプト8.5）。
 * 接線はうねりを足した後の前後の点から取るので、前後の点のうねりもここで計算し直す。
 */
export const RIBBON_VERTEX_GLSL = /* glsl */ `
  uniform highp sampler2D uRibbonCenter;
  uniform highp sampler2D uRibbonFrame;
  uniform highp sampler2D uRibbonWidth;
  uniform float uRibbonTime;
  uniform float uRibbonWaveScale;
  uniform float uRibbonRollScale;
  uniform float uGlowPeriod;
  uniform float uGlowTravel;
  uniform float uGlowWidth;
  attribute vec4 ribbonCorner;
  attribute vec3 ribbonPoint;
  attribute float ribbonSeed;
  attribute vec3 ribbonColor;
  varying vec3 vColor;
  varying vec3 vNormalWorld;
  varying vec3 vWorldPosition;
  varying float vRibbonGlow;

  const int LAST_POINT = ${RIBBON_POINTS - 1};
  const float RIBBON_TAU = 6.283185307179586;

  // 頭（factor = 1）から尾（factor = 0）へ流れる光の帯。period ごとに1回、seed で時刻をずらす
  float ribbonGlow(float factor, float seed, float time) {
    float phase = fract(time / uGlowPeriod + seed * 7.13);
    float t = phase / uGlowTravel;
    if (t > 1.0) return 0.0;
    float center = mix(1.0 + uGlowWidth, -uGlowWidth, t);
    float d = (factor - center) / uGlowWidth;
    return exp(-d * d);
  }

  vec4 ribbonCenter(int ribbon, int k) {
    return texelFetch(uRibbonCenter, ivec2(clamp(k, 0, LAST_POINT), ribbon), 0);
  }

  // side を接線のまわりにロールした法線と、うねりを足した中心線
  void wavedPoint(int ribbon, int k, float totalLength, out vec3 point, out vec3 normal, out float factor) {
    vec4 here = ribbonCenter(ribbon, k);
    vec3 tangent = ribbonCenter(ribbon, k + 1).xyz - ribbonCenter(ribbon, k - 1).xyz;
    tangent /= max(length(tangent), 1e-9);
    vec4 frame = texelFetch(uRibbonFrame, ivec2(k, ribbon), 0);
    factor = totalLength > 1e-6 ? here.w / totalLength : float(k) / float(LAST_POINT);
    float fromHead = totalLength - here.w;

    float rollPhase = RIBBON_TAU * (uRibbonTime * ${glslFloat(RIBBON_PARAMS.rollSpeed)} + ribbonSeed);
    float angle = frame.w * ${glslFloat(RIBBON_PARAMS.bankStrength)}
      + sin(rollPhase - fromHead * ${glslFloat(RIBBON_PARAMS.rollWave)}) * ${glslFloat(RIBBON_PARAMS.rollAmount)} * uRibbonRollScale;
    float c = cos(angle);
    float s = sin(angle);
    vec3 side = frame.xyz;
    normal = side * c + cross(tangent, side) * s + tangent * dot(tangent, side) * (1.0 - c);

    vec3 up = cross(tangent, normal);
    up /= max(length(up), 1e-9);
    float wave = sin(RIBBON_TAU * (fromHead / ${glslFloat(RIBBON_PARAMS.waveLength)} - uRibbonTime * ${glslFloat(RIBBON_PARAMS.waveSpeed)} + ribbonSeed))
      * ((1.0 - factor) * 0.75 + 0.25) * ${glslFloat(RIBBON_PARAMS.waveAmount)} * uRibbonWaveScale;
    point = here.xyz + up * wave;
  }

  void main() {
    int ribbon = int(ribbonPoint.x + 0.5);
    int k = int(ribbonPoint.y + 0.5);
    float totalLength = ribbonCenter(ribbon, LAST_POINT).w;

    vec3 point;
    vec3 normal;
    float factor;
    wavedPoint(ribbon, k, totalLength, point, normal, factor);
    vec3 previousPoint;
    vec3 nextPoint;
    vec3 unusedNormal;
    float unusedFactor;
    wavedPoint(ribbon, max(k - 1, 0), totalLength, previousPoint, unusedNormal, unusedFactor);
    wavedPoint(ribbon, min(k + 1, LAST_POINT), totalLength, nextPoint, unusedNormal, unusedFactor);

    // Curve to Mesh: 法線を接線に直交させ、正方形の断面の角を置く
    vec3 tangent = nextPoint - previousPoint;
    tangent /= max(length(tangent), 1e-9);
    normal -= dot(normal, tangent) * tangent;
    float normalLength = length(normal);
    if (normalLength < 1e-6) {
      // 退化したときは、固定の軸から作る
      vec3 axis = abs(tangent.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
      normal = normalize(cross(axis, tangent));
    } else {
      normal /= normalLength;
    }
    vec3 up = cross(tangent, normal);

    float halfWidth = texelFetch(uRibbonWidth, ivec2(k, ribbon), 0).r;
    vec3 local = point + (normal * ribbonCorner.x + up * ribbonCorner.y) * halfWidth;
    // ribbonPoint.z: -1 = 尾のふた、1 = 頭のふた、0 = 側面
    vec3 localNormal = ribbonPoint.z != 0.0 ? tangent * ribbonPoint.z : normal * ribbonCorner.z + up * ribbonCorner.w;

    vec4 world = modelMatrix * vec4(local, 1.0);
    vWorldPosition = world.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * localNormal);
    vColor = ribbonColor;
    vRibbonGlow = ribbonGlow(factor, ribbonSeed, uRibbonTime);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/** 本体と光る層で共有する、sRGB とリニアの変換と、流れる光の色 */
export const RIBBON_COLOR_GLSL = /* glsl */ `
  uniform float uGlowExposure;

  vec3 ribbonLinearToSrgb(vec3 c) {
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
  vec3 ribbonSrgbToLinear(vec3 c) {
    return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  }

  // base: 影を付ける前の基本の色（リニア、0..1）、glow: 光の強さ（0..1）→ 光っている色（リニア）
  vec3 ribbonGlowColor(vec3 base, float glow) {
    return clamp(base * (1.0 + glow * (uGlowExposure - 1.0)), 0.0, 1.0);
  }
`;

export const RIBBON_FRAGMENT_GLSL = /* glsl */ `
  ${MIST_GLSL}
  ${RIBBON_COLOR_GLSL}
  uniform float uShadowBurn;
  uniform float uBurnSaturation;
  uniform float uGlowCore;
  varying vec3 vColor;
  varying vec3 vNormalWorld;
  varying vec3 vWorldPosition;
  varying float vRibbonGlow;

  void main() {
    vec3 normal = normalize(vNormalWorld);
    // 真上からの光: 上を向いた面 = 0、横 = 0.5、下を向いた面 = 1
    float shadow = clamp(0.5 - 0.5 * normal.y, 0.0, 1.0);
    // 焼き込み（カラー）: 1 - (1 - 基本色) / 合成色。Photoshop と同じく sRGB の値で合成する。
    // 合成色が暗いほど暗くなり、もともと少ないチャンネルほど早く 0 へ落ちるので彩度が上がる。
    // 彩度の上がり方は、同じ合成色の乗算（色味を保って暗くする）と混ぜて抑える
    vec3 base = ribbonLinearToSrgb(clamp(vColor, 0.0, 1.0));
    float blend = max(1.0 - uShadowBurn * shadow, 1e-3);
    vec3 burned = clamp(1.0 - (1.0 - base) / blend, 0.0, 1.0);
    vec3 multiplied = base * blend;
    vec3 color = ribbonSrgbToLinear(mix(multiplied, burned, uBurnSaturation));
    // 流れる光（芯）: 光っている部分は影を消し、光の色へ寄せる
    color = mix(color, ribbonGlowColor(clamp(vColor, 0.0, 1.0), vRibbonGlow), clamp(vRibbonGlow * uGlowCore, 0.0, 1.0));
    gl_FragColor = vec4(applyMist(color, distance(vWorldPosition, cameraPosition)), 1.0);
    #include <colorspace_fragment>
  }
`;

/** 光る層（Bloom）の Ribbon: 流れる光の部分だけを発光色で、それ以外を黒で描く */
export const RIBBON_BLOOM_FRAGMENT_GLSL = /* glsl */ `
  ${MIST_GLSL}
  ${RIBBON_COLOR_GLSL}
  uniform float uGlowBloom;
  varying vec3 vColor;
  varying vec3 vWorldPosition;
  varying float vRibbonGlow;
  void main() {
    vec3 glowColor = ribbonGlowColor(clamp(vColor, 0.0, 1.0), vRibbonGlow);
    float fog = 1.0 - mistFactor(distance(vWorldPosition, cameraPosition));
    gl_FragColor = vec4(glowColor * vRibbonGlow * uGlowBloom * fog, 1.0);
  }
`;
