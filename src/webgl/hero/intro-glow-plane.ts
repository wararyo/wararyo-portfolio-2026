import * as THREE from 'three';
import { INTRO_GLOW_FRAGMENT_GLSL, INTRO_GLOW_VERTEX_GLSL, introGlowOpacity } from './intro-glow.ts';
import type { LogoPlane } from './logo-plane.ts';

/*
 * 導入のロゴの場面の、画面下部のグラデーションを WebGL で描く（形と見え方は intro-glow.ts。差分整理D37）。
 *
 * canvas は不透明なので、群れをグラデーションの手前に通すには WebGL の中で描くしかない。背景の直後に、画面全体を覆う板として描く。
 * three は不透明なものを先に、renderOrder の順に描くので、不透明の扱い（transparent: false）のまま
 * 自分で混ぜ方（CustomBlending）を決め、renderOrder をいちばん小さくする。透明の扱いにすると、不透明な Orb や群れの後に描かれ、
 * 深度を見ないので上に重なってしまう。
 * 屈折のパスにも描く（Orb の奥にあるものなので、Orb 越しに透けて見えてよい）。
 */

/** 不透明度を毎フレーム読む状態か（導入の間、「戻る」の場面） */
function shouldReadStyles(root: HTMLElement) {
  const intro = root.dataset.intro;
  return intro === 'pending' || intro === 'crossing' || intro === 'clearing' || root.dataset.heroScene === 'logo-only';
}

export class IntroGlowPlane {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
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
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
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
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.mesh.name = 'hero-intro-glow';
    // 背景の直後、ほかのすべてより先に描く
    this.mesh.renderOrder = -100;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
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
    this.mesh.visible = this.opacity > 0.001;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
