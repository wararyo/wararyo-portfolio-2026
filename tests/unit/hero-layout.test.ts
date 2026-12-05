import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CAMERA_DISTANCE, applyHeroLayout, computeHeroLayout, screenToWorld } from '../../src/webgl/hero/layout.ts';

/** カメラを構図どおりに置き、世界の点を画面の CSS のピクセルへ写す */
const project = (width: number, height: number, point: THREE.Vector3) => {
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0, CAMERA_DISTANCE);
  camera.updateMatrixWorld();
  applyHeroLayout(camera, computeHeroLayout(width, height), width, height);
  const ndc = point.clone().project(camera);
  return { x: (ndc.x * 0.5 + 0.5) * width, y: (0.5 - ndc.y * 0.5) * height };
};

describe('ヒーローの構図', () => {
  it('広い画面では、Orb の中心が左から29%・上下の中央に来る', () => {
    const center = project(1440, 960, new THREE.Vector3());
    expect(center.x).toBeCloseTo(1440 * 0.29, 3);
    expect(center.y).toBeCloseTo(480, 3);
  });

  it('832px 以下では、Orb の中心が左右の中央・上から24%に来る', () => {
    const center = project(390, 844, new THREE.Vector3());
    expect(center.x).toBeCloseTo(195, 3);
    expect(center.y).toBeCloseTo(844 * 0.24, 3);
  });

  it('Orb（半径1）の直径は、画面の大きさによらず静止画と同じ約383px', () => {
    for (const [width, height] of [
      [1440, 960],
      [2560, 1440],
      [1024, 1366],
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
      const [wx, wy] = screenToWorld(x, y, z, computeHeroLayout(width, height));
      const point = project(width, height, new THREE.Vector3(wx, wy, z));
      expect(point.x).toBeCloseTo(x, 3);
      expect(point.y).toBeCloseTo(y, 3);
    }
  });
});
