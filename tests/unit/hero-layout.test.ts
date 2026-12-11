import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CAMERA_DISTANCE, STILL_IMAGE_SIZE_PX, applyHeroLayout, computeHeroLayout, heroCompositionFor, screenToWorld, stillImageSize } from '../../src/webgl/hero/layout.ts';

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

  it('構図は、1024px より広ければデスクトップ、狭ければ縦長か横長かで決まる', () => {
    expect(heroCompositionFor(1440, 900)).toBe('desktop');
    expect(heroCompositionFor(1025, 1400)).toBe('desktop');
    expect(heroCompositionFor(1024, 1366)).toBe('stacked');
    expect(heroCompositionFor(375, 812)).toBe('stacked');
    expect(heroCompositionFor(1024, 768)).toBe('compact-wide');
    expect(heroCompositionFor(568, 320)).toBe('compact-wide');
  });

  it('縦長の狭い画面では、Orb の中心が左右の中央・上から26%に来る', () => {
    const center = project(390, 844, new THREE.Vector3());
    expect(center.x).toBeCloseTo(195, 3);
    expect(center.y).toBeCloseTo(844 * 0.26, 3);
  });

  it('横長の狭い画面では、Orb の中心がデスクトップと同じ左から29%・上下の中央に来る', () => {
    const center = project(568, 320, new THREE.Vector3());
    expect(center.x).toBeCloseTo(568 * 0.29, 3);
    expect(center.y).toBeCloseTo(160, 3);
  });

  /** Orb（半径1）の画面の上の直径 */
  const orbDiameter = (width: number, height: number) =>
    project(width, height, new THREE.Vector3(1, 0, 0)).x - project(width, height, new THREE.Vector3(-1, 0, 0)).x;

  it('狭い画面では、Orb の直径が静止画の大きさに比例して縮む（HomeBackdrop.astro の CSS と同じ式）', () => {
    // 縦長: 静止画は min(984px, 159cqw)。Orb は幅の約62%
    expect(stillImageSize(375, 812, 'stacked')).toBeCloseTo(375 * 1.59, 6);
    expect(orbDiameter(375, 812) / 375).toBeCloseTo(0.618, 2);
    // 横長: 静止画は min(984px, 180cqh, 128cqw)
    expect(stillImageSize(568, 320, 'compact-wide')).toBeCloseTo(320 * 1.8, 6);
    expect(stillImageSize(1024, 768, 'compact-wide')).toBe(STILL_IMAGE_SIZE_PX);
    // 縦長のタブレットでは、上限（デスクトップと同じ大きさ）で止まる
    expect(orbDiameter(768, 1024)).toBeCloseTo(382.7, 0);
    for (const [width, height] of [
      [375, 812],
      [320, 568],
      [568, 320],
    ]) {
      expect(orbDiameter(width, height) / 382.7).toBeCloseTo(stillImageSize(width, height, heroCompositionFor(width, height)) / 984, 3);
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
      const [wx, wy] = screenToWorld(x, y, z, computeHeroLayout(width, height));
      const point = project(width, height, new THREE.Vector3(wx, wy, z));
      expect(point.x).toBeCloseTo(x, 3);
      expect(point.y).toBeCloseTo(y, 3);
    }
  });
});
