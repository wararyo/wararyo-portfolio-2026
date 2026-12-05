import * as THREE from 'three';
import type { StageSize, StageView } from '../core/Stage.ts';
import type { DevParams } from '../debug/dev-params.ts';
import { disposeObjectTree } from '../core/dispose.ts';
import { type BackgroundColors, makeBackgroundTexture, makeMistUniforms, type MistUniforms } from './background.ts';
import { applyHeroLayout, CAMERA_DISTANCE, computeHeroLayout } from './layout.ts';
import { Orb } from './orb/Orb.ts';
import { RefractionPass } from './orb/RefractionPass.ts';

export interface HeroSceneOptions {
  colors: BackgroundColors;
  /** loadOrbMatcap() で読み込んだもの（失敗したら null） */
  matcap: THREE.Texture | null;
  devParams: DevParams;
}

/**
 * ヒーローのシーン。各要素の更新と、描く順番を受け持つ。
 * 描く順番（移植の途中）: 屈折の RT → main →（Bloom → Constellation）
 */
export class HeroScene implements StageView {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  /** Orb を中心にした座標。ポインターで傾ける */
  private readonly root = new THREE.Group();
  private readonly background: THREE.Texture;
  /** 描画バッファの大きさ（画素）。Mist が gl_FragCoord を 0..1 にするのに使う */
  private readonly drawingBufferSize = new THREE.Vector2(1, 1);
  private readonly refraction: RefractionPass;
  private readonly orb: Orb;
  readonly mist: MistUniforms;

  constructor(options: HeroSceneOptions) {
    this.background = makeBackgroundTexture(options.colors);
    this.scene.background = this.background;
    this.mist = makeMistUniforms(this.background, this.drawingBufferSize);
    this.camera.position.set(0, 0, CAMERA_DISTANCE);
    this.scene.add(this.root);

    this.refraction = new RefractionPass(options.devParams);
    this.orb = new Orb(
      {
        candidateTexture: this.refraction.candidate.texture,
        candidateDepth: this.refraction.candidate.depthTexture!,
        orbDepth: this.refraction.orbDepth.depthTexture!,
        resolution: this.drawingBufferSize,
        targetResolution: this.refraction.targetResolution,
        mist: this.mist,
      },
      this.camera,
      {
        matcap: options.matcap,
        detail: options.devParams.orbDetail,
        ior: options.devParams.orbIor,
        blurRadius: options.devParams.orbBlur,
      },
    );
    this.root.add(this.orb.mesh);
    this.refraction.setOrb(this.orb);
  }

  resize(size: StageSize) {
    const { width, height } = size;
    applyHeroLayout(this.camera, computeHeroLayout(width, height), width, height);
    this.drawingBufferSize.set(Math.round(width * size.pixelRatio), Math.round(height * size.pixelRatio));
    this.orb.setPixelRatio(this.drawingBufferSize.x / width);
    this.refraction.setSize(width, height);
  }

  update(time: number, _delta: number) {
    this.scene.updateMatrixWorld();
    this.camera.updateMatrixWorld();
    this.orb.update(time, this.camera);
  }

  render(renderer: THREE.WebGLRenderer) {
    this.refraction.render(renderer, this.scene, this.camera, this.drawingBufferSize, this.mist);
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
  }

  compile(renderer: THREE.WebGLRenderer) {
    renderer.compile(this.scene, this.camera);
    this.refraction.compile(renderer, this.camera);
  }

  dispose() {
    this.orb.dispose();
    this.refraction.dispose();
    disposeObjectTree(this.scene);
    this.background.dispose();
  }
}
