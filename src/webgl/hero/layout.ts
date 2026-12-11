import type * as THREE from 'three';

/*
 * ヒーローの構図（Orb の画面上の位置と大きさ）。three の値は型だけを使う純粋な計算。
 *
 * 静止画（HomeBackdrop.astro の Concept-Transparent.png）と同じ構図にする。
 * 静止画は Concept.blend のカメラ（70mm / センサー 36mm、Orb から 10m）で正方形に描いたもので、
 * Orb の中心が画像の中心に来る。WebGL でも同じカメラの写り方にし、「静止画の正方形が短辺の画角に当たる」ように画角を決める。
 *
 * 静止画の位置と大きさは CSS（HomeBackdrop.astro の .backdrop__still）だけで決め、WebGL はそれを測って同じ構図にする
 * （HeroScene.ts の measureStill）。導入のロゴを DOM のロゴから測るのと同じ考え方で、数字を CSS と TS の2か所に持たない。
 *
 * Orb を画面の中央からずらすときは、Orb を動かさずに投影の窓をずらす（setViewOffset。レンズのシフト）。
 * Orb は常にカメラの正面にあるので、静止画と同じ見え方になる。
 */

/** Concept.blend のカメラ */
export const CAMERA_LENS_MM = 70;
export const CAMERA_SENSOR_MM = 36;
/** カメラから Orb の中心までの距離 */
export const CAMERA_DISTANCE = 10;

/** デスクトップの静止画の大きさ（CSS のピクセル）。このとき Orb の直径が約383pxになる */
export const STILL_IMAGE_SIZE_PX = 984;

/** 静止画の画面の上の位置と大きさ（CSS のピクセル、canvas の左上から） */
export interface StillRect {
  /** 静止画の中心（= Orb の中心） */
  centerX: number;
  centerY: number;
  /** 静止画の1辺 */
  size: number;
}

/**
 * デスクトップの静止画の位置と大きさ（左から29%・上下の中央、984px）。HomeBackdrop.astro のデスクトップの指定と同じ。
 * 静止画を測れないとき（要素がない、大きさが 0）と、単体テストで使う
 */
export function desktopStillRect(width: number, height: number): StillRect {
  return { centerX: width * 0.29, centerY: height * 0.5, size: STILL_IMAGE_SIZE_PX };
}

export interface HeroLayout {
  /** Orb の中心（CSS のピクセル、画面の左上から） */
  centerX: number;
  centerY: number;
  /** 縦の画角（度） */
  fov: number;
  /** カメラの位置での、CSS の 1px あたりの長さ（Orb の中心の深さで） */
  unitsPerPixel: number;
}

/** 画面の大きさと静止画の位置・大きさ（CSS のピクセル）から構図を求める。still を省くとデスクトップの構図 */
export function computeHeroLayout(width: number, height: number, still = desktopStillRect(width, height)): HeroLayout {
  // 静止画の1辺が、短辺の画角（tan = 18mm / 70mm）に当たる
  const halfTan = CAMERA_SENSOR_MM / 2 / CAMERA_LENS_MM;
  const unitsPerPixel = (2 * CAMERA_DISTANCE * halfTan) / still.size;
  const fov = (2 * Math.atan((height * unitsPerPixel) / 2 / CAMERA_DISTANCE) * 180) / Math.PI;
  return { centerX: still.centerX, centerY: still.centerY, fov, unitsPerPixel };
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
