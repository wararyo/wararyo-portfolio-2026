import type * as THREE from 'three';
import { MEDIA, TABLET_MAX_WIDTH_PX } from '../../lib/breakpoints.ts';

/*
 * ヒーローの構図（Orb の画面上の位置と大きさ）。three の値は型だけを使う純粋な計算。
 *
 * 静止画（HomeBackdrop.astro の Concept-Transparent.png）と同じ構図にする。
 * 静止画は Concept.blend のカメラ（70mm / センサー 36mm、Orb から 10m）で正方形に描いたもので、
 * 984px の大きさで、Orb の中心が画像の中心に来る。WebGL でも同じカメラの写り方にし、
 * 「静止画の正方形が短辺の画角に当たる」ように画角を決める。デスクトップでは Orb の直径が約383pxになる。
 *
 * Orb を画面の中央からずらすときは、Orb を動かさずに投影の窓をずらす（setViewOffset。レンズのシフト）。
 * Orb は常にカメラの正面にあるので、静止画と同じ見え方になる。
 */

/** Concept.blend のカメラ */
export const CAMERA_LENS_MM = 70;
export const CAMERA_SENSOR_MM = 36;
/** カメラから Orb の中心までの距離 */
export const CAMERA_DISTANCE = 10;

/** 静止画の表示の大きさ（CSS のピクセル）。HomeBackdrop.astro の .backdrop__still の width と同じ（デスクトップ） */
export const STILL_IMAGE_SIZE_PX = 984;

/**
 * ヒーローの構図（2026-12-11、実装計画 Phase 4）。
 * - desktop: デスクトップ。Orb は左から29%・上下の中央、静止画は 984px
 * - stacked: デスクトップより狭い縦長の画面。Orb は左右の中央・上から26%、静止画は幅に合わせて縮める
 * - compact-wide: デスクトップより狭い横長の画面。Orb の位置は desktop と同じで、静止画は高さと幅に合わせて縮める
 * どれになるかは CSS と同じメディアクエリで決める（lib/breakpoints.ts の MEDIA）。
 */
export type HeroComposition = 'desktop' | 'stacked' | 'compact-wide';

/**
 * 静止画の大きさを画面の幅・高さに対する比で縮めるときの係数。HomeBackdrop.astro の CSS（cqw・cqh）と同じ値。
 * Orb の直径は静止画の約 0.389 倍なので、stacked では幅の約 62%、compact-wide では高さの約 70%・幅の約 50% が上限になる
 */
export const STILL_SCALE = {
  stackedPerWidth: 1.59,
  compactWidePerHeight: 1.8,
  compactWidePerWidth: 1.28,
} as const;

/** Orb の中心の位置（画面の幅・高さに対する割合）。HomeBackdrop.astro の .backdrop__still と同じ */
const ORB_CENTER: Record<HeroComposition, { x: number; y: number }> = {
  desktop: { x: 0.29, y: 0.5 },
  'compact-wide': { x: 0.29, y: 0.5 },
  stacked: { x: 0.5, y: 0.26 },
};

/** 画面の幅と高さだけから構図を決める（メディアクエリを使えないとき。単体テストなど） */
export function heroCompositionFor(width: number, height: number): HeroComposition {
  if (width > TABLET_MAX_WIDTH_PX) return 'desktop';
  return height >= width ? 'stacked' : 'compact-wide';
}

/**
 * 今の画面の構図を、CSS と同じメディアクエリで決める。
 * canvas の幅はスクロールバーを含まないが、メディアクエリは含むので、幅の数値から決めると CSS とずれることがある
 */
export function currentHeroComposition(width: number, height: number): HeroComposition {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return heroCompositionFor(width, height);
  if (window.matchMedia(MEDIA.heroStacked).matches) return 'stacked';
  if (window.matchMedia(MEDIA.heroCompactWide).matches) return 'compact-wide';
  return 'desktop';
}

/** 静止画の表示の大きさ（CSS のピクセル） */
export function stillImageSize(width: number, height: number, composition: HeroComposition): number {
  switch (composition) {
    case 'desktop':
      return STILL_IMAGE_SIZE_PX;
    case 'stacked':
      return Math.min(STILL_IMAGE_SIZE_PX, width * STILL_SCALE.stackedPerWidth);
    case 'compact-wide':
      return Math.min(STILL_IMAGE_SIZE_PX, height * STILL_SCALE.compactWidePerHeight, width * STILL_SCALE.compactWidePerWidth);
  }
}

export interface HeroLayout {
  composition: HeroComposition;
  /** Orb の中心（CSS のピクセル、画面の左上から） */
  centerX: number;
  centerY: number;
  /** 縦の画角（度） */
  fov: number;
  /** カメラの位置での、CSS の 1px あたりの長さ（Orb の中心の深さで） */
  unitsPerPixel: number;
}

/** 画面の大きさ（CSS のピクセル）から構図を求める。composition を省くと、幅と高さから決める */
export function computeHeroLayout(width: number, height: number, composition = heroCompositionFor(width, height)): HeroLayout {
  const center = ORB_CENTER[composition];
  // 静止画の1辺が、短辺の画角（tan = 18mm / 70mm）に当たる
  const halfTan = CAMERA_SENSOR_MM / 2 / CAMERA_LENS_MM;
  const unitsPerPixel = (2 * CAMERA_DISTANCE * halfTan) / stillImageSize(width, height, composition);
  const fov = (2 * Math.atan((height * unitsPerPixel) / 2 / CAMERA_DISTANCE) * 180) / Math.PI;
  return { composition, centerX: width * center.x, centerY: height * center.y, fov, unitsPerPixel };
}

/**
 * カメラに構図を当てはめる。カメラは原点（Orb の中心）を向き、CAMERA_DISTANCE だけ離れていること。
 * Orb が画面の (centerX, centerY) に来るよう、投影の窓をずらす。
 */
export function applyHeroLayout(camera: THREE.PerspectiveCamera, layout: HeroLayout, width: number, height: number) {
  camera.fov = layout.fov;
  camera.aspect = width / height;
  // 光軸（Orb の中心）が画面の中央に来る全体の窓から、Orb が (centerX, centerY) に来るようずらした窓を切り出す
  camera.setViewOffset(width, height, width / 2 - layout.centerX, height / 2 - layout.centerY, width, height);
  camera.updateProjectionMatrix();
}

/**
 * 画面の上の点（CSS のピクセル、左上から）を、Orb の中心からの深さ z の平面の上の座標にする。
 * root を傾けていない状態の写り方で計算する。
 */
export function screenToWorld(x: number, y: number, z: number, layout: HeroLayout): [number, number] {
  // その深さでの、CSS の 1px あたりの長さ
  const scale = (layout.unitsPerPixel * (CAMERA_DISTANCE - z)) / CAMERA_DISTANCE;
  return [(x - layout.centerX) * scale, (layout.centerY - y) * scale];
}
