import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CAMERA_DISTANCE,
  STILL_IMAGE_SIZE_PX,
  type StillRect,
  applyHeroLayout,
  computeHeroLayout,
  desktopStillRect,
  screenToWorld,
} from '../../src/webgl/hero/layout.ts';

/** カメラを構図どおりに置き、世界の点を画面の CSS のピクセルへ写す */
const project = (width: number, height: number, point: THREE.Vector3, still?: StillRect) => {
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0, CAMERA_DISTANCE);
  camera.updateMatrixWorld();
  applyHeroLayout(camera, computeHeroLayout(width, height, still), width, height);
  const ndc = point.clone().project(camera);
  return { x: (ndc.x * 0.5 + 0.5) * width, y: (0.5 - ndc.y * 0.5) * height };
};

/** Orb（半径1）の画面の上の直径 */
const orbDiameter = (width: number, height: number, still?: StillRect) =>
  project(width, height, new THREE.Vector3(1, 0, 0), still).x - project(width, height, new THREE.Vector3(-1, 0, 0), still).x;

describe('ヒーローの構図', () => {
  it('静止画を測れないときはデスクトップの構図で、Orb の中心が左から29%・上下の中央に来る', () => {
    expect(desktopStillRect(1440, 960)).toEqual({ centerX: 1440 * 0.29, centerY: 480, size: STILL_IMAGE_SIZE_PX });
    const center = project(1440, 960, new THREE.Vector3());
    expect(center.x).toBeCloseTo(1440 * 0.29, 3);
    expect(center.y).toBeCloseTo(480, 3);
  });

  it('Orb の中心は、測った静止画の中心に来る', () => {
    for (const [width, height, still] of [
      [390, 844, { centerX: 226, centerY: 211, size: 468 }],
      [568, 320, { centerX: 165, centerY: 160, size: 576 }],
      [768, 1024, { centerX: 445, centerY: 256, size: 922 }],
    ] as Array<[number, number, StillRect]>) {
      const center = project(width, height, new THREE.Vector3(), still);
      expect(center.x).toBeCloseTo(still.centerX, 3);
      expect(center.y).toBeCloseTo(still.centerY, 3);
    }
  });

  it('Orb の直径は、測った静止画の大きさに比例する（984px のとき約383px）', () => {
    for (const [width, height, size] of [
      [375, 812, 450],
      [320, 568, 384],
      [568, 320, 576],
      [768, 1024, 922],
    ]) {
      const still = { centerX: width / 2, centerY: height / 2, size };
      expect(orbDiameter(width, height, still)).toBeCloseTo((382.7 * size) / STILL_IMAGE_SIZE_PX, 0);
    }
  });

  it('デスクトップでは、Orb（半径1）の直径は画面の大きさによらず静止画と同じ約383px', () => {
    for (const [width, height] of [
      [1440, 960],
      [2560, 1440],
      [1280, 720],
    ]) {
      // 光軸の上で、Orb の中心の深さにある点どうしの距離
      const left = project(width, height, new THREE.Vector3(-1, 0, 0));
      const right = project(width, height, new THREE.Vector3(1, 0, 0));
      expect(right.x - left.x).toBeCloseTo(984 * (2 / (2 * CAMERA_DISTANCE * (18 / 70))), 3);
      expect(right.x - left.x).toBeCloseTo(382.7, 0);
    }
  });

  it('画面の点を奥行きのある平面に置くと、その点に写る（ロゴの板を DOM のロゴに重ねるのに使う）', () => {
    for (const [width, height, x, y, z] of [
      [1440, 900, 720, 330, 3],
      [2560, 1440, 1900, 100, 6],
      [390, 844, 30, 700, -1],
    ]) {
      const still = { centerX: width * 0.6, centerY: height * 0.3, size: Math.min(984, width) };
      const [wx, wy] = screenToWorld(x, y, z, computeHeroLayout(width, height, still));
      const point = project(width, height, new THREE.Vector3(wx, wy, z), still);
      expect(point.x).toBeCloseTo(x, 3);
      expect(point.y).toBeCloseTo(y, 3);
    }
  });
});
