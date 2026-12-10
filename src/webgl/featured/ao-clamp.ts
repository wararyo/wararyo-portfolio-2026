import * as THREE from 'three';

/*
 * AO（aoMap）の効き方を 0〜1 に収める（2026-12-11）。
 *
 * three の AO は `(テクスチャの値 - 1) × aoMapIntensity + 1` で、Featured では強さを 3 にしている。
 * そのため、テクスチャが 0.67 より暗い所では AO がマイナスになり、環境マップからの光がマイナスになる。
 * マイナスの光は ACES のトーンマッピングで明るい色になり、いちばん暗いはずの所（MameJog のノブの根本など）が
 * 白く見えていた。three の aomap_fragment を写し、計算した AO を clamp する。
 */

const AO_LINE = /float ambientOcclusion = (.+);/;

/** three の aomap_fragment に、AO を 0〜1 に収める clamp を足したもの */
export function clampedAoMapFragment(chunk: string = THREE.ShaderChunk.aomap_fragment): string {
  if (!AO_LINE.test(chunk)) {
    // three を上げて aomap_fragment の形が変わったとき（単体テストで気づけるようにしてある）
    throw new Error('three の aomap_fragment に ambientOcclusion の行が見つからない');
  }
  return chunk.replace(AO_LINE, 'float ambientOcclusion = clamp( $1, 0.0, 1.0 );');
}

const CLAMPED = new WeakSet<THREE.Material>();

/**
 * aoMap を持つ材質の AO を 0〜1 に収める。すでに onBeforeCompile がある材質（ボタンの光など）にも重ねられる。
 * 同じ材質に何度呼んでもよい（2回目からは何もしない）。
 */
export function clampAoMap(material: THREE.Material) {
  if (CLAMPED.has(material) || !('aoMap' in material) || !material.aoMap) return;
  CLAMPED.add(material);
  const previous = material.onBeforeCompile.bind(material);
  const previousKey = material.customProgramCacheKey();
  const fragment = clampedAoMapFragment();
  material.onBeforeCompile = (shader, renderer) => {
    previous(shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', fragment);
  };
  // 元の材質のプログラムと取り違えないよう、キャッシュのキーを分ける
  material.customProgramCacheKey = () => `${previousKey}|featured-ao-clamp-v1`;
  material.needsUpdate = true;
}

/** モデルの中の、aoMap を持つすべての材質の AO を 0〜1 に収める */
export function clampAoMapsIn(root: THREE.Object3D) {
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) clampAoMap(material);
  });
}
