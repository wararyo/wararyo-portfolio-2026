import * as THREE from 'three';

/**
 * シーンの中のジオメトリとマテリアル（と、マテリアルが持つテクスチャ）を解放する（コンセプト8.5）。
 * 共有しているテクスチャも解放するので、シーンを丸ごと捨てるときだけ使う。
 */
export function disposeObjectTree(root: THREE.Object3D) {
  root.traverse((object) => {
    if (
      object instanceof THREE.Mesh ||
      object instanceof THREE.Line ||
      object instanceof THREE.Points ||
      object instanceof THREE.Sprite
    ) {
      object.geometry?.dispose();
      const materials: THREE.Material[] = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) disposeMaterial(material);
    }
  });
}

/** マテリアルと、その uniform・プロパティにあるテクスチャを解放する */
export function disposeMaterial(material: THREE.Material) {
  for (const value of Object.values(material)) {
    if (value instanceof THREE.Texture) value.dispose();
  }
  if (material instanceof THREE.ShaderMaterial) {
    for (const uniform of Object.values(material.uniforms)) {
      if (uniform.value instanceof THREE.Texture) uniform.value.dispose();
    }
  }
  material.dispose();
}
