import * as THREE from 'three';

/*
 * CapsuleChord のボタンと AO の材質（CapsuleChord の Web サイトの3D表示から移したもの）。
 * ボタン（Silicone[LR][1-9]）は MeshPhysicalMaterial に置き換え、画面の上でボタンの中心から広がる光を足す。
 * 元の実装にあった、ホバーや押したときに光を強める動きは移さない（Featured では操作させない）。
 */

const AO_MAP_INTENSITY = 3.0;
/** ボタンの光の強さ（元の実装の、触れていないときの値） */
const GLOW_INTENSITY = 3;
/** ボタンの光の半径（描画バッファの短い辺に対する比） */
const GLOW_RADIUS_RATIO = 0.015;
const GLOW_COLOR = 0xffffff;

const isButtonMesh = (mesh: THREE.Mesh) => /^Silicone[LR][1-9]$/.test(mesh.name);

export interface ButtonGlow {
  /**
   * 毎フレーム、描く前に呼ぶ（ボタンの中心を画面に投影し直す）
   * @param canvasScale canvas の箱を広げた倍率（光の半径を、モデルの大きさに合わせたままにする）
   */
  update(camera: THREE.Camera, renderer: THREE.WebGLRenderer, canvasScale: number): void;
}

function createButtonMaterial(source: THREE.MeshStandardMaterial, mesh: THREE.Mesh): { material: THREE.Material; glow: ButtonGlow } {
  const uniforms = {
    uGlowCenterPx: { value: new THREE.Vector2() },
    uGlowRadiusPx: { value: 120 },
    uGlowIntensity: { value: GLOW_INTENSITY },
    uGlowColor: { value: new THREE.Color(GLOW_COLOR) },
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
    emissive: new THREE.Color(0xd8ffff),
    emissiveIntensity: 0,
  });
  material.name = source.name;
  if (source.aoMap) {
    material.aoMap = source.aoMap;
    material.aoMapIntensity = AO_MAP_INTENSITY;
  }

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
         vGlowWorldPosition = worldPosition.xyz;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform vec2 uGlowCenterPx;
         uniform float uGlowRadiusPx;
         uniform float uGlowIntensity;
         uniform vec3 uGlowColor;
         varying vec3 vGlowWorldPosition;
         varying vec3 vGlowWorldNormal;`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
         float glowDistance = length(gl_FragCoord.xy - uGlowCenterPx) / max(uGlowRadiusPx, 1.0);
         float glowFalloff = 1.0 / (1.0 + glowDistance * glowDistance * 1.8);
         glowFalloff *= 1.0 - smoothstep(2.25, 4.25, glowDistance);
         vec3 glowViewDirection = normalize(cameraPosition - vGlowWorldPosition);
         float glowFacing = clamp(dot(normalize(vGlowWorldNormal), glowViewDirection), 0.0, 1.0);
         float glowNormalFalloff = mix(0.38, 1.0, pow(glowFacing, 0.55));
         totalEmissiveRadiance += uGlowColor * glowFalloff * glowNormalFalloff * uGlowIntensity;`,
      );
  };
  // 18個のボタンで同じプログラムを使う（uniform はマテリアルごと）
  material.customProgramCacheKey = () => 'featured-capsulechord-button-glow-v1';

  const glow: ButtonGlow = {
    update(camera, renderer, canvasScale) {
      projected.copy(localCenter);
      mesh.localToWorld(projected);
      projected.project(camera);
      // rendererを共有するとき（実装計画3-2）は、viewport の左下の位置を足す
      renderer.getDrawingBufferSize(bufferSize);
      uniforms.uGlowCenterPx.value.set((projected.x * 0.5 + 0.5) * bufferSize.x, (projected.y * 0.5 + 0.5) * bufferSize.y);
      uniforms.uGlowRadiusPx.value = (Math.min(bufferSize.x, bufferSize.y) * GLOW_RADIUS_RATIO) / canvasScale;
    },
  };
  return { material, glow };
}

/** ボタンの材質を置き換え、AO を強める。置き換えたボタンの光を返す */
export function applyCapsuleChordMaterials(root: THREE.Object3D): ButtonGlow[] {
  const glows: ButtonGlow[] = [];
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const replace = (source: THREE.Material): THREE.Material => {
      if (!(source instanceof THREE.MeshStandardMaterial)) return source;
      if (source.name !== 'Silicone' || !isButtonMesh(object)) {
        if (source.aoMap) source.aoMapIntensity = AO_MAP_INTENSITY;
        return source;
      }
      const { material, glow } = createButtonMaterial(source, object);
      glows.push(glow);
      // AO のテクスチャはほかの材質と共有しているので、テクスチャは解放しない
      source.dispose();
      return material;
    };
    object.material = Array.isArray(object.material) ? object.material.map(replace) : replace(object.material);
  });
  return glows;
}
