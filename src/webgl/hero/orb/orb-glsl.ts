import { MIST_GLSL } from '../background.ts';

/*
 * Orb のシェーダー。Concept.blend の `Orb` の移植。
 *
 * - 形: Icosphere（半径1）を Geometry Nodes で変形している。
 *   offset = (Noise Texture.Color(position + 0.4·t·(1,1,1)) − 0.5) × 0.4
 *   Noise は 3D / FBM / Scale 1 / Detail 0.5 / Roughness 0.5 / Lacunarity 2 / Normalize。
 *   3チャンネルが独立したベクトルのノイズなので、法線の方向ではなく各軸にうごめく。
 * - マテリアル: Principled（IOR 1.15 / Roughness 0 / Transmission 1 / Specular IOR Level 0.42 /
 *   Specular Tint 黒）と、カメラ空間の法線で引く matcap の Emission を Mix Shader で合成。
 *   matcap の処理はテクスチャに焼き込み済み（プロトタイプの scripts/bake-orb-matcap.py）。
 *   Cycles では裏面でも matcap が評価されてハイライトが2つ見えるが、Web では表面の1層だけにする。
 *
 * 屈折は Cycles の代わりに、候補（Orb を除いたシーン）と Orb の前面の深度の2つの RenderTarget を使う
 * スクリーンスペースの近似（コンセプト8.4）。前面で屈折した光線を、球で近似した裏面から出し、
 * 出射方向の少し先を投影した UV を読む。
 */

/** 頂点の変形。本体と前面の深度のパスで共有する */
export const ORB_DEFORM_GLSL = /* glsl */ `
  uniform float uTime;
  uniform float uNoiseAmount;
  uniform float uNoiseDrift;

  uvec3 orbPcg3d(uvec3 v) {
    v = v * 1664525u + 1013904223u;
    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;
    v ^= v >> 16u;
    v.x += v.y * v.z;
    v.y += v.z * v.x;
    v.z += v.x * v.y;
    return v;
  }

  vec3 orbGradient(vec3 cell) {
    uvec3 hash = orbPcg3d(uvec3(ivec3(cell) + 32768));
    return normalize(vec3(hash) * (2.0 / 4294967295.0) - 1.0 + 1e-6);
  }

  // Perlin 型のグラディエントノイズ（おおよそ -1..1）
  float orbNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = p - i;
    vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float n000 = dot(orbGradient(i), f);
    float n100 = dot(orbGradient(i + vec3(1.0, 0.0, 0.0)), f - vec3(1.0, 0.0, 0.0));
    float n010 = dot(orbGradient(i + vec3(0.0, 1.0, 0.0)), f - vec3(0.0, 1.0, 0.0));
    float n110 = dot(orbGradient(i + vec3(1.0, 1.0, 0.0)), f - vec3(1.0, 1.0, 0.0));
    float n001 = dot(orbGradient(i + vec3(0.0, 0.0, 1.0)), f - vec3(0.0, 0.0, 1.0));
    float n101 = dot(orbGradient(i + vec3(1.0, 0.0, 1.0)), f - vec3(1.0, 0.0, 1.0));
    float n011 = dot(orbGradient(i + vec3(0.0, 1.0, 1.0)), f - vec3(0.0, 1.0, 1.0));
    float n111 = dot(orbGradient(i + vec3(1.0, 1.0, 1.0)), f - vec3(1.0, 1.0, 1.0));
    return mix(
      mix(mix(n000, n100, u.x), mix(n010, n110, u.x), u.y),
      mix(mix(n001, n101, u.x), mix(n011, n111, u.x), u.y),
      u.z
    );
  }

  // Blender の FBM（Detail 0.5 / Roughness 0.5 / Lacunarity 2 / Normalize）
  float orbFbm(vec3 p) {
    float n1 = orbNoise(p);
    float n2 = orbNoise(p * 2.0);
    float oneOctave = 0.5 * n1 + 0.5;
    float twoOctaves = 0.5 * (n1 + 0.5 * n2) / 1.5 + 0.5;
    return mix(oneOctave, twoOctaves, 0.5);
  }

  vec3 orbDisplace(vec3 p) {
    vec3 q = p + vec3(uNoiseDrift * uTime);
    // Noise Texture の Color は、チャンネルごとにずらした位置で同じ FBM を評価する
    vec3 color = vec3(
      orbFbm(q),
      orbFbm(q + vec3(97.13, 13.71, 51.37)),
      orbFbm(q + vec3(41.29, 77.93, 23.11))
    );
    return p + (color - 0.5) * uNoiseAmount;
  }

  // 変形した後の位置と、近くの2点から求めた法線
  void orbSurface(vec3 p, out vec3 displaced, out vec3 surfaceNormal) {
    vec3 n0 = normalize(p);
    vec3 helper = abs(n0.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 t1 = normalize(cross(n0, helper));
    vec3 t2 = cross(n0, t1);
    const float epsilon = 0.01;
    displaced = orbDisplace(p);
    vec3 a = orbDisplace(p + t1 * epsilon) - displaced;
    vec3 b = orbDisplace(p + t2 * epsilon) - displaced;
    surfaceNormal = normalize(cross(a, b));
    if (dot(surfaceNormal, n0) < 0.0) surfaceNormal = -surfaceNormal;
  }
`;

export const ORB_VERTEX_GLSL = /* glsl */ `
  ${ORB_DEFORM_GLSL}
  varying vec3 vViewPosition;
  varying vec3 vViewNormal;

  void main() {
    vec3 displaced;
    vec3 surfaceNormal;
    orbSurface(position, displaced, surfaceNormal);
    vec4 viewPosition = modelViewMatrix * vec4(displaced, 1.0);
    vViewPosition = viewPosition.xyz;
    vViewNormal = normalize(normalMatrix * surfaceNormal);
    gl_Position = projectionMatrix * viewPosition;
  }
`;

export const ORB_FRAGMENT_GLSL = /* glsl */ `
  ${MIST_GLSL}
  uniform sampler2D uCandidateTexture;
  uniform sampler2D uCandidateDepth;
  uniform sampler2D uOrbDepth;
  uniform sampler2D uMatcap;
  uniform vec2 uResolution;
  uniform vec2 uTargetResolution;
  uniform mat4 uProjection;
  uniform float uDepthBias;
  uniform vec3 uOrbCenterView;
  uniform float uOrbRadius;
  uniform float uIor;
  uniform float uSpecularIorLevel;
  uniform float uSampleDistance;
  uniform float uBlurRadius;
  uniform vec3 uWorldColor;
  uniform float uMatcapReady;
  varying vec3 vViewPosition;
  varying vec3 vViewNormal;

  // 屈折の1回の読み取り。Orb の前面より手前にあるもの（前景）は Orb の中に映してはいけないので、
  // 背景に差し替える（コンセプト8.4の「前景のゴースト」を防ぐ）
  vec3 sampleRefraction(vec2 uv, vec2 targetTexel) {
    uv = clamp(uv, targetTexel * 1.5, vec2(1.0) - targetTexel * 1.5);
    vec3 candidateColor = texture2D(uCandidateTexture, uv).rgb;
    // 前景の代わりに見せる背景は、背景のグラデーション（フォグと同じテクスチャ）を同じ位置で読む
    vec3 backgroundColor = texture2D(uMistBackground, uv).rgb;
    float candidateDepth = texture2D(uCandidateDepth, uv).r;
    float sampledOrbDepth = texture2D(uOrbDepth, uv).r;
    // Orb の輪郭のすぐ外では、この画素の深度で比べる
    float comparisonOrbDepth = mix(sampledOrbDepth, gl_FragCoord.z, step(0.9999, sampledOrbDepth));
    float foreground = 1.0 - step(comparisonOrbDepth - uDepthBias, candidateDepth);
    return mix(candidateColor, backgroundColor, foreground);
  }

  void main() {
    vec3 normal = normalize(vViewNormal);
    vec3 incident = normalize(vViewPosition);
    float cosine = clamp(dot(-incident, normal), 0.0, 1.0);

    // --- Principled BSDF（ガラス） ---
    // Specular Tint が黒なので、正面の反射は消え、斜めの（Schlick の）部分だけが白く残る。
    // 透過には物理的な Fresnel を使う
    float schlick = pow(1.0 - cosine, 5.0);
    float f0 = pow((uIor - 1.0) / (uIor + 1.0), 2.0) * 2.0 * uSpecularIorLevel;
    float physicalFresnel = f0 + (1.0 - f0) * schlick;
    float tintedFresnel = schlick;

    // 変形した前面から入り、裏面を近似した球から出て、出口の少し先を投影する
    vec3 inside = refract(incident, normal, 1.0 / uIor);
    vec3 fromCenter = vViewPosition - uOrbCenterView;
    float b = dot(fromCenter, inside);
    float c = dot(fromCenter, fromCenter) - uOrbRadius * uOrbRadius;
    float h = b * b - c;
    float travel = h > 0.0 ? max(-b + sqrt(h), 0.0) : 0.0;
    vec3 exitPoint = vViewPosition + inside * travel;
    vec3 exitNormal = normalize(exitPoint - uOrbCenterView);
    vec3 outside = refract(inside, -exitNormal, uIor);
    if (dot(outside, outside) < 1e-4) outside = reflect(inside, -exitNormal);
    vec4 sampleClip = uProjection * vec4(exitPoint + outside * uSampleDistance, 1.0);
    vec2 targetTexel = 1.0 / uTargetResolution;
    vec2 refractedUv = sampleClip.xy / max(sampleClip.w, 1e-4) * 0.5 + 0.5;

    // すりガラスのぼかし: Vogel（黄金角）の円盤の16点。画素ごとに円盤を回し、
    // 半径が大きくても複製の像ではなく細かい粒に見えるようにする
    vec3 refractedColor;
    if (uBlurRadius > 0.0) {
      vec2 blurScale = uBlurRadius / uResolution;
      float rotation = 6.28318531 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      refractedColor = vec3(0.0);
      for (int i = 0; i < 16; i++) {
        float fi = float(i) + 0.5;
        float angle = fi * 2.39996323 + rotation;
        vec2 offset = vec2(cos(angle), sin(angle)) * sqrt(fi / 16.0) * blurScale;
        refractedColor += sampleRefraction(refractedUv + offset, targetTexel);
      }
      refractedColor /= 16.0;
    } else {
      refractedColor = sampleRefraction(refractedUv, targetTexel);
    }

    vec3 glass = refractedColor * (1.0 - physicalFresnel) + uWorldColor * tintedFresnel;

    // --- matcap の Emission ---
    // テクスチャは焼き込み済み: rgb = factor * emission（RGB Curves と HSV を float で適用）、a = factor
    vec4 matcap = texture2D(uMatcap, normal.xy * 0.5 + 0.5) * uMatcapReady;
    vec3 color = matcap.rgb + (1.0 - matcap.a) * glass;
    // Mist は最初に当たった面（ガラスの表面）の距離で決まるので、屈折した Ribbon には重ねて掛けない
    gl_FragColor = vec4(applyMist(color, length(vViewPosition)), 1.0);
    #include <colorspace_fragment>
  }
`;

export const ORB_DEPTH_VERTEX_GLSL = /* glsl */ `
  ${ORB_DEFORM_GLSL}
  void main() {
    vec3 displaced;
    vec3 surfaceNormal;
    orbSurface(position, displaced, surfaceNormal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(displaced, 1.0);
  }
`;

export const BLACK_FRAGMENT_GLSL = /* glsl */ `
  void main() {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
  }
`;
