import * as THREE from 'three';

/*
 * MameJog のジョグの円盤（材質 Disc）。元の材質の emissiveTexture（2つ目の UV）をマスクとして使い、
 * 黒の部分はマットな金属、白の部分はモデルの PLA_White と同じような見た目にする（2026-12-11）。
 * レコードのような同心円の凹凸は、まだ表現しない（保留）。
 */

/** 黒の部分（マットな金属）。値は仮 */
const METAL = { color: 0x323335, metalness: 0.9, roughness: 0.20 } as const;
/** モデルに PLA_White がないときの白の部分 */
const FALLBACK_WHITE = { color: 0xf6f6f3, metalness: 0, roughness: 1 } as const;
const AO_MAP_INTENSITY = 3.0;

export interface SurfaceLook {
  color: THREE.Color;
  metalness: number;
  roughness: number;
}

/** モデルの中の材質 PLA_White の見た目を読む。なければ null */
export function findPlaWhite(root: THREE.Object3D): SurfaceLook | null {
  let found: SurfaceLook | null = null;
  root.traverse((object) => {
    if (found || !(object instanceof THREE.Mesh)) return;
    const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of materials) {
      if (material instanceof THREE.MeshStandardMaterial && material.name === 'PLA_White') {
        found = { color: material.color.clone(), metalness: material.metalness, roughness: material.roughness };
        return;
      }
    }
  });
  return found;
}

function createDiscMaterial(source: THREE.MeshStandardMaterial, white: SurfaceLook): THREE.MeshStandardMaterial {
  const uniforms = {
    uWhiteColor: { value: white.color.clone() },
    uWhiteMetalness: { value: white.metalness },
    uWhiteRoughness: { value: white.roughness },
  };
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(METAL.color),
    metalness: METAL.metalness,
    roughness: METAL.roughness,
    // マスクを emissiveMap として持つだけで、光らせない（強さ 0）
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0,
  });
  material.name = source.name;
  if (source.aoMap) {
    material.aoMap = source.aoMap;
    material.aoMapIntensity = AO_MAP_INTENSITY;
  }
  // texture.channel（2つ目の UV）もそのまま引き継ぐ
  if (source.emissiveMap) material.emissiveMap = source.emissiveMap;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uWhiteColor;
         uniform float uWhiteMetalness;
         uniform float uWhiteRoughness;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         #ifdef USE_EMISSIVEMAP
           float whiteMask = emissiveColor.r;
         #else
           float whiteMask = 0.0;
         #endif
         diffuseColor.rgb = mix(diffuseColor.rgb, uWhiteColor, whiteMask);
         metalnessFactor = mix(metalnessFactor, uWhiteMetalness, whiteMask);
         roughnessFactor = mix(roughnessFactor, uWhiteRoughness, whiteMask);`,
      );
  };
  material.customProgramCacheKey = () => 'featured-mamejog-disc-v1';
  return material;
}

/** 材質 Disc を置き換える。置き換えた数を返す */
export function applyMameJogDisc(root: THREE.Object3D): number {
  const white = findPlaWhite(root) ?? {
    color: new THREE.Color(FALLBACK_WHITE.color),
    metalness: FALLBACK_WHITE.metalness,
    roughness: FALLBACK_WHITE.roughness,
  };
  let count = 0;
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const replace = (source: THREE.Material): THREE.Material => {
      if (!(source instanceof THREE.MeshStandardMaterial) || source.name !== 'Disc') return source;
      count += 1;
      // AO とマスクのテクスチャはほかの材質と共有しているので、テクスチャは解放しない
      source.dispose();
      return createDiscMaterial(source, white);
    };
    object.material = Array.isArray(object.material) ? object.material.map(replace) : replace(object.material);
  });
  return count;
}
