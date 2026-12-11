import { type HeroLayout, screenToWorld } from '../layout.ts';
import { FLOCK_INTRO_PARAMS, type ScreenAnchor } from './params.ts';

/*
 * 導入の曲線（three に依存しない純粋な計算）。
 * 制御点を Catmull-Rom 曲線でつなぎ、折れ線（サンプルの列）にする。
 */

export type Point3 = readonly [number, number, number];

/** 曲線を折れ線にするときの、区間あたりのサンプルの数 */
export const INTRO_SAMPLES_PER_SEGMENT = 48;

export interface IntroPath {
  /** サンプルの位置（xyz を並べたもの。Orb の中心のローカル座標） */
  points: Float32Array;
  /** 始点から各サンプルまでの長さ */
  lengths: Float32Array;
  samples: number;
  /** 画面の上へ抜ける点（exit）までの長さ */
  exitLength: number;
  /** 制御点。先頭は自動で足した「始点の手前」、続いて start / exit / waypoints[...] */
  controls: Point3[];
}

/**
 * 画面に対する位置（ScreenAnchor）を、Orb の中心のローカル座標にする。
 * ポインターで root を傾けていない状態の写り方で計算する（導入の間はポインターの影響を弱めている）。
 */
export function screenAnchorToLocal(anchor: ScreenAnchor, layout: HeroLayout, width: number, height: number): Point3 {
  const [x, y] = screenToWorld(anchor.x * width, anchor.y * height, anchor.z, layout);
  return [x, y, anchor.z];
}

/** a から b へ t の割合で進んだ点 */
function mix(a: Point3, b: Point3, t: number): Point3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * 画面の大きさから、導入の曲線の制御点（start、exit、waypoints）を決める。
 * 始点と終点は、固定の座標と画面に対する位置を screenBlend の割合で混ぜる
 */
export function resolveIntroControls(layout: HeroLayout, width: number, height: number, params = FLOCK_INTRO_PARAMS): Point3[] {
  const blend = params.screenBlend;
  return [
    mix(params.start, screenAnchorToLocal(params.startScreen, layout, width, height), blend),
    mix(params.exit, screenAnchorToLocal(params.exitScreen, layout, width, height), blend),
    ...params.waypoints,
  ];
}

/**
 * 始点の手前 → 始点 → 抜ける点 → 経由点、を通る Catmull-Rom 曲線を折れ線にする。
 * @param controls start、exit、waypoints の順
 * @param leadBack 始点の手前に足す点までの距離（先に回す間に進む分と、余裕）
 */
export function buildIntroPath(controls: readonly Point3[], leadBack: number): IntroPath {
  if (controls.length < 3) throw new Error('The intro path needs start, exit and at least one waypoint');
  const [start, exit] = controls;
  const dLength = Math.max(Math.hypot(exit[0] - start[0], exit[1] - start[1], exit[2] - start[2]), 1e-6);
  const before: Point3 = [
    start[0] - ((exit[0] - start[0]) / dLength) * leadBack,
    start[1] - ((exit[1] - start[1]) / dLength) * leadBack,
    start[2] - ((exit[2] - start[2]) / dLength) * leadBack,
  ];
  const all: Point3[] = [before, ...controls];
  const segments = all.length - 1;
  const samples = segments * INTRO_SAMPLES_PER_SEGMENT + 1;
  const points = new Float32Array(samples * 3);
  const lengths = new Float32Array(samples);
  const control = (i: number) => all[Math.min(Math.max(i, 0), all.length - 1)];
  for (let segment = 0; segment < segments; segment += 1) {
    const p0 = control(segment - 1);
    const p1 = control(segment);
    const p2 = control(segment + 1);
    const p3 = control(segment + 2);
    const steps = segment === segments - 1 ? INTRO_SAMPLES_PER_SEGMENT + 1 : INTRO_SAMPLES_PER_SEGMENT;
    for (let k = 0; k < steps; k += 1) {
      const t = k / INTRO_SAMPLES_PER_SEGMENT;
      const t2 = t * t;
      const t3 = t2 * t;
      const index = segment * INTRO_SAMPLES_PER_SEGMENT + k;
      for (let c = 0; c < 3; c += 1) {
        points[index * 3 + c] =
          0.5 *
          (2 * p1[c] +
            (-p0[c] + p2[c]) * t +
            (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 +
            (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3);
      }
    }
  }
  for (let i = 1; i < samples; i += 1) {
    lengths[i] =
      lengths[i - 1] +
      Math.hypot(points[i * 3] - points[i * 3 - 3], points[i * 3 + 1] - points[i * 3 - 2], points[i * 3 + 2] - points[i * 3 - 1]);
  }
  // exit は all の3番目（before、start、exit）。区間 2 の始まり
  const exitSample = 2 * INTRO_SAMPLES_PER_SEGMENT;
  return { points, lengths, samples, exitLength: lengths[exitSample], controls: all };
}

/** 折れ線の上で、点 (x, y, z) に最も近いサンプルを from..to の範囲で探す */
export function nearestPathSample(path: IntroPath, x: number, y: number, z: number, from: number, to: number) {
  const pts = path.points;
  let best = Math.max(from, 0);
  let bestDistance = Infinity;
  for (let j = Math.max(from, 0); j <= Math.min(to, path.samples - 1); j += 1) {
    const dx = pts[j * 3] - x;
    const dy = pts[j * 3 + 1] - y;
    const dz = pts[j * 3 + 2] - z;
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < bestDistance) {
      bestDistance = d2;
      best = j;
    }
  }
  return best;
}
