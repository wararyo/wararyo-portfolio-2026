import * as THREE from 'three';
import { type HeroLayout, screenToWorld } from './layout.ts';

/*
 * 導入で群れが横切る間、ロゴを WebGL のシーンの中に描く（実装計画 Phase 3 の H6）。
 *
 * 前後関係を「Orb と周回する群れ → ロゴ → 手前を横切る群れ」にするため、ロゴを深さを持つ板として描き、深度で前後を決める。
 * DOM のロゴは canvas より必ず手前に出てしまい、重ね順を途中で入れ替える方法は採らない（2026-12-06）。
 * HTML in Canvas（DOM の要素を canvas に描く API）はまだ Chrome のオリジントライアルの段階なので使わず、
 * ロゴの SVG を画像にしてテクスチャで描く。
 *
 * - 位置と大きさは DOM のロゴ（Hero.astro の [data-hero-stage-logo]）に決めさせ、毎フレームその矩形に合わせる
 * - 群れが横切り始めたら（begin()。導入が data-intro="crossing" のときだけ）WebGL のロゴに切り替え、
 *   <html data-hero-logo="webgl"> で DOM のロゴを隠す（canvas のフェードインが済んでから切り替えるので、見た目は変わらない）
 * - 文字の場面へ移るときは、DOM のロゴの入れ物の不透明度（CSS のトランジション）に合わせて消し、消えたら DOM に戻す
 * - 群れが横切る前に文字の場面になったとき（飛ばした、待ちすぎた）は使わない
 */

/**
 * ロゴの板の深さ（Orb の中心からカメラ側への距離）。周回の殻（1.85）に Ribbon の太さとうねりを足したより手前で、
 * 横切る群れがロゴと重なる辺り（7 前後）より奥にする。導入の曲線の制約は単体テストで確かめる
 */
export const LOGO_PLANE_Z = 3.0;

export class LogoPlane {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>;
  private readonly wrapper: HTMLElement;
  private readonly svg: SVGSVGElement | null;
  private texture: THREE.Texture | null = null;
  /**
   * テクスチャができるまでの、透明な 1px のテクスチャ。最初から map を持たせておき、
   * テクスチャを差し替えるときにシェーダーを作り直さないようにする
   */
  private readonly placeholder: THREE.DataTexture;
  /** 今のテクスチャ（または作っている途中のもの）の大きさ */
  private rasterKey = '';
  private rasterGeneration = 0;
  private pixelRatio = 1;
  /** WebGL でロゴを描いていて、DOM のロゴを隠しているか */
  private active = false;
  /** もう使わない（文字の場面になった） */
  private finished = false;

  constructor(wrapper: HTMLElement) {
    this.wrapper = wrapper;
    this.svg = wrapper.querySelector('svg');
    this.placeholder = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    this.placeholder.needsUpdate = true;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: this.placeholder, transparent: true, depthWrite: false, toneMapped: false }),
    );
    this.mesh.name = 'hero-logo';
    // 不透明な Ribbon の後、Dust の後に描く。手前の Ribbon には深度で隠される
    this.mesh.renderOrder = 5;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
  }

  /** 描画バッファの、CSS の 1px あたりの画素数が変わったとき */
  setPixelRatio(pixelRatio: number) {
    this.pixelRatio = pixelRatio;
    if (!this.finished) this.requestRaster();
  }

  /**
   * 群れが横切り始めるときに呼ぶ。ロゴの場面から横切るとき（data-intro="crossing"）だけ、WebGL のロゴに切り替える。
   * 横切る前に文字の場面になっていたら（飛ばした、待ちすぎた）、もう使わない
   */
  begin() {
    if (this.finished || this.active) return;
    if (document.documentElement.dataset.intro !== 'crossing' || !this.texture || !this.svg) {
      this.finish();
      return;
    }
    this.active = true;
    document.documentElement.dataset.heroLogo = 'webgl';
  }

  update(layout: HeroLayout | null) {
    if (!this.active || !layout || !this.svg) {
      this.mesh.visible = false;
      return;
    }

    // 文字の場面へ移ると、DOM のロゴの入れ物が CSS のトランジションで消えていく。それに合わせて消し、消えたら DOM に戻す
    const intro = document.documentElement.dataset.intro;
    const opacity = Number(getComputedStyle(this.wrapper).opacity);
    if (intro !== 'crossing' && intro !== 'pending' && opacity <= 0.001) {
      this.finish();
      return;
    }

    const rect = this.svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) {
      this.mesh.visible = false;
      return;
    }
    this.requestRaster(rect);
    const [x, y] = screenToWorld(rect.left + rect.width / 2, rect.top + rect.height / 2, LOGO_PLANE_Z, layout);
    const [right, top] = screenToWorld(rect.right, rect.top, LOGO_PLANE_Z, layout);
    this.mesh.position.set(x, y, LOGO_PLANE_Z);
    this.mesh.scale.set((right - x) * 2, (top - y) * 2, 1);
    this.mesh.material.opacity = opacity;
    this.mesh.visible = true;
  }

  dispose() {
    this.finish();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.placeholder.dispose();
  }

  /** WebGL のロゴをやめ、DOM のロゴに戻す */
  private finish() {
    if (this.active) delete document.documentElement.dataset.heroLogo;
    this.active = false;
    this.finished = true;
    this.mesh.visible = false;
    this.rasterGeneration += 1;
    this.texture?.dispose();
    this.texture = null;
    this.mesh.material.map = this.placeholder;
  }

  /** DOM のロゴの大きさ × 画素の比で、SVG を画像にしてテクスチャを作る（大きさが変わったときだけ。非同期） */
  private requestRaster(rect = this.svg?.getBoundingClientRect()) {
    const svg = this.svg;
    if (!svg || !rect || rect.width <= 0 || rect.height <= 0) return;
    const width = Math.max(1, Math.round(rect.width * this.pixelRatio));
    const height = Math.max(1, Math.round(rect.height * this.pixelRatio));
    const key = `${width}x${height}`;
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
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('2D canvas is unavailable for the logo');
        context.drawImage(image, 0, 0, width, height);
        const texture = new THREE.CanvasTexture(canvas);
        texture.name = 'hero-logo';
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.generateMipmaps = false;
        texture.minFilter = THREE.LinearFilter;
        texture.magFilter = THREE.LinearFilter;
        this.texture?.dispose();
        this.texture = texture;
        this.mesh.material.map = texture;
      })
      .catch((error: unknown) => {
        // 作れなければ DOM のロゴのまま（群れはロゴの奥を通る）
        if (generation === this.rasterGeneration) console.warn('Failed to rasterize the hero logo.', error);
      });
  }
}
