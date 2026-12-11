import { z } from 'astro/zod';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { makeFeaturedSchema } from '../../src/lib/content/schema.ts';
import { featuredModelConfig, resolveFeaturedModelPath } from '../../src/lib/featured-model.ts';
import { aimCamera } from '../../src/webgl/featured/camera-aim.ts';
import { parseFeaturedModelConfig } from '../../src/webgl/featured/config.ts';
import { CAMERA_FAR, CAMERA_NEAR, degToRad, placeCamera, POINTER_FOLLOW_RATE, pointerTiltAngles } from '../../src/webgl/featured/framing.ts';
import { composeWorldTilt, restQuaternion } from '../../src/webgl/featured/world-tilt.ts';
import { screenFlash, SCREEN_FLASH } from '../../src/webgl/featured/presets/capsulechord/screen-flash.ts';

// 単体テストでは、画像の項目を文字列として扱う
const schema = makeFeaturedSchema(() => z.string());
const card = { description: ['紹介文'], actions: [{ kind: 'work', label: '詳しく見る' }] };

describe('Featured のスキーマの model', () => {
  it('src だけで通り、既定の値が入る', () => {
    const r = schema.parse({ ...card, model: { src: './model.glb' } });
    expect(r.model).toEqual({ src: './model.glb', rotation: [0, 0, 0], pointerTilt: 3.4, zoom: 0.7, fov: 30, pan: 0, tilt: 0 });
  });

  it('知らない項目、.glb でないファイル、知らない preset は失敗する', () => {
    expect(schema.safeParse({ ...card, model: { src: './model.glb', rotate: [0, 0, 0] } }).success).toBe(false);
    expect(schema.safeParse({ ...card, model: { src: './model.gltf' } }).success).toBe(false);
    expect(schema.safeParse({ ...card, model: { src: './model.glb', preset: 'other' } }).success).toBe(false);
    expect(schema.safeParse({ ...card, model: { src: './model.glb', rotation: [0, 0] } }).success).toBe(false);
    expect(schema.safeParse({ ...card, model: { src: './model.glb', zoom: 0 } }).success).toBe(false);
    expect(schema.safeParse({ ...card, model: { src: './model.glb', fov: 150 } }).success).toBe(false);
    // 箱を広げる倍率（canvasScale）と箱の縦横比（aspectRatio）は、2026-12-10 に廃止した（箱は __visual で決め、1:1 に固定）
    expect(schema.safeParse({ ...card, model: { src: './model.glb', canvasScale: 1 } }).success).toBe(false);
    expect(schema.safeParse({ ...card, model: { src: './model.glb', aspectRatio: 1 } }).success).toBe(false);
    expect(schema.safeParse({ ...card, model: { src: './model.glb', tilt: 90 } }).success).toBe(false);
  });

  it('model は省略できる', () => {
    expect(schema.parse(card).model).toBeUndefined();
  });
});

describe('3Dモデルのファイルの解決', () => {
  it('featured.yaml からの相対パスを、src/featured/ からのパスにする', () => {
    expect(resolveFeaturedModelPath('a', './m.glb')).toBe('/src/featured/a/m.glb');
    expect(resolveFeaturedModelPath('a', 'm.glb')).toBe('/src/featured/a/m.glb');
    expect(resolveFeaturedModelPath('a', '../b/m.glb')).toBe('/src/featured/b/m.glb');
  });

  it('src/featured/ の外や絶対パスは受け付けない', () => {
    expect(resolveFeaturedModelPath('a', '../../m.glb')).toBeNull();
    expect(resolveFeaturedModelPath('a', '/m.glb')).toBeNull();
    expect(resolveFeaturedModelPath('a', '..\\b\\m.glb')).toBeNull();
  });

  const model = { src: './m.glb', rotation: [1, 2, 3] as [number, number, number], pointerTilt: 2, zoom: 1, fov: 40, pan: 5, tilt: -3 };
  const urls = { '/src/featured/a/m.glb': '/_astro/m.HASH.glb' };

  it('カードに渡す設定を作る', () => {
    expect(featuredModelConfig('a', model, { isPrivateCard: false, urls })).toEqual({
      url: '/_astro/m.HASH.glb',
      preset: undefined,
      rotation: [1, 2, 3],
      pointerTilt: 2,
      zoom: 1,
      fov: 40,
      pan: 5,
      tilt: -3,
    });
    expect(featuredModelConfig('a', undefined, { isPrivateCard: false, urls })).toBeUndefined();
  });

  it('ファイルがなければ、ファイル名を示して失敗する', () => {
    expect(() => featuredModelConfig('a', { ...model, src: './x.glb' }, { isPrivateCard: false, urls })).toThrow(/x\.glb/);
  });

  it('Private の Featured のモデルは、まだ扱わない（ビルドを止める）', () => {
    expect(() => featuredModelConfig('a', model, { isPrivateCard: true, urls })).toThrow(/Private/);
  });
});

describe('data 属性の設定の読み取り', () => {
  const valid = { url: '/m.glb', rotation: [1, 2, 3], pointerTilt: 3, zoom: 0.7, fov: 30, pan: 0, tilt: 0 };

  it('正しい形なら読める', () => {
    expect(parseFeaturedModelConfig(JSON.stringify({ ...valid, preset: 'capsulechord' }))).toEqual({
      ...valid,
      preset: 'capsulechord',
    });
  });

  it('形が違えば null', () => {
    expect(parseFeaturedModelConfig(undefined)).toBeNull();
    expect(parseFeaturedModelConfig('{')).toBeNull();
    expect(parseFeaturedModelConfig(JSON.stringify({ ...valid, url: '' }))).toBeNull();
    expect(parseFeaturedModelConfig(JSON.stringify({ ...valid, rotation: [1, 2] }))).toBeNull();
    expect(parseFeaturedModelConfig(JSON.stringify({ ...valid, zoom: 0 }))).toBeNull();
    expect(parseFeaturedModelConfig(JSON.stringify({ ...valid, fov: 0 }))).toBeNull();
    expect(parseFeaturedModelConfig(JSON.stringify({ ...valid, pan: '1' }))).toBeNull();
    expect(parseFeaturedModelConfig(JSON.stringify({ ...valid, preset: 'other' }))).toBeNull();
  });
});

describe('3Dモデルの写し方', () => {
  it('画角 30°では元の実装と同じ位置になる', () => {
    const p = placeCamera(2, 0.7, 30);
    expect(p.position[0]).toBeCloseTo(0.36);
    expect(p.position[1]).toBeCloseTo(1.04);
    expect(p.position[2]).toBeCloseTo((2 / 2 / Math.tan(degToRad(15))) * 0.7);
  });

  it('手前と奥の範囲は、今のモデル（実寸）を包む球を余裕を持って収める', () => {
    // [最も長い辺, モデルを包む球の半径, zoom, 画角]（CapsuleChord と MameJog の featured.yaml と .glb の値）
    const models = [
      [0.154, 0.087, 0.96, 47],
      [0.18, 0.112, 1.15, 47],
    ] as const;
    for (const [maxDimension, radius, zoom, fov] of models) {
      const distance = Math.hypot(...placeCamera(maxDimension, zoom, fov).position);
      expect(CAMERA_NEAR).toBeLessThan((distance - radius) / 2);
      expect(CAMERA_FAR).toBeGreaterThan((distance + radius) * 2);
    }
  });

  it('画角を広げると、同じ向きのままカメラが近づき、写る大きさは変わらない', () => {
    const narrow = placeCamera(2, 0.7, 30);
    const wide = placeCamera(2, 0.7, 60);
    const ratio = wide.position[2] / narrow.position[2];
    expect(ratio).toBeLessThan(1);
    expect(wide.position[0] / narrow.position[0]).toBeCloseTo(ratio);
    expect(wide.position[1] / narrow.position[1]).toBeCloseTo(ratio);
    // 写る大きさは 距離 × tan(画角 / 2) に反比例する
    expect(wide.position[2] * Math.tan(degToRad(30))).toBeCloseTo(narrow.position[2] * Math.tan(degToRad(15)));
  });

  it('pan・tilt でカメラを首振りさせると、モデルの中心が canvas の中で動く', () => {
    const project = (pan: number, tilt: number) => {
      const camera = new THREE.PerspectiveCamera(40, 1, 0.01, 100);
      camera.position.set(0.3, 0.8, 2);
      aimCamera(camera, pan, tilt);
      return new THREE.Vector3(0, 0, 0).project(camera);
    };
    const center = project(0, 0);
    expect(center.x).toBeCloseTo(0);
    expect(center.y).toBeCloseTo(0);
    // 右を向くとモデルは左へ、上を向くとモデルは下へ寄る
    expect(project(5, 0).x).toBeLessThan(-0.01);
    expect(Math.abs(project(5, 0).y)).toBeLessThan(0.01);
    expect(project(0, 5).y).toBeLessThan(-0.01);
  });

  it('ポインターが中央なら傾けず、端なら最大 tilt だけ傾ける', () => {
    const rest = pointerTiltAngles(5, { x: 0, y: 0 });
    expect(rest.x).toBeCloseTo(0);
    expect(rest.z).toBeCloseTo(0);
    const corner = pointerTiltAngles(5, { x: 1, y: 1 });
    expect(corner.x).toBeCloseTo(degToRad(5));
    expect(corner.z).toBeCloseTo(degToRad(-5));
    // 画面の外へ出ても、それ以上は傾けない
    expect(pointerTiltAngles(5, { x: 3, y: -3 })).toEqual(pointerTiltAngles(5, { x: 1, y: -1 }));
  });

  it('マウスの傾きは、静止の向きにかかわらずワールドの軸の回りに掛かる', () => {
    const rest = restQuaternion([25, 55, 18]);
    const tilted = composeWorldTilt(rest, degToRad(10), 0, new THREE.Quaternion());
    // 傾いた分（tilted × rest⁻¹）は、ワールドの X 軸の回りの 10°
    const delta = tilted.clone().multiply(rest.clone().invert());
    const expected = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), degToRad(10));
    expect(delta.angleTo(expected)).toBeCloseTo(0);
    // 傾けなければ、静止の向きのまま
    expect(composeWorldTilt(rest, 0, 0, new THREE.Quaternion()).angleTo(rest)).toBeCloseTo(0);
  });

  it('追従の速さは、60fps で1フレームに差の 0.2 を縮める', () => {
    expect(1 - Math.exp(-POINTER_FOLLOW_RATE / 60)).toBeCloseTo(0.2);
  });
});

describe('CapsuleChord の画面の枠', () => {
  const beat = 60 / SCREEN_FLASH.bpm;

  it('小節の頭は黄色、ほかの拍は灰色で光り、消えていく', () => {
    expect(screenFlash(0)?.color).toEqual([...SCREEN_FLASH.barHeadColor]);
    expect(screenFlash(beat)?.color).toEqual([...SCREEN_FLASH.beatColor]);
    const fading = screenFlash(SCREEN_FLASH.durationSec / 2)!.color;
    expect(fading[0]).toBeLessThan(SCREEN_FLASH.barHeadColor[0]);
    expect(fading[0]).toBeGreaterThan(0);
  });

  it('光り終えたら null', () => {
    expect(screenFlash(SCREEN_FLASH.durationSec + 0.01)).toBeNull();
    expect(screenFlash(beat * 4)?.color).toEqual([...SCREEN_FLASH.barHeadColor]);
  });
});
