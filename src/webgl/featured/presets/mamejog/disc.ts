import * as THREE from 'three';

/*
 * MameJog のジョグの円盤（材質 Disc）。元の材質の emissiveTexture（2つ目の UV）をマスクとして使い、
 * 黒の部分は金属、白の部分はモデルの PLA_White と同じような見た目にする（2026-12-11）。
 *
 * 金属の部分は、スピン仕上げのような異方性の反射と、レコードのような同心円の溝を付ける（2026-12-11）。
 * どちらも、円盤の中心と回転軸（形の大きさから求める。discFrame）からの位置をシェーダーで計算して描く。
 * - 異方性の反射: three の anisotropy を使い、伸ばす向き（anisotropyT）を、中心から外へ向かう向きで上書きする
 * - 溝: 中心からの距離で法線を細かく波打たせる。画面で細かすぎる（1画素に溝が収まらない）所では薄めて、ちらつきを防ぐ
 * - 上面（回転軸を向いた面）にだけ付け、側面の刻みには付けない
 */

/** 黒の部分（マットな金属）。値は仮 */
const METAL = { color: 0x323335, metalness: 0.6, roughness: 0.30 } as const;
/** モデルに PLA_White がないときの白の部分 */
const FALLBACK_WHITE = { color: 0xf6f6f3, metalness: 0, roughness: 1 } as const;
const AO_MAP_INTENSITY = 3.0;

/** 異方性の反射の強さ（0〜1）。値は仮 */
const ANISOTROPY = 0.8;
/** 同心円の溝の間隔（メートル）と、法線を傾ける強さ。値は仮 */
const GROOVE = { spacing: 0.0008, slope: 0.5 } as const;

/** 円盤の中心と回転軸（メッシュのローカル座標） */
export interface DiscFrame {
  center: THREE.Vector3;
  axis: THREE.Vector3;
}

/**
 * 円盤の中心と回転軸を、形の大きさから求める。円盤は平たいので、いちばん薄い向きを回転軸とする。
 */
export function discFrame(geometry: THREE.BufferGeometry): DiscFrame {
  geometry.computeBoundingBox();
  const box = geometry.boundingBox ?? new THREE.Box3(new THREE.Vector3(), new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const axis = new THREE.Vector3();
  if (size.x <= size.y && size.x <= size.z) axis.set(1, 0, 0);
  else if (size.y <= size.z) axis.set(0, 1, 0);
  else axis.set(0, 0, 1);
  return { center: box.getCenter(new THREE.Vector3()), axis };
}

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

function createDiscMaterial(source: THREE.MeshStandardMaterial, white: SurfaceLook, frame: DiscFrame): THREE.MeshPhysicalMaterial {
  const uniforms = {
    uWhiteColor: { value: white.color.clone() },
    uWhiteMetalness: { value: white.metalness },
    uWhiteRoughness: { value: white.roughness },
    uDiscCenter: { value: frame.center.clone() },
    uDiscAxis: { value: frame.axis.clone() },
    uGrooveFrequency: { value: 1 / GROOVE.spacing },
    uGrooveSlope: { value: GROOVE.slope },
  };
  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(METAL.color),
    metalness: METAL.metalness,
    roughness: METAL.roughness,
    anisotropy: ANISOTROPY,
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
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uDiscCenter;
         uniform vec3 uDiscAxis;
         varying vec3 vDiscOffset;
         varying vec3 vDiscRadialView;
         varying vec3 vDiscAxisView;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
         // 回転軸に垂直な、中心からのずれ（ローカル座標と、視点の座標の向き）
         vec3 discOffset = transformed - uDiscCenter;
         discOffset -= dot(discOffset, uDiscAxis) * uDiscAxis;
         vDiscOffset = discOffset;
         vDiscRadialView = mat3(modelViewMatrix) * discOffset;
         vDiscAxisView = mat3(modelViewMatrix) * uDiscAxis;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec3 uWhiteColor;
         uniform float uWhiteMetalness;
         uniform float uWhiteRoughness;
         uniform float uGrooveFrequency;
         uniform float uGrooveSlope;
         varying vec3 vDiscOffset;
         varying vec3 vDiscRadialView;
         varying vec3 vDiscAxisView;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
         #ifdef USE_EMISSIVEMAP
           float discMetal = 1.0 - texture2D(emissiveMap, vEmissiveMapUv).r;
         #else
           float discMetal = 1.0;
         #endif
         // 上面（回転軸を向いた面）だけ
         discMetal *= smoothstep(0.7, 0.9, abs(dot(normal, normalize(vDiscAxisView))));
         vec3 discRadial = vDiscRadialView - dot(vDiscRadialView, normal) * normal;
         float discRadialLength = length(discRadial);
         discRadial = discRadialLength > 1e-8 ? discRadial / discRadialLength : vec3(0.0);
         // 同心円の溝。1画素に溝が収まらない所では薄める
         float groovePhase = length(vDiscOffset) * uGrooveFrequency;
         float grooveFade = 1.0 - smoothstep(0.25, 0.5, fwidth(groovePhase));
         normal = normalize(normal + discRadial * (sin(groovePhase * 6.2831853) * uGrooveSlope * grooveFade * discMetal));`,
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
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
         #ifdef USE_ANISOTROPY
           // スピン仕上げ: 反射を伸ばす向きを、中心から外へ向かう向きにする。金属の上面だけに効かせる
           if (discRadialLength > 1e-8) {
             material.anisotropyT = discRadial;
             material.anisotropyB = cross(normal, discRadial);
           }
           material.anisotropy *= discMetal;
           material.alphaT = mix(pow2(material.roughness), 1.0, pow2(material.anisotropy));
         #endif`,
      );
  };
  material.customProgramCacheKey = () => 'featured-mamejog-disc-v2';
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
      return createDiscMaterial(source, white, discFrame(object.geometry));
    };
    object.material = Array.isArray(object.material) ? object.material.map(replace) : replace(object.material);
  });
  return count;
}
