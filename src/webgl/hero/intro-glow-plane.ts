import * as THREE from 'three';
import { INTRO_GLOW_FRAGMENT_GLSL, INTRO_GLOW_VERTEX_GLSL, introGlowOpacity } from './intro-glow.ts';
import type { LogoPlane } from './logo-plane.ts';

/*
 * 導入のロゴの場面の、画面下部のグラデーションを WebGL で描く（形と見え方は intro-glow.ts。差分整理D37）。
 *
 * canvas は不透明なので、群れをグラデーションの手前に通すには WebGL の中で描くしかない。画面全体を覆う板として、2回に分けて描く。
 *
 * 1. 画面へは、Constellation（いちばん最後に、すべての上に重ねる点と線）の後に描く（renderOverlay）。
 *    グラデーションを Constellation より手前に見せるため（2026-12-07）。板の深度をいちばん奥（遠い面の手前）にして深度テストをし、
 *    本番のパスで深度を書いたもの（Orb と群れ）のある画素だけを避ける。深度を書かない Dust（光の粒）とその Bloom は、
 *    重なる画素ではグラデーションの奥になる。導入のロゴの板は、グラデーションの後に重ねる（HeroScene.render）。
 * 2. 屈折のパスには、シーンの中の板（refractionMesh）として背景の直後に描く（Orb 越しに透けて見えるように）。
 *    three は不透明なものを先に、renderOrder の順に描くので、不透明の扱い（transparent: false）のまま自分で混ぜ方（CustomBlending）を
 *    決め、renderOrder をいちばん小さくする。本番のパスの間は隠す（HeroScene.render）。
 */

/** 不透明度を毎フレーム読む状態か（導入の間、「戻る」の場面） */
function shouldReadStyles(root: HTMLElement) {
  const intro = root.dataset.intro;
  return intro === 'pending' || intro === 'crossing' || intro === 'clearing' || root.dataset.heroScene === 'logo-only';
}

export class IntroGlowPlane {
  /** 屈折のパスで描く、シーンの中の板。HeroScene がシーンに入れる */
  readonly refractionMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  /** 画面へ、Constellation の後に描く板 */
  private readonly overlayMesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly overlayScene = new THREE.Scene();
  private readonly geometry = new THREE.PlaneGeometry(1, 1);
  private readonly wrapper: HTMLElement;
  private readonly svg: SVGSVGElement | null;
  private readonly uniforms: {
    uViewportCss: { value: THREE.Vector2 };
    uOpacity: { value: number };
  };
  private opacity = 0;

  /** @param wrapper 大きなロゴの入れ物（[data-hero-stage-logo]）。見え方をロゴに合わせる */
  constructor(wrapper: HTMLElement) {
    this.wrapper = wrapper;
    this.svg = wrapper.querySelector('svg');
    this.uniforms = {
      uViewportCss: { value: new THREE.Vector2(1, 1) },
      uOpacity: { value: 0 },
    };
    const material = (depthTest: boolean) =>
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: INTRO_GLOW_VERTEX_GLSL,
        fragmentShader: INTRO_GLOW_FRAGMENT_GLSL,
        transparent: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.SrcAlphaFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
        blendSrcAlpha: THREE.OneFactor,
        blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
        depthTest,
        depthWrite: false,
      });

    this.refractionMesh = new THREE.Mesh(this.geometry, material(false));
    this.refractionMesh.name = 'hero-intro-glow-refraction';
    // 背景の直後、ほかのすべてより先に描く
    this.refractionMesh.renderOrder = -100;
    this.refractionMesh.frustumCulled = false;
    this.refractionMesh.visible = false;

    this.overlayMesh = new THREE.Mesh(this.geometry, material(true));
    this.overlayMesh.name = 'hero-intro-glow';
    this.overlayMesh.frustumCulled = false;
    this.overlayScene.add(this.overlayMesh);
  }

  /** 描くか（不透明度が 0 より大きいか） */
  get visible() {
    return this.opacity > 0.001;
  }

  /** 画面の大きさ（CSS のピクセル） */
  setViewport(width: number, height: number) {
    this.uniforms.uViewportCss.value.set(Math.max(width, 1), Math.max(height, 1));
  }

  /** 大きなロゴの見え方から不透明度を決める。ロゴの更新（LogoPlane.update）の後に呼ぶ */
  update(logo: LogoPlane | null) {
    // 導入が終わり「戻る」の場面でもなく、もう消えているなら、スタイルを読まない（通常の周回の負荷を増やさない）
    if (this.opacity > 0 || shouldReadStyles(document.documentElement)) {
      this.opacity = introGlowOpacity({
        logoActive: logo?.drawing ?? false,
        logoReveal: logo?.reveal ?? 0,
        logoSvgOpacity: this.svg ? Number(getComputedStyle(this.svg).opacity) : 0,
        wrapperOpacity: Number(getComputedStyle(this.wrapper).opacity),
      });
    }
    this.uniforms.uOpacity.value = this.opacity;
    this.refractionMesh.visible = this.visible;
  }

  /**
   * 画面へ重ねる。本番のパス・Bloom・Constellation の後に、本番のパスの深度が残った画面（描画先 null）へ描く
   */
  renderOverlay(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    if (!this.visible) return;
    const previousAutoClear = renderer.autoClear;
    try {
      renderer.autoClear = false;
      renderer.render(this.overlayScene, camera);
    } finally {
      renderer.autoClear = previousAutoClear;
    }
  }

  compile(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    renderer.compile(this.overlayScene, camera);
  }

  dispose() {
    this.geometry.dispose();
    this.refractionMesh.material.dispose();
    this.overlayMesh.material.dispose();
  }
}
