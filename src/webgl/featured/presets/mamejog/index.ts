import * as THREE from 'three';
import { applyMameJogButtons, type ButtonGlow } from './buttons.ts';
import { applyMameJogDisc } from './disc.ts';

/*
 * MameJog の作り込み（preset: mamejog）。CapsuleChord の preset とはコードを共有しない（2026-12-11）。
 * ボタン（光の色と印字）、ジョグの円盤、AO の強さ。
 */

const AO_MAP_INTENSITY = 3.0;

/** MameJog の材質を置き換える。ボタンの光を返す（毎フレーム、描く前に update する） */
export function applyMameJogPreset(root: THREE.Object3D): ButtonGlow[] {
  const glows = applyMameJogButtons(root);
  applyMameJogDisc(root);
  // ボタンと円盤のほかの材質も、CapsuleChord と同じく AO を強める
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (material instanceof THREE.MeshStandardMaterial && material.aoMap) material.aoMapIntensity = AO_MAP_INTENSITY;
    }
  });
  return glows;
}
