import * as THREE from 'three';
import type { MistUniforms } from '../background.ts';
import type { Flock } from './Flock.ts';
import { RIBBON_BLOOM_FRAGMENT_GLSL, RIBBON_FRAGMENT_GLSL, RIBBON_VERTEX_GLSL } from './ribbon-glsl.ts';
import {
  RIBBON_COLOR_RAMP,
  RIBBON_GLOW,
  RIBBON_PARAMS,
  RIBBON_POINTS,
  RIBBON_SHADING,
  sampleRibbonWidth,
} from './params.ts';

// 正方形の断面: 4面 × 各面2頂点。面ごとに頂点を分けて、稜線をシャープにする
const CORNER_SIDE = [1, -1, -1, -1, -1, 1, 1, 1];
const CORNER_UP = [1, 1, 1, -1, -1, -1, -1, 1];
const NORMAL_SIDE = [0, 0, -1, -1, 0, 0, 1, 1];
const NORMAL_UP = [1, 1, 0, 0, -1, -1, 0, 0];
const CAP_SIDE = [1, -1, -1, 1];
const CAP_UP = [1, 1, -1, -1];
const VERTICES_PER_POINT = 8;
const VERTICES_PER_RIBBON = RIBBON_POINTS * VERTICES_PER_POINT + 8;

/** RIBBON_COLOR_RAMP をリニアRGBにしたもの（THREE.Color は sRGB の 16 進をリニアへ変換して持つ） */
const RIBBON_COLOR_STOPS = RIBBON_COLOR_RAMP.map(([position, hex]) => [position, new THREE.Color(hex)] as const);

/** seed → Color Ramp（LINEAR の補間）。戻り値はリニアRGB */
export function ribbonColorFromSeed(seed: number, target: THREE.Color) {
  const stops = RIBBON_COLOR_STOPS;
  if (seed <= stops[0][0]) return target.copy(stops[0][1]);
  if (seed >= stops[stops.length - 1][0]) return target.copy(stops[stops.length - 1][1]);
  let i = 0;
  while (seed > stops[i + 1][0]) i += 1;
  const [from, fromColor] = stops[i];
  const [to, toColor] = stops[i + 1];
  return target.copy(fromColor).lerp(toColor, (seed - from) / (to - from));
}

/** 導入の間（introAmount = 1）は introScale、通常は 1 になる倍率（うねり・ロールの抑え方） */
function introDamping(flock: Flock, introScale: number) {
  return 1 - flock.introAmount * (1 - introScale);
}

/**
 * Ribbon のマテリアル。ライトは使わず、真上からの光として、面の向きで焼き込み（カラー）の影を付ける（RIBBON_SHADING）。
 */
export function makeRibbonMaterial(mist: MistUniforms) {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...mist,
      uRibbonCenter: { value: null as THREE.Texture | null },
      uRibbonFrame: { value: null as THREE.Texture | null },
      uRibbonWidth: { value: null as THREE.Texture | null },
      uRibbonTime: { value: 0 },
      uRibbonWaveScale: { value: 1 },
      uRibbonRollScale: { value: 1 },
      uShadowBurn: { value: RIBBON_SHADING.shadowBurn },
      uBurnSaturation: { value: RIBBON_SHADING.burnSaturation },
      uGlowPeriod: { value: RIBBON_GLOW.period },
      uGlowTravel: { value: RIBBON_GLOW.travel },
      uGlowWidth: { value: RIBBON_GLOW.width },
      uGlowExposure: { value: RIBBON_GLOW.exposure },
      uGlowCore: { value: RIBBON_GLOW.core },
      uGlowBloom: { value: RIBBON_GLOW.bloom },
    },
    vertexShader: RIBBON_VERTEX_GLSL,
    fragmentShader: RIBBON_FRAGMENT_GLSL,
    side: THREE.DoubleSide,
  });
}

/**
 * 光る層（Bloom）の Ribbon のマテリアル。本体のマテリアルと uniform を共有し、同じ頂点シェーダーで同じ形に描く。
 * 流れる光の部分だけを発光色で、それ以外を黒で描く（黒い部分が奥の光を隠す）。
 */
export function makeRibbonBloomMaterial(ribbonMaterial: THREE.ShaderMaterial) {
  return new THREE.ShaderMaterial({
    uniforms: ribbonMaterial.uniforms,
    vertexShader: ribbonMaterial.vertexShader,
    fragmentShader: RIBBON_BLOOM_FRAGMENT_GLSL,
    side: THREE.DoubleSide,
  });
}

/**
 * すべての Ribbon を1つの BufferGeometry にまとめたメッシュ（変形は頂点シェーダー）。
 *
 * CPU は毎フレーム、各 Ribbon の中心線 101 点（履歴の補間と、尾からの長さの累積）だけを求め、
 * 101 × 本数 の float のテクスチャに書く。ジオメトリは作り直さない（コンセプト8.5）。
 * 頂点ごとに「何本目・何番目の点・断面のどの角か」だけを持つ。
 */
export class FlockRibbons {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private flock: Flock;
  /** xyz = 中心線（うねりの前）、w = 尾からの長さ */
  private readonly centerData: Float32Array;
  /** xyz = side、w = bank */
  private readonly frameData: Float32Array;
  /** 断面の半分の太さ（Float Curve × Width × 0.5） */
  private readonly widthData: Float32Array;
  private readonly centerTexture: THREE.DataTexture;
  private readonly frameTexture: THREE.DataTexture;
  private readonly widthTexture: THREE.DataTexture;

  constructor(flock: Flock, material: THREE.ShaderMaterial) {
    this.flock = flock;
    const ribbonCount = flock.count;
    const vertexCount = ribbonCount * VERTICES_PER_RIBBON;
    const corners = new Float32Array(vertexCount * 4);
    const points = new Float32Array(vertexCount * 3);
    const seeds = new Float32Array(vertexCount);
    const colors = new Float32Array(vertexCount * 3);
    const indices: number[] = [];
    const color = new THREE.Color();
    const last = RIBBON_POINTS - 1;

    for (let r = 0; r < ribbonCount; r += 1) {
      const base = r * VERTICES_PER_RIBBON;
      for (let segment = 0; segment < RIBBON_POINTS - 1; segment += 1) {
        for (let face = 0; face < 4; face += 1) {
          const a = base + segment * VERTICES_PER_POINT + face * 2;
          const b = a + 1;
          const c = base + (segment + 1) * VERTICES_PER_POINT + face * 2;
          const d = c + 1;
          indices.push(a, c, b, c, d, b);
        }
      }
      const tailCap = base + RIBBON_POINTS * VERTICES_PER_POINT;
      const headCap = tailCap + 4;
      indices.push(tailCap, tailCap + 2, tailCap + 1, tailCap, tailCap + 3, tailCap + 2);
      indices.push(headCap, headCap + 1, headCap + 2, headCap, headCap + 2, headCap + 3);

      const setVertex = (v: number, k: number, cap: number, cornerSide: number, cornerUp: number, normalSide: number, normalUp: number) => {
        corners.set([cornerSide, cornerUp, normalSide, normalUp], v * 4);
        points.set([r, k, cap], v * 3);
      };
      for (let k = 0; k <= last; k += 1) {
        for (let vertex = 0; vertex < VERTICES_PER_POINT; vertex += 1) {
          setVertex(base + k * VERTICES_PER_POINT + vertex, k, 0, CORNER_SIDE[vertex], CORNER_UP[vertex], NORMAL_SIDE[vertex], NORMAL_UP[vertex]);
        }
      }
      for (let corner = 0; corner < 4; corner += 1) {
        setVertex(tailCap + corner, 0, -1, CAP_SIDE[corner], CAP_UP[corner], 0, 0);
        setVertex(headCap + corner, last, 1, CAP_SIDE[corner], CAP_UP[corner], 0, 0);
      }

      ribbonColorFromSeed(flock.seeds[r], color);
      for (let v = 0; v < VERTICES_PER_RIBBON; v += 1) {
        const offset = (base + v) * 3;
        colors[offset] = color.r;
        colors[offset + 1] = color.g;
        colors[offset + 2] = color.b;
        seeds[base + v] = flock.seeds[r];
      }
    }

    // position は持たない（描く数は index から決まる。frustumCulled も切ってある）
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('ribbonCorner', new THREE.BufferAttribute(corners, 4));
    geometry.setAttribute('ribbonPoint', new THREE.BufferAttribute(points, 3));
    geometry.setAttribute('ribbonSeed', new THREE.BufferAttribute(seeds, 1));
    geometry.setAttribute('ribbonColor', new THREE.BufferAttribute(colors, 3));
    geometry.setIndex(indices);

    const makeTexture = (data: Float32Array, format: THREE.PixelFormat = THREE.RGBAFormat) => {
      const texture = new THREE.DataTexture(data, RIBBON_POINTS, ribbonCount, format, THREE.FloatType);
      texture.minFilter = THREE.NearestFilter;
      texture.magFilter = THREE.NearestFilter;
      texture.generateMipmaps = false;
      return texture;
    };
    this.centerData = new Float32Array(RIBBON_POINTS * ribbonCount * 4);
    this.frameData = new Float32Array(RIBBON_POINTS * ribbonCount * 4);
    this.widthData = new Float32Array(RIBBON_POINTS * ribbonCount);
    this.centerTexture = makeTexture(this.centerData);
    this.frameTexture = makeTexture(this.frameData);
    this.widthTexture = makeTexture(this.widthData, THREE.RedFormat);
    material.uniforms.uRibbonCenter.value = this.centerTexture;
    material.uniforms.uRibbonFrame.value = this.frameTexture;
    material.uniforms.uRibbonWidth.value = this.widthTexture;

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'flock-ribbons';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.update();
  }

  /** 群れを差し替える（導入をやり直すとき）。数と seed が同じ群れであること */
  setFlock(flock: Flock) {
    if (flock.count !== this.flock.count) throw new Error('The flock size must not change');
    this.flock = flock;
    this.update();
  }

  update() {
    const flock = this.flock;
    const time = flock.renderTime;
    const center = this.centerData;
    const frame = this.frameData;
    const widths = this.widthData;
    const last = RIBBON_POINTS - 1;
    const bodySeconds = RIBBON_PARAMS.bodySeconds;
    const halfWidth = 0.5 * RIBBON_PARAMS.width;

    for (let r = 0; r < flock.count; r += 1) {
      const row = r * RIBBON_POINTS;
      // 1. 直近 Body Seconds の軌跡を切り出す（index 0 が尾、last が頭）
      for (let k = 0; k <= last; k += 1) {
        const sampleTime = time - bodySeconds * (1 - k / last);
        frame[(row + k) * 4 + 3] = flock.sampleHistory(r, sampleTime, center, frame, row + k, 4);
      }
      // 2. Spline Parameter（尾からの長さ）
      center[row * 4 + 3] = 0;
      for (let k = 1; k <= last; k += 1) {
        const o = (row + k) * 4;
        center[o + 3] = center[o - 1] + Math.hypot(center[o] - center[o - 4], center[o + 1] - center[o - 3], center[o + 2] - center[o - 2]);
      }
      // 3. 太さ（Spline Parameter Factor → Float Curve）
      const totalLength = center[(row + last) * 4 + 3];
      for (let k = 0; k <= last; k += 1) {
        const factor = totalLength > 1e-6 ? center[(row + k) * 4 + 3] / totalLength : k / last;
        widths[row + k] = halfWidth * sampleRibbonWidth(factor);
      }
    }
    this.centerTexture.needsUpdate = true;
    this.frameTexture.needsUpdate = true;
    this.widthTexture.needsUpdate = true;
    const uniforms = this.mesh.material.uniforms;
    uniforms.uRibbonTime.value = flock.animationTime;
    uniforms.uRibbonWaveScale.value = introDamping(flock, RIBBON_PARAMS.introWaveScale);
    uniforms.uRibbonRollScale.value = introDamping(flock, RIBBON_PARAMS.introRollScale);
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.centerTexture.dispose();
    this.frameTexture.dispose();
    this.widthTexture.dispose();
  }
}
