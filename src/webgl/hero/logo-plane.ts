import * as THREE from 'three';
import { type HeroLayout, screenToWorld } from './layout.ts';
import {
  isLogoRevealed,
  LOGO_FRAGMENT_GLSL,
  LOGO_REVEAL,
  LOGO_REVEAL_COMPLETE_FRONT,
  LOGO_VERTEX_GLSL,
  type LogoRevealTiming,
  logoRevealFade,
  logoRevealFront,
  logoRevealSlideCss,
} from './logo-reveal.ts';

/*
 * 導入のロゴを WebGL のシーンの中に描く（実装計画 Phase 3）。
 *
 * 前後関係を「Orb と周回する群れ → ロゴ → 手前を横切る群れ」にするため、ロゴを深さを持つ板として描き、深度で前後を決める
 * （差分整理D35）。DOM のロゴは canvas より必ず手前に出てしまい、重ね順を途中で入れ替える方法は採らない。
 * HTML in Canvas（DOM の要素を canvas に描く API）はまだ Chrome のオリジントライアルの段階なので使わず、
 * ロゴの SVG を画像にしてテクスチャで描く。
 *
 * - 位置と大きさは DOM のロゴ（Hero.astro の [data-hero-stage-logo]）に決めさせ、毎フレームその矩形に合わせる
 * - ロゴの場面（data-intro="pending"）の間、DOM のロゴは CSS で隠しておく。WebGL の準備ができてテクスチャができたら
 *   WebGL のロゴに切り替え（<html data-hero-logo="webgl">）、左から右へプログレッシブブラーで現す（logo-reveal.ts）。
 *   現れ終わったら onRevealed で知らせる（導入はそれを待って群れを横切らせる）
 * - 文字の場面へ移るときは、DOM のロゴの入れ物の不透明度（CSS のトランジション）に合わせて消し、消えたら DOM に戻す
 * - ロゴを画像にできなかったときは <html data-hero-logo="dom"> にして DOM のロゴを見せ、すぐに onRevealed で知らせる
 * - 切り替える前に文字の場面になったとき（飛ばした、待ちすぎた）は使わない
 */

/**
 * ロゴの板の深さ（Orb の中心からカメラ側への距離）。周回の殻（1.85）に Ribbon の太さとうねりを足したより手前で、
 * 横切る群れがロゴと重なる辺り（7 前後）より奥にする。導入の曲線の制約は単体テストで確かめる
 */
export const LOGO_PLANE_Z = 3.0;

export interface LogoPlaneOptions {
  /** 現れ終わったとき（ロゴを WebGL で描けず DOM で見せたときも、すぐに呼ぶ） */
  onRevealed?: () => void;
  /** 開発用: 現れるのにかかる時間（ミリ秒） */
  revealDurationMs?: number;
}

/** 今のテクスチャの中のロゴの位置（余白を除いた範囲） */
interface RasterInfo {
  texture: THREE.Texture;
  /** 余白の幅（CSS のピクセル） */
  paddingCss: number;
}

export class LogoPlane {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly wrapper: HTMLElement;
  private readonly svg: SVGSVGElement | null;
  private readonly uniforms: {
    uMap: { value: THREE.Texture };
    uOpacity: { value: number };
    uFront: { value: number };
    uBand: { value: number };
    uBlurExponent: { value: number };
    uFadeExponent: { value: number };
    uMaxBlur: { value: number };
    uTexel: { value: THREE.Vector2 };
    uLogoRect: { value: THREE.Vector4 };
  };
  private readonly timing: LogoRevealTiming;
  private readonly onRevealed?: () => void;
  private raster: RasterInfo | null = null;
  /**
   * テクスチャができるまでの、透明な 1px のテクスチャ。最初から持たせておき、
   * テクスチャを差し替えるときにシェーダーを作り直さないようにする
   */
  private readonly placeholder: THREE.DataTexture;
  /** 今のテクスチャ（または作っている途中のもの）の大きさ */
  private rasterKey = '';
  private rasterGeneration = 0;
  private rasterFailed = false;
  private pixelRatio = 1;
  /** WebGL でロゴを描いていて、DOM のロゴを隠しているか */
  private active = false;
  /** 切り替えた時刻（performance.now()）。現れる時間を測る */
  private activatedAt = 0;
  /** 切り替えたときから現れ終わった状態で描くか（群れが横切り始めてから切り替えたとき） */
  private revealSkipped = false;
  private revealedNotified = false;
  /** 現れ具合（0〜1）。画面下部のグラデーション（intro-glow-plane.ts）が読む */
  private revealAmount = 0;
  /** もう使わない（文字の場面になった、または DOM で見せることにした） */
  private finished = false;

  constructor(wrapper: HTMLElement, options: LogoPlaneOptions = {}) {
    this.wrapper = wrapper;
    this.svg = wrapper.querySelector('svg');
    this.onRevealed = options.onRevealed;
    this.timing = { ...LOGO_REVEAL, durationMs: options.revealDurationMs ?? LOGO_REVEAL.durationMs };
    this.placeholder = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    this.placeholder.needsUpdate = true;
    this.uniforms = {
      uMap: { value: this.placeholder },
      uOpacity: { value: 1 },
      uFront: { value: -LOGO_REVEAL.band },
      uBand: { value: LOGO_REVEAL.band },
      uBlurExponent: { value: LOGO_REVEAL.blurExponent },
      uFadeExponent: { value: LOGO_REVEAL.fadeExponent },
      uMaxBlur: { value: 0 },
      uTexel: { value: new THREE.Vector2(1, 1) },
      uLogoRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    };
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        vertexShader: LOGO_VERTEX_GLSL,
        fragmentShader: LOGO_FRAGMENT_GLSL,
        transparent: true,
        depthWrite: false,
      }),
    );
    this.mesh.name = 'hero-logo';
    // 不透明な Ribbon の後、Dust の後に描く。手前の Ribbon には深度で隠される
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
  }

  /** WebGL でロゴを描いているか（DOM のロゴを隠しているか） */
  get drawing() {
    return this.active;
  }

  /** WebGL のロゴの現れ具合（0〜1）。描いていないときは 0 */
  get reveal() {
    return this.active ? this.revealAmount : 0;
  }

  /** 描画バッファの、CSS の 1px あたりの画素数が変わったとき */
  setPixelRatio(pixelRatio: number) {
    this.pixelRatio = pixelRatio;
    if (!this.finished) this.requestRaster();
  }

  update(layout: HeroLayout | null) {
    if (this.finished || !layout || !this.svg) {
      this.mesh.visible = false;
      return;
    }
    const root = document.documentElement;
    const intro = root.dataset.intro;
    const introActive = intro === 'pending' || intro === 'crossing';

    if (!this.active) {
      if (!introActive) {
        this.finish();
        return;
      }
      if (this.rasterFailed) {
        this.showDomLogo();
        return;
      }
      if (!this.raster) {
        this.mesh.visible = false;
        return;
      }
      this.active = true;
      this.activatedAt = performance.now();
      this.revealSkipped = intro === 'crossing';
      root.dataset.heroLogo = 'webgl';
    }

    // 文字の場面へ移ると、DOM のロゴの入れ物が CSS のトランジションで消えていく。それに合わせて消し、消えたら DOM に戻す
    const opacity = Number(getComputedStyle(this.wrapper).opacity);
    if (!introActive && opacity <= 0.001) {
      this.finish();
      return;
    }

    // 現れ方（境目の位置）
    const elapsed = performance.now() - this.activatedAt;
    const revealed = this.revealSkipped || isLogoRevealed(elapsed, this.timing);
    this.uniforms.uFront.value = revealed ? LOGO_REVEAL_COMPLETE_FRONT : logoRevealFront(elapsed, this.timing);
    // 現れる間、ロゴ全体が少し左から今の位置へ動く（DOM のロゴは動かさない。現れ終わったら位置は一致する）
    const slide = revealed ? 0 : logoRevealSlideCss(elapsed, this.timing);
    this.revealAmount = revealed ? 1 : logoRevealFade(elapsed, this.timing);
    if (revealed) this.notifyRevealed();

    const rect = this.svg.getBoundingClientRect();
    const raster = this.raster;
    if (!raster || rect.width <= 0 || rect.height <= 0) {
      this.mesh.visible = false;
      return;
    }
    this.requestRaster(rect);
    // 板は、ロゴの矩形にぼけの余白を足した大きさ
    const pad = raster.paddingCss;
    const [x, y] = screenToWorld(rect.left + rect.width / 2 + slide, rect.top + rect.height / 2, LOGO_PLANE_Z, layout);
    const [right, top] = screenToWorld(rect.right + pad + slide, rect.top - pad, LOGO_PLANE_Z, layout);
    this.mesh.position.set(x, y, LOGO_PLANE_Z);
    this.mesh.scale.set((right - x) * 2, (top - y) * 2, 1);
    this.uniforms.uOpacity.value = opacity;
    this.mesh.visible = true;
  }

  dispose() {
    this.finish();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.placeholder.dispose();
  }

  private notifyRevealed() {
    if (this.revealedNotified) return;
    this.revealedNotified = true;
    this.onRevealed?.();
  }

  /** ロゴを画像にできなかったので、DOM のロゴを見せる（群れはロゴの奥を通る） */
  private showDomLogo() {
    document.documentElement.dataset.heroLogo = 'dom';
    this.notifyRevealed();
    this.finish();
  }

  /** WebGL のロゴをやめ、DOM のロゴに戻す */
  private finish() {
    if (this.active) delete document.documentElement.dataset.heroLogo;
    this.active = false;
    this.revealAmount = 0;
    this.finished = true;
    this.mesh.visible = false;
    this.rasterGeneration += 1;
    this.raster?.texture.dispose();
    this.raster = null;
    this.uniforms.uMap.value = this.placeholder;
  }

  /**
   * DOM のロゴの大きさ × 画素の比で、SVG を画像にしてテクスチャを作る（大きさが変わったときだけ。非同期）。
   * ぼけがロゴの外まで広がるので、いちばん強いぼけの分の透明な余白を四方に付ける
   */
  private requestRaster(rect = this.svg?.getBoundingClientRect()) {
    const svg = this.svg;
    if (!svg || !rect || rect.width <= 0 || rect.height <= 0) return;
    const width = Math.max(1, Math.round(rect.width * this.pixelRatio));
    const height = Math.max(1, Math.round(rect.height * this.pixelRatio));
    const maxBlur = LOGO_REVEAL.maxBlurCss * this.pixelRatio;
    const padding = Math.ceil(maxBlur) + 2;
    const key = `${width}x${height}+${padding}`;
    if (key === this.rasterKey) return;
    this.rasterKey = key;
    const generation = ++this.rasterGeneration;

    // currentColor は単独の画像では解決できないので、DOM の色を書き込む
    const clone = svg.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(width));
    clone.setAttribute('height', String(height));
    clone.setAttribute('fill', getComputedStyle(this.wrapper).color);
    const image = new Image();
    image.decoding = 'async';
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
    image
      .decode()
      .then(() => {
        if (generation !== this.rasterGeneration) return;
        const canvas = document.createElement('canvas');
        canvas.width = width + padding * 2;
        canvas.height = height + padding * 2;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('2D canvas is unavailable for the logo');
        context.drawImage(image, padding, padding, width, height);
        const texture = new THREE.CanvasTexture(canvas);
        texture.name = 'hero-logo';
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.generateMipmaps = false;
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;
        this.raster?.texture.dispose();
        this.raster = { texture, paddingCss: padding / this.pixelRatio };
        this.uniforms.uMap.value = texture;
        this.uniforms.uMaxBlur.value = maxBlur;
        this.uniforms.uTexel.value.set(1 / canvas.width, 1 / canvas.height);
        this.uniforms.uLogoRect.value.set(
          padding / canvas.width,
          padding / canvas.height,
          (padding + width) / canvas.width,
          (padding + height) / canvas.height,
        );
      })
      .catch((error: unknown) => {
        if (generation !== this.rasterGeneration) return;
        // 作れなければ DOM のロゴを見せる（update で切り替える）
        console.warn('Failed to rasterize the hero logo.', error);
        if (!this.raster) this.rasterFailed = true;
      });
  }
}
