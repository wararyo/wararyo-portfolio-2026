import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { disposeObjectTree } from '../core/dispose.ts';
import { followFactor } from '../core/frame-clock.ts';
import type { StageSize, StageView } from '../core/Stage.ts';
import { clampAoMapsIn } from './ao-clamp.ts';
import { aimCamera } from './camera-aim.ts';
import type { FeaturedModelConfig } from './config.ts';
import { placeCamera, POINTER_FOLLOW_RATE, pointerTiltAngles } from './framing.ts';
import { applyCapsuleChordMaterials, type ButtonGlow } from './presets/capsulechord/materials.ts';
import { CapsuleChordScreen, type ScreenAssets } from './presets/capsulechord/screen.ts';
import { applyMameJogPreset } from './presets/mamejog/index.ts';
import { composeWorldTilt, restQuaternion } from './world-tilt.ts';

/*
 * Featured の3Dモデルを1つ描く View（実装計画3-4、差分整理D10）。
 * ライティングと構図は、CapsuleChord の Web サイトの3D表示に合わせている
 * （RoomEnvironment の環境、平行光源2つと半球光、影、ACES のトーンマッピング）。
 *
 * rendererを共有するとき（実装計画3-2）に他の View へ影響しないよう、トーンマッピングと
 * 透明のクリアは render() の中で設定し、描いた後に戻す。
 */

export interface ModelViewOptions {
  renderer: THREE.WebGLRenderer;
  /** 読み込んだモデル（View が持ち、dispose で解放する） */
  model: THREE.Object3D;
  config: FeaturedModelConfig;
  /** preset: capsulechord の画面の素材 */
  screenAssets?: ScreenAssets;
}

/** 環境マップの向き（元の実装の値） */
const ENVIRONMENT_ROTATION = new THREE.Euler(-Math.PI * 0.15, Math.PI * 0.08, 0);

export class ModelView implements StageView {
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pivot = new THREE.Group();
  private readonly model: THREE.Object3D;
  private readonly config: FeaturedModelConfig;
  private readonly environment: THREE.Texture;
  private readonly glows: ButtonGlow[] = [];
  private readonly screen: CapsuleChordScreen | null = null;
  /** preset の毎フレームの動き（MameJog の右のジョグの回転など） */
  private readonly presetUpdate: ((time: number) => void) | null = null;
  private readonly pointer = { x: 0, y: 0 };
  /** 傾ける角度の倍率（config.pointerTilt に掛ける）。マウスは 1、タッチは TOUCH_TILT_SCALE */
  private tiltScale = 1;
  /** 静止の向き */
  private readonly rest: THREE.Quaternion;
  /** 今のマウスの傾き（ワールドの X・Z 軸の回り。ラジアン）。目標へ少しずつ近づける */
  private readonly tilt = { x: 0, z: 0 };

  constructor(options: ModelViewOptions) {
    const { renderer, model, config } = options;
    this.model = model;
    this.config = config;
    this.camera = new THREE.PerspectiveCamera(config.fov, 1, 0.01, 100);

    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.environment = pmrem.fromScene(room, 0.04).texture;
    room.dispose();
    pmrem.dispose();
    this.scene.environment = this.environment;
    this.scene.environmentRotation.copy(ENVIRONMENT_ROTATION);

    const keyLight = new THREE.DirectionalLight(0xffffff, 10);
    keyLight.position.set(-3, 4.0, 0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    const fillLight = new THREE.DirectionalLight(0xa2f4ff, 10);
    fillLight.position.set(2.4, -3, 1);
    this.scene.add(keyLight, fillLight, new THREE.HemisphereLight(0xcafaff, 0xf1fbff, 1));

    if (config.preset === 'capsulechord') {
      this.glows = applyCapsuleChordMaterials(model);
      this.screen = new CapsuleChordScreen(options.screenAssets ?? { background: null });
      this.screen.apply(model);
    } else if (config.preset === 'mamejog') {
      const mamejog = applyMameJogPreset(model);
      this.glows = mamejog.glows;
      this.presetUpdate = mamejog.update;
    }
    // presetで AO を強めると、暗い所で AO がマイナスになり白く見えるので、0〜1 に収める（ao-clamp.ts）
    clampAoMapsIn(model);

    // モデルの中心を原点に合わせ、原点を中心に回す
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    model.position.sub(box.getCenter(new THREE.Vector3()));
    model.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = true;
        object.receiveShadow = true;
      }
    });
    this.pivot.add(model);
    this.scene.add(this.pivot);
    fitShadow(keyLight, size.length() / 2);

    const placement = placeCamera(Math.max(size.x, size.y, size.z), config.zoom, config.fov);
    this.camera.position.set(...placement.position);
    this.camera.near = placement.near;
    this.camera.far = placement.far;
    // 原点を向いてから首振りさせ、canvas の中でのモデルの位置を動かす
    aimCamera(this.camera, config.pan, config.tilt);
    this.camera.updateProjectionMatrix();

    this.rest = restQuaternion(config.rotation);
    this.pivot.quaternion.copy(this.rest);
  }

  /**
   * ポインターの位置（画面の中央を 0、端を ±1。下が +y）。
   * tiltScale は傾ける角度の倍率（マウスは 1。タッチでは大きくする。touch-tilt.ts）
   */
  setPointer(x: number, y: number, tiltScale = 1) {
    this.pointer.x = x;
    this.pointer.y = y;
    this.tiltScale = tiltScale;
  }

  /**
   * 開発用: レンダリング画像を書き出すための姿勢にする（マウスの傾きなし、time の時点の動き）。
   * Stage.capturePng から呼ぶ
   */
  poseForCapture(time: number) {
    this.pointer.x = 0;
    this.pointer.y = 0;
    this.tilt.x = 0;
    this.tilt.z = 0;
    this.update(time, 0);
  }

  resize({ width, height }: StageSize) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  update(time: number, delta: number) {
    const target = pointerTiltAngles(this.config.pointerTilt * this.tiltScale, this.pointer);
    const k = followFactor(POINTER_FOLLOW_RATE, delta);
    this.tilt.x += (target.x - this.tilt.x) * k;
    this.tilt.z += (target.z - this.tilt.z) * k;
    composeWorldTilt(this.rest, this.tilt.x, this.tilt.z, this.pivot.quaternion);
    this.screen?.update(time);
    this.presetUpdate?.(time);
  }

  render(renderer: THREE.WebGLRenderer) {
    const previousToneMapping = renderer.toneMapping;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.setClearColor(0x000000, 0);
    this.scene.updateMatrixWorld();
    for (const glow of this.glows) glow.update(this.camera, renderer);
    renderer.render(this.scene, this.camera);
    renderer.toneMapping = previousToneMapping;
  }

  compile(renderer: THREE.WebGLRenderer) {
    const previousToneMapping = renderer.toneMapping;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.compile(this.scene, this.camera);
    renderer.toneMapping = previousToneMapping;
  }

  dispose() {
    disposeObjectTree(this.model);
    this.screen?.dispose();
    this.environment.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.DirectionalLight) object.shadow.dispose();
    });
  }
}

/**
 * 影を落とす平行光源を、モデルの外接球に合わせる（元の実装の applyShadows）。
 * 回っても収まるよう、外接球の半径で影のカメラの範囲を決める。
 */
function fitShadow(light: THREE.DirectionalLight, radius: number) {
  const distance = radius * 3;
  light.position.normalize().multiplyScalar(distance);
  const camera = light.shadow.camera;
  camera.left = -radius * 1.2;
  camera.right = radius * 1.2;
  camera.top = radius * 1.2;
  camera.bottom = -radius * 1.2;
  camera.near = Math.max(0.1, distance - radius * 1.5);
  camera.far = distance + radius * 1.5;
  camera.updateProjectionMatrix();
  light.shadow.bias = -0.001;
}
