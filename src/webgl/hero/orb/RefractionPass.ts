import * as THREE from 'three';
import type { DevParams } from '../../debug/dev-params.ts';
import type { MistUniforms } from '../background.ts';
import type { Orb } from './Orb.ts';

/**
 * 屈折の解像度（CSS のピクセルに対する比。DPR によらない）。1.0 = DPR 1.0 の画面と同じ細かさ。
 * もともとぼかすので、DPR の高い端末で細かく描いても見た目はほぼ変わらない（コンセプト8.4）
 */
const REFRACTION_TARGET_SCALE = 1.0;

/**
 * Orb の屈折で読む2つの RenderTarget を用意し、描く（コンセプト8.4）。
 * - orbDepth: Orb の前面の深度（代理のメッシュだけを描く）
 * - candidate: Orb を隠したシーン全体の色と深度
 * どちらも Orb のまわり（屈折とぼかしで読む分を含む）だけを scissor で描く。
 */
export class RefractionPass {
  readonly candidate: THREE.WebGLRenderTarget;
  readonly orbDepth: THREE.WebGLRenderTarget;
  /** RenderTarget の大きさ（画素） */
  readonly targetResolution = new THREE.Vector2(1, 1);
  private readonly orbDepthScene = new THREE.Scene();
  private readonly scissorRect = new THREE.Vector4();
  private readonly scale: number;
  private readonly scissorMode: DevParams['refractionScissor'];
  private orb: Orb | null = null;

  constructor(devParams: DevParams) {
    this.scale = THREE.MathUtils.clamp(devParams.refractionScale ?? REFRACTION_TARGET_SCALE, 0.1, 1);
    this.scissorMode = devParams.refractionScissor;
    this.candidate = makeTarget('hero-refraction-candidate', THREE.LinearFilter);
    this.orbDepth = makeTarget('hero-orb-front-depth', THREE.NearestFilter);
  }

  /** 屈折させる Orb。代理のメッシュを深度のパスのシーンに入れる */
  setOrb(orb: Orb) {
    this.orb = orb;
    this.orbDepthScene.add(orb.depthProxy);
  }

  /** @param width @param height CSS のピクセル */
  setSize(width: number, height: number) {
    const targetWidth = Math.max(1, Math.floor(width * this.scale));
    const targetHeight = Math.max(1, Math.floor(height * this.scale));
    this.targetResolution.set(targetWidth, targetHeight);
    this.candidate.setSize(targetWidth, targetHeight);
    this.orbDepth.setSize(targetWidth, targetHeight);
  }

  compile(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    renderer.compile(this.orbDepthScene, camera);
  }

  /**
   * 2つの RenderTarget を描く。main のパスの前に呼ぶ。
   * @param drawingBuffer 描画バッファの大きさ（画素）
   */
  render(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    drawingBuffer: THREE.Vector2,
    mist: MistUniforms,
  ) {
    const orb = this.orb;
    if (!orb) return;
    const previousTarget = renderer.getRenderTarget();
    this.applyScissor(renderer, camera, drawingBuffer);
    const orbWasVisible = orb.mesh.visible;
    try {
      renderer.setRenderTarget(this.orbDepth);
      renderer.clear(true, true, true);
      renderer.render(this.orbDepthScene, camera);

      // Orb 越しに見えるものにはフォグを掛けない（Blender の Mist はガラスの表面の距離で決まる）
      orb.mesh.visible = false;
      mist.uMistStrength.value = 0;
      renderer.setRenderTarget(this.candidate);
      renderer.clear(true, true, true);
      renderer.render(scene, camera);
    } finally {
      orb.mesh.visible = orbWasVisible;
      mist.uMistStrength.value = 1;
      renderer.setRenderTarget(previousTarget);
    }
  }

  dispose() {
    this.candidate.depthTexture?.dispose();
    this.orbDepth.depthTexture?.dispose();
    this.candidate.dispose();
    this.orbDepth.dispose();
  }

  /**
   * 屈折のパスは Orb のシェーダーしか読まないので、Orb のまわりだけを描く。
   * 外側には前のフレームの内容が残るが、読まれないので問題ない。
   */
  private applyScissor(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, drawingBuffer: THREE.Vector2) {
    const targets = [this.candidate, this.orbDepth];
    const rect = this.scissorRect;
    const enabled =
      this.scissorMode !== 'off' && Boolean(this.orb?.refractionRect(camera, this.targetResolution, drawingBuffer, rect));
    if (enabled && this.scissorMode === 'debug') {
      // 確認用: 絞った範囲の外をマゼンタで塗る（Orb にマゼンタが映れば範囲が足りない）
      const clearColor = renderer.getClearColor(new THREE.Color());
      const clearAlpha = renderer.getClearAlpha();
      renderer.setClearColor(0xff00ff, 1);
      for (const target of targets) {
        target.scissorTest = false;
        renderer.setRenderTarget(target);
        renderer.clear(true, false, false);
      }
      renderer.setClearColor(clearColor, clearAlpha);
    }
    for (const target of targets) {
      target.scissorTest = enabled;
      if (enabled) target.scissor.copy(rect);
    }
  }
}

function makeTarget(name: string, filter: THREE.MinificationTextureFilter & THREE.MagnificationTextureFilter) {
  const target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: filter,
    magFilter: filter,
    depthBuffer: true,
    stencilBuffer: false,
  });
  target.texture.name = name;
  const depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  depth.name = `${name}-depth`;
  depth.format = THREE.DepthFormat;
  depth.minFilter = THREE.NearestFilter;
  depth.magFilter = THREE.NearestFilter;
  target.depthTexture = depth;
  return target;
}
