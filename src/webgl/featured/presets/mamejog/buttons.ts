import * as THREE from 'three';

/*
 * MameJog のボタン（材質 Silicone のメッシュすべて）。CapsuleChord のボタン（presets/capsulechord/materials.ts）を
 * 写して手を入れたもの。光の色がボタンごとに違い、印字があるため、共通化せず別のコードにした（2026-12-11）。
 *
 * - 画面の上でボタンの中心から広がる光を足す。色はボタンの名前で決める（buttonGlowColor）
 * - 元の材質の emissiveTexture（2つ目の UV）を印字のマスクとして使う。白の部分は黒いマットな素材にし、光らせない
 */

/** ボタンの光の色。ノードの名前の先頭で決める（2026-12-11。値は仮） */
export const BUTTON_GLOW_COLORS = {
  sync: 0x3d8bff,
  cue: 0xff8a1f,
  play: 0x3ccf6a,
  /** HotCue など、ほかのボタン（CapsuleChord と同じ白） */
  default: 0xffffff,
} as const;

/** ボタンの光の強さ（CapsuleChord と同じ） */
const GLOW_INTENSITY = 3;
/** ボタンの光の半径（描画バッファの短い辺に対する比） */
const GLOW_RADIUS_RATIO = 0.015;
/** 印字の色と粗さ（黒いマットな素材） */
const PRINT_COLOR = 0x0a0a0a;
const PRINT_ROUGHNESS = 1;
const AO_MAP_INTENSITY = 3.0;

/**
 * ボタンの名前から光の色を決める。前方一致なので、HotCue は Cue と取り違えない。
 * 大文字と小文字は区別しない。
 */
export function buttonGlowColor(name: string): number {
  const lower = name.toLowerCase();
  if (lower.startsWith('sync')) return BUTTON_GLOW_COLORS.sync;
  if (lower.startsWith('cue')) return BUTTON_GLOW_COLORS.cue;
  if (lower.startsWith('play')) return BUTTON_GLOW_COLORS.play;
  return BUTTON_GLOW_COLORS.default;
}

export interface ButtonGlow {
  /** 毎フレーム、描く前に呼ぶ（ボタンの中心を画面に投影し直す） */
  update(camera: THREE.Camera, renderer: THREE.WebGLRenderer): void;
}

function createButtonMaterial(source: THREE.MeshStandardMaterial, mesh: THREE.Mesh): { material: THREE.MeshPhysicalMaterial; glow: ButtonGlow } {
  const uniforms = {
    uGlowCenterPx: { value: new THREE.Vector2() },
    uGlowRadiusPx: { value: 120 },
    uGlowIntensity: { value: GLOW_INTENSITY },
    uGlowColor: { value: new THREE.Color(buttonGlowColor(mesh.name)) },
    uPrintColor: { value: new THREE.Color(PRINT_COLOR) },
    uPrintRoughness: { value: PRINT_ROUGHNESS },
  };
  const localCenter = new THREE.Vector3();
  mesh.geometry.computeBoundingBox();
  mesh.geometry.boundingBox?.getCenter(localCenter);
  const projected = new THREE.Vector3();
  const bufferSize = new THREE.Vector2();

  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(0x364d57),
    roughness: 0.7,
    metalness: 0,
    ior: 1.4,
    transmission: 0,
    thickness: 0.8,
    attenuationColor: new THREE.Color(0xfff2e0),
    attenuationDistance: 2.5,
    clearcoat: 0.1,
    clearcoatRoughness: 0.8,
    // 印字のマスクを emissiveMap として持つだけで、光らせない（強さ 0）
    emissive: new THREE.Color(0xffffff),
    emissiveIntensity: 0,
  });
  material.name = source.name;
  if (source.aoMap) {
    material.aoMap = source.aoMap;
    material.aoMapIntensity = AO_MAP_INTENSITY;
  }
  // 印字のマスク。texture.channel（2つ目の UV）もそのまま引き継ぐ
  if (source.emissiveMap) material.emissiveMap = source.emissiveMap;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
         varying vec3 vGlowWorldPosition;
         varying vec3 vGlowWorldNormal;`,
      )
      .replace(
        '#include <defaultnormal_vertex>',
        `#include <defaultnormal_vertex>
         vGlowWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
         // three の worldPosition は、環境マップや影がないときには作られないので、自分で求める
         vGlowWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec2 uGlowCenterPx;
         uniform float uGlowRadiusPx;
         uniform float uGlowIntensity;
         uniform vec3 uGlowColor;
         uniform vec3 uPrintColor;
         uniform float uPrintRoughness;
         varying vec3 vGlowWorldPosition;
         varying vec3 vGlowWorldNormal;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         #ifdef USE_EMISSIVEMAP
           float printMask = emissiveColor.r;
         #else
           float printMask = 0.0;
         #endif
         diffuseColor.rgb = mix(diffuseColor.rgb, uPrintColor, printMask);
         roughnessFactor = mix(roughnessFactor, uPrintRoughness, printMask);
         float glowDistance = length(gl_FragCoord.xy - uGlowCenterPx) / max(uGlowRadiusPx, 1.0);
         float glowFalloff = 1.0 / (1.0 + glowDistance * glowDistance * 1.8);
         glowFalloff *= 1.0 - smoothstep(2.25, 4.25, glowDistance);
         vec3 glowViewDirection = normalize(cameraPosition - vGlowWorldPosition);
         float glowFacing = clamp(dot(normalize(vGlowWorldNormal), glowViewDirection), 0.0, 1.0);
         float glowNormalFalloff = mix(0.38, 1.0, pow(glowFacing, 0.55));
         totalEmissiveRadiance += uGlowColor * glowFalloff * glowNormalFalloff * uGlowIntensity * (1.0 - printMask);`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
         #ifdef USE_CLEARCOAT
           material.clearcoat *= 1.0 - printMask;
         #endif`,
      );
  };
  // ボタンどうしで同じプログラムを使う（uniform はマテリアルごと）
  material.customProgramCacheKey = () => 'featured-mamejog-button-glow-v1';

  const glow: ButtonGlow = {
    update(camera, renderer) {
      projected.copy(localCenter);
      mesh.localToWorld(projected);
      projected.project(camera);
      // rendererを共有するとき（実装計画3-2）は、viewport の左下の位置を足す
      renderer.getDrawingBufferSize(bufferSize);
      uniforms.uGlowCenterPx.value.set((projected.x * 0.5 + 0.5) * bufferSize.x, (projected.y * 0.5 + 0.5) * bufferSize.y);
      uniforms.uGlowRadiusPx.value = Math.min(bufferSize.x, bufferSize.y) * GLOW_RADIUS_RATIO;
    },
  };
  return { material, glow };
}

/** 材質 Silicone のメッシュを、ボタンの材質に置き換える。置き換えたボタンの光を返す */
export function applyMameJogButtons(root: THREE.Object3D): ButtonGlow[] {
  const glows: ButtonGlow[] = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const replace = (source: THREE.Material): THREE.Material => {
      if (!(source instanceof THREE.MeshStandardMaterial) || source.name !== 'Silicone') return source;
      const { material, glow } = createButtonMaterial(source, object);
      glows.push(glow);
      // AO と印字のテクスチャはほかの材質と共有しているので、テクスチャは解放しない
      source.dispose();
      return material;
    };
    object.material = Array.isArray(object.material) ? object.material.map(replace) : replace(object.material);
  });
  return glows;
}
