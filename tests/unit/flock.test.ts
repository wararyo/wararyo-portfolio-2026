import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Flock } from '../../src/webgl/hero/flock/Flock.ts';
import { buildIntroPath, resolveIntroControls, screenAnchorToLocal } from '../../src/webgl/hero/flock/intro-path.ts';
import { FLOCK_INTRO_PARAMS, FLOCK_PARAMS } from '../../src/webgl/hero/flock/params.ts';
import { applyHeroLayout, CAMERA_DISTANCE, computeHeroLayout as computeLayoutFromStill, type StillRect } from '../../src/webgl/hero/layout.ts';
import { LOGO_PLANE_Z } from '../../src/webgl/hero/logo-plane.ts';

const SIZES: Array<[number, number]> = [
  [1440, 900],
  [1280, 720],
  [2560, 1440],
  [1024, 1366],
  [1024, 768],
  [768, 1024],
  [390, 844],
  [320, 568],
  [568, 320],
];

type Composition = 'desktop' | 'stacked' | 'compact-wide';

/** 画面の大きさから、ヒーローの構図を決める（HomeBackdrop.astro・Hero.astro のメディアクエリと同じ条件） */
const compositionFor = (width: number, height: number): Composition =>
  width > 1024 ? 'desktop' : height >= width ? 'stacked' : 'compact-wide';

/**
 * 静止画の位置と大きさ（CSS のピクセル）。HomeBackdrop.astro の .backdrop__still をテストのために写したもの
 * （svh・lvh・cqh は画面の高さとする）。実際の画面では WebGL が静止画を測るので、CSS を変えてもサイトはずれない。
 * ここは、いろいろな構図で導入の曲線を確かめるための近似で、CSS を大きく変えたら合わせる
 */
const stillRectFor = (width: number, height: number): StillRect => {
  switch (compositionFor(width, height)) {
    case 'desktop':
      return { centerX: width * 0.29, centerY: height * 0.5, size: 984 };
    case 'stacked':
      return {
        centerX: width * (width <= 560 ? 0.5 : 0.58),
        centerY: Math.max(height * 0.5 - 256, height * 0.25),
        size: Math.min(984, width * 1.2),
      };
    case 'compact-wide':
      return { centerX: width * (width <= 560 ? 0.5 : 0.29), centerY: height * 0.5, size: Math.min(984, height * 1.8, width * 1.2) };
  }
};

const computeHeroLayout = (width: number, height: number) => computeLayoutFromStill(width, height, stillRectFor(width, height));

/** 構図どおりのカメラで、Orb の中心のローカル座標の点を画面の CSS のピクセルへ写す */
const projector = (width: number, height: number) => {
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  camera.position.set(0, 0, CAMERA_DISTANCE);
  camera.updateMatrixWorld();
  applyHeroLayout(camera, computeHeroLayout(width, height), width, height);
  return (point: readonly [number, number, number]) => {
    const ndc = new THREE.Vector3(...point).project(camera);
    return { x: (ndc.x * 0.5 + 0.5) * width, y: (0.5 - ndc.y * 0.5) * height };
  };
};

const isOffscreen = ({ x, y }: { x: number; y: number }, width: number, height: number) =>
  x < 0 || x > width || y < 0 || y > height;

describe('導入の曲線', () => {
  it('始点と、上へ抜ける点は、画面の大きさによらず画面の外にある', () => {
    for (const [width, height] of SIZES) {
      const project = projector(width, height);
      const [start, exit] = resolveIntroControls(computeHeroLayout(width, height), width, height);
      expect(isOffscreen(project(start), width, height), `start ${width}x${height}`).toBe(true);
      expect(isOffscreen(project(exit), width, height), `exit ${width}x${height}`).toBe(true);
    }
  });

  it('始点と終点は、固定の座標と画面に対する位置を screenBlend の割合で混ぜる', () => {
    const [width, height] = [390, 844];
    const layout = computeHeroLayout(width, height);
    const at = (screenBlend: number) => resolveIntroControls(layout, width, height, { ...FLOCK_INTRO_PARAMS, screenBlend });
    const startScreen = screenAnchorToLocal(FLOCK_INTRO_PARAMS.startScreen, layout, width, height);
    const exitScreen = screenAnchorToLocal(FLOCK_INTRO_PARAMS.exitScreen, layout, width, height);
    for (let c = 0; c < 3; c += 1) {
      expect(at(0)[0][c]).toBeCloseTo(FLOCK_INTRO_PARAMS.start[c]);
      expect(at(0)[1][c]).toBeCloseTo(FLOCK_INTRO_PARAMS.exit[c]);
      expect(at(1)[0][c]).toBeCloseTo(startScreen[c]);
      expect(at(1)[1][c]).toBeCloseTo(exitScreen[c]);
      expect(at(0.5)[0][c]).toBeCloseTo((FLOCK_INTRO_PARAMS.start[c] + startScreen[c]) / 2);
    }
  });

  it('始点の手前に足した点も画面の外にあり、長さは単調に増える', () => {
    const [width, height] = [1440, 900];
    const controls = resolveIntroControls(computeHeroLayout(width, height), width, height);
    const path = buildIntroPath(controls, FLOCK_INTRO_PARAMS.preRollSec * FLOCK_PARAMS.speed + FLOCK_INTRO_PARAMS.leadIn);
    expect(isOffscreen(projector(width, height)(path.controls[0]), width, height)).toBe(true);
    for (let i = 1; i < path.samples; i += 1) expect(path.lengths[i]).toBeGreaterThan(path.lengths[i - 1]);
    expect(path.exitLength).toBeGreaterThan(0);
    expect(path.exitLength).toBeLessThan(path.lengths[path.samples - 1]);
  });
});

/**
 * 導入のロゴの矩形（CSS のピクセル）。Hero.astro の .hero__stage-logo をテストのために写したもの（ヒーローの高さは画面の高さとする）
 * - デスクトップ: 上下は 46% の位置が中心、左端は 55%、幅は clamp(256px, 34vw, 490px)
 * - 縦長のタブレット: 上端は 46% の位置からロゴの高さだけ下、左端は max(--page-inline, 50% - 304px)、幅は min(72vw, 420px)
 * - スマートフォン: 上端は 46% の位置からロゴの高さだけ下、左右の中央、幅は min(70vw, 360px)
 * - 横長のタブレット: 上下は 50% の位置が中心、左端は 52%、幅は clamp(192px, 36vw, 490px)
 */
const stageLogoRect = (width: number, height: number) => {
  const composition = compositionFor(width, height);
  const aspect = 20.6079 / 110.6255;
  const rect = (left: number, top: number, logoWidth: number) => ({ left, top, right: left + logoWidth, bottom: top + logoWidth * aspect });
  if (width <= 560) {
    const logoWidth = Math.min(width * 0.7, 360);
    return rect(width / 2 - logoWidth / 2, height * 0.46 + logoWidth * aspect, logoWidth);
  }
  if (composition === 'stacked') {
    const logoWidth = Math.min(width * 0.72, 420);
    const pageInline = Math.min(Math.max(20, width * 0.055), 80);
    return rect(Math.max(pageInline, width / 2 - 304), height * 0.46 + logoWidth * aspect, logoWidth);
  }
  const logoWidth = composition === 'desktop' ? Math.min(Math.max(256, width * 0.34), 490) : Math.min(Math.max(192, width * 0.36), 490);
  const left = width * (composition === 'desktop' ? 0.55 : 0.52);
  return rect(left, height * (composition === 'desktop' ? 0.46 : 0.5) - (logoWidth * aspect) / 2, logoWidth);
};

describe('導入の曲線とロゴの前後関係', () => {
  // 群れの広がりと Ribbon の太さの分の余裕
  const SCREEN_MARGIN = 48;
  const DEPTH_MARGIN = 0.6;

  it('画面の上でロゴと重なるところでは、曲線がロゴの板の深さから十分に離れている', () => {
    for (const [width, height] of SIZES) {
      const project = projector(width, height);
      const rect = stageLogoRect(width, height);
      const path = buildIntroPath(
        resolveIntroControls(computeHeroLayout(width, height), width, height),
        FLOCK_INTRO_PARAMS.preRollSec * FLOCK_PARAMS.speed + FLOCK_INTRO_PARAMS.leadIn,
      );
      for (let i = 0; i < path.samples; i += 1) {
        const point = [path.points[i * 3], path.points[i * 3 + 1], path.points[i * 3 + 2]] as const;
        const { x, y } = project(point);
        const overlaps =
          x > rect.left - SCREEN_MARGIN && x < rect.right + SCREEN_MARGIN && y > rect.top - SCREEN_MARGIN && y < rect.bottom + SCREEN_MARGIN;
        if (!overlaps) continue;
        expect(Math.abs(point[2] - LOGO_PLANE_Z), `${width}x${height} sample ${i} z=${point[2].toFixed(2)}`).toBeGreaterThan(DEPTH_MARGIN);
      }
    }
  });

  it('横切る区間（画面の上へ抜けるまで）は、ロゴの板より手前を通る', () => {
    const [width, height] = [1440, 900];
    const path = buildIntroPath(resolveIntroControls(computeHeroLayout(width, height), width, height), 0);
    for (let i = 0; i < path.samples && path.lengths[i] <= path.exitLength; i += 1) {
      expect(path.points[i * 3 + 2]).toBeGreaterThan(LOGO_PLANE_Z + DEPTH_MARGIN);
    }
  });

  it('ロゴの板は、周回の殻より手前にある', () => {
    expect(LOGO_PLANE_Z - DEPTH_MARGIN).toBeGreaterThan(FLOCK_PARAMS.shellRadius);
  });
});

describe('Flock', () => {
  it('同じ seed なら、同じ動きになる', () => {
    const a = new Flock();
    const b = new Flock();
    for (let i = 0; i < 30; i += 1) {
      a.advance(1 / 60);
      b.advance(1 / 60);
    }
    expect(Array.from(a.headPositions)).toEqual(Array.from(b.headPositions));
  });

  it('フレームレートによらず、同じ時間なら同じ位置になる', () => {
    const at30 = new Flock();
    const at60 = new Flock();
    for (let i = 0; i < 30; i += 1) at30.advance(1 / 30);
    for (let i = 0; i < 60; i += 1) at60.advance(1 / 60);
    expect(Array.from(at30.headPositions)).toEqual(Array.from(at60.headPositions));
  });

  it('導入は startIntro() まで止まっていて、始めると横切ってから周回に入る', () => {
    const [width, height] = [1440, 900];
    const flock = new Flock({ introControls: resolveIntroControls(computeHeroLayout(width, height), width, height) });
    const before = Array.from(flock.headPositions);
    for (let i = 0; i < 60; i += 1) flock.advance(1 / 60);
    expect(Array.from(flock.headPositions)).toEqual(before);
    expect(flock.introAmount).toBe(1);

    flock.startIntro();
    let previous = flock.introProgress;
    let seconds = 0;
    while (flock.introProgress < 1 && seconds < 30) {
      flock.advance(1 / 60);
      seconds += 1 / 60;
      expect(flock.introProgress).toBeGreaterThanOrEqual(previous);
      previous = flock.introProgress;
    }
    expect(flock.introProgress).toBe(1);
    expect(flock.introAmount).toBe(0);
    expect(flock.timeScale).toBe(1);
  });
});
