import * as THREE from 'three';
import type { StageSize, StageView } from '../core/Stage.ts';
import { disposeObjectTree } from '../core/dispose.ts';
import { type BackgroundColors, makeBackgroundTexture, makeMistUniforms, type MistUniforms } from './background.ts';

/** Concept.blend のカメラ: Orb から 10m */
const CAMERA_DISTANCE = 10;

/**
 * ヒーローのシーン。各要素の更新と、描く順番を受け持つ。
 * 描く順番（移植の途中。今は背景だけ）: 屈折の RT → main → Bloom → Constellation
 */
export class HeroScene implements StageView {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  /** Orb を中心にした座標。ポインターで傾ける */
  private readonly root = new THREE.Group();
  private readonly background: THREE.Texture;
  /** 描画バッファの大きさ（画素）。Mist が gl_FragCoord を 0..1 にするのに使う */
  private readonly drawingBufferSize = new THREE.Vector2(1, 1);
  readonly mist: MistUniforms;

  constructor(colors: BackgroundColors) {
    this.background = makeBackgroundTexture(colors);
    this.scene.background = this.background;
    this.mist = makeMistUniforms(this.background, this.drawingBufferSize);
    this.camera.position.set(0, 0, CAMERA_DISTANCE);
    this.scene.add(this.root);
  }

  resize(size: StageSize) {
    this.camera.aspect = size.width / size.height;
    this.camera.updateProjectionMatrix();
    this.drawingBufferSize.set(Math.round(size.width * size.pixelRatio), Math.round(size.height * size.pixelRatio));
  }

  update(_time: number, _delta: number) {
    this.scene.updateMatrixWorld();
    this.camera.updateMatrixWorld();
  }

  render(renderer: THREE.WebGLRenderer) {
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
  }

  compile(renderer: THREE.WebGLRenderer) {
    renderer.compile(this.scene, this.camera);
  }

  dispose() {
    disposeObjectTree(this.scene);
    this.background.dispose();
  }
}
