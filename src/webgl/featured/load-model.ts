import type * as THREE from 'three';
import dracoWrapperUrl from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url';
import dracoWasmUrl from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/*
 * Featured の3Dモデル（.glb）を読み込む。Draco で圧縮したモデルに対応する。
 * Draco のデコーダーは、three に入っている glTF 用のもの（WebAssembly）を、ハッシュ付きの URL で配信する
 * （three を上げれば、デコーダーも一緒に上がる）。
 */

let dracoLoader: DRACOLoader | null = null;

function getDracoLoader() {
  if (!dracoLoader) {
    dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath({ js: dracoWrapperUrl, wasm: dracoWasmUrl });
  }
  return dracoLoader;
}

/** 読み込み中のモデルの数。0 になったら Draco のデコーダーの Worker を止める */
let pending = 0;

export async function loadFeaturedModel(url: string): Promise<THREE.Group> {
  const loader = new GLTFLoader();
  loader.setDRACOLoader(getDracoLoader());
  pending += 1;
  try {
    const gltf = await loader.loadAsync(url);
    return gltf.scene;
  } finally {
    pending -= 1;
    if (pending === 0) {
      dracoLoader?.dispose();
      dracoLoader = null;
    }
  }
}
