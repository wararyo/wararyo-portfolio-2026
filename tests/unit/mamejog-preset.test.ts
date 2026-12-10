import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BUTTON_GLOW_COLORS, buttonGlowColor } from '../../src/webgl/featured/presets/mamejog/buttons.ts';
import { findPlaWhite } from '../../src/webgl/featured/presets/mamejog/disc.ts';
import { applyMameJogPreset } from '../../src/webgl/featured/presets/mamejog/index.ts';

// MameJog の作り込み（preset: mamejog）。シェーダーの見た目は E2E とプレビューで確かめる

/** MameJog.glb と同じ名前の材質とメッシュで、小さなモデルを作る */
function makeModel() {
  const print = new THREE.Texture();
  print.channel = 1;
  const ao = new THREE.Texture();
  const silicone = new THREE.MeshStandardMaterial({ name: 'Silicone', emissiveMap: print, aoMap: ao });
  const root = new THREE.Group();
  for (const name of ['SyncL', 'CueR', 'PlayL', 'HotCueL1']) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), silicone);
    mesh.name = name;
    root.add(mesh);
  }
  const disc = new THREE.Mesh(new THREE.BoxGeometry(), [
    new THREE.MeshStandardMaterial({ name: 'PLA_Black', aoMap: ao }),
    new THREE.MeshStandardMaterial({ name: 'Disc', emissiveMap: print, aoMap: ao }),
  ]);
  disc.name = 'DiscL';
  const white = new THREE.MeshStandardMaterial({ name: 'PLA_White', color: 0xf0f0e8, roughness: 0.8, metalness: 0 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(), white);
  body.name = 'MameJog';
  root.add(disc, body);
  return { root, print, ao };
}

const materialOf = (root: THREE.Object3D, name: string) => (root.getObjectByName(name) as THREE.Mesh).material;

describe('MameJog のボタンの光の色', () => {
  it('名前の先頭で決まり、HotCue は Cue と取り違えない', () => {
    expect(buttonGlowColor('SyncL')).toBe(BUTTON_GLOW_COLORS.sync);
    expect(buttonGlowColor('CueR')).toBe(BUTTON_GLOW_COLORS.cue);
    expect(buttonGlowColor('PlayL')).toBe(BUTTON_GLOW_COLORS.play);
    expect(buttonGlowColor('HotCueL1')).toBe(BUTTON_GLOW_COLORS.default);
    expect(buttonGlowColor('hotcueR4')).toBe(BUTTON_GLOW_COLORS.default);
  });
});

describe('MameJog の材質の置き換え', () => {
  it('Silicone のメッシュだけをボタンの材質にし、ボタンの数だけ光を返す', () => {
    const { root } = makeModel();
    const glows = applyMameJogPreset(root);
    expect(glows).toHaveLength(4);
    for (const name of ['SyncL', 'CueR', 'PlayL', 'HotCueL1']) {
      expect(materialOf(root, name)).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    }
    expect(materialOf(root, 'MameJog')).not.toBeInstanceOf(THREE.MeshPhysicalMaterial);
  });

  it('印字のマスク（emissiveMap）と2つ目の UV を引き継ぎ、光らせない', () => {
    const { root, print } = makeModel();
    applyMameJogPreset(root);
    const button = materialOf(root, 'SyncL') as THREE.MeshPhysicalMaterial;
    expect(button.emissiveMap).toBe(print);
    expect(button.emissiveMap?.channel).toBe(1);
    expect(button.emissiveIntensity).toBe(0);
    // ボタンごとに別の材質になる（光の中心と色が違うため）
    expect(materialOf(root, 'CueR')).not.toBe(button);
  });

  it('円盤（Disc）を置き換え、白の部分に PLA_White の見た目を使う', () => {
    const { root, print } = makeModel();
    const white = findPlaWhite(root);
    expect(white?.color.getHex()).toBe(new THREE.Color(0xf0f0e8).getHex());
    expect(white?.roughness).toBeCloseTo(0.8);
    applyMameJogPreset(root);
    const [black, disc] = materialOf(root, 'DiscL') as THREE.MeshStandardMaterial[];
    expect(black.name).toBe('PLA_Black');
    expect(disc.name).toBe('Disc');
    expect(disc.emissiveMap).toBe(print);
    expect(disc.emissiveIntensity).toBe(0);
    expect(disc.metalness).toBeGreaterThan(0.5);
  });

  it('AO の強さを全材質で 3 にする', () => {
    const { root } = makeModel();
    applyMameJogPreset(root);
    const [black, disc] = materialOf(root, 'DiscL') as THREE.MeshStandardMaterial[];
    expect(black.aoMapIntensity).toBe(3);
    expect(disc.aoMapIntensity).toBe(3);
    expect((materialOf(root, 'SyncL') as THREE.MeshStandardMaterial).aoMapIntensity).toBe(3);
  });
});
