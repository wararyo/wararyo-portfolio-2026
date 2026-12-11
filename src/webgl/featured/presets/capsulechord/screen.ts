import * as THREE from 'three';
import fontUrl from '../../../../assets/webgl/capsulechord/MNotoSans-alpha-ExtraBold.woff2?url';
import backgroundUrl from '../../../../assets/webgl/capsulechord/screen-background.png?url';
import { screenFlash } from './screen-flash.ts';

/*
 * CapsuleChord の画面（ScreenContent）。CapsuleChord の Web サイトの3D表示から移したもの。
 * 画面の画像に、和音名と、拍に合わせて光る枠を、2D の canvas に描いてテクスチャにする。
 * 元の実装では押したボタンで和音名が変わるが、Featured では操作させないので「C」のまま。
 */

const SCREEN_MATERIAL_NAME = 'ScreenContent';
const CANVAS_SIZE = 320;
const CONTENT_WIDTH = 240;
const CONTENT_HEIGHT = 320;
const OFFSET_X = (CANVAS_SIZE - CONTENT_WIDTH) / 2;
const OFFSET_Y = (CANVAS_SIZE - CONTENT_HEIGHT) / 2;
const BORDER_WIDTH = 2;
const CHORD_NAME = 'C';
/**
 * 和音名のフォント。MNoto Sans alpha（Noto Sans を元に ykwe が手を加えたもの）の、和音名に使う字だけの subset。
 * SIL Open Font License 1.1。著作権表示とライセンスは、同じフォルダの OFL.txt と、フォントの name テーブルに入れてある
 */
const FONT_FAMILY = 'MNotoSans Alpha';

export interface ScreenAssets {
  background: HTMLImageElement | null;
}

/** 画面の画像とフォントを読み込む。失敗しても描ける（画像なし・代わりのフォント）ので、例外にしない */
export async function loadScreenAssets(): Promise<ScreenAssets> {
  const fontPromise =
    typeof FontFace === 'undefined'
      ? Promise.resolve()
      : new FontFace(FONT_FAMILY, `url(${fontUrl})`, { weight: '800' })
          .load()
          .then((face) => {
            document.fonts.add(face);
          });
  const backgroundPromise = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = reject;
    image.src = backgroundUrl;
  });
  const [font, background] = await Promise.allSettled([fontPromise, backgroundPromise]);
  if (font.status === 'rejected') console.warn('Failed to load the CapsuleChord screen font.', font.reason);
  if (background.status === 'rejected') console.warn('Failed to load the CapsuleChord screen image.', background.reason);
  return { background: background.status === 'fulfilled' ? background.value : null };
}

export class CapsuleChordScreen {
  private readonly canvas = document.createElement('canvas');
  private readonly context: CanvasRenderingContext2D | null;
  private readonly texture: THREE.CanvasTexture;
  private readonly background: HTMLImageElement | null;
  /** 前に描いた枠の明るさ（変わらなければ描き直さない） */
  private lastFlashKey = '';

  constructor(assets: ScreenAssets) {
    this.canvas.width = CANVAS_SIZE;
    this.canvas.height = CANVAS_SIZE;
    this.context = this.canvas.getContext('2d');
    this.background = assets.background;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.flipY = false;
    this.texture.anisotropy = 8;
    this.draw(0);
  }

  /** モデルの画面の材質を、この画面に置き換える */
  apply(root: THREE.Object3D) {
    const replace = (source: THREE.Material): THREE.Material => {
      if (source.name !== SCREEN_MATERIAL_NAME) return source;
      const material = new THREE.MeshBasicMaterial({
        map: this.texture,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        // 深度の精度が低い GPU でも土台より手前に描くためにオフセットを設ける
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -4,
      });
      material.name = source.name;
      installSmoothPixelShader(material, CANVAS_SIZE);
      source.dispose();
      return material;
    };
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.material = Array.isArray(object.material) ? object.material.map(replace) : replace(object.material);
    });
  }

  /** @param time 動き始めてからの秒 */
  update(time: number) {
    this.draw(time);
  }

  dispose() {
    this.texture.dispose();
  }

  private draw(time: number) {
    const ctx = this.context;
    if (!ctx) return;
    const flash = screenFlash(time);
    // 枠が消えている間は、同じ絵なので描き直さない（テクスチャの転送を減らす）
    const key = flash ? `${flash.color.join(',')}` : 'none';
    if (key === this.lastFlashKey) return;
    this.lastFlashKey = key;

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);
    if (this.background) ctx.drawImage(this.background, OFFSET_X, OFFSET_Y, CONTENT_WIDTH, CONTENT_HEIGHT);
    if (flash) {
      ctx.strokeStyle = `rgb(${flash.color.join(', ')})`;
      ctx.lineWidth = BORDER_WIDTH;
      const half = BORDER_WIDTH / 2;
      ctx.strokeRect(OFFSET_X + half, OFFSET_Y + half, CONTENT_WIDTH - BORDER_WIDTH, CONTENT_HEIGHT - BORDER_WIDTH);
    }
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 36px "${FONT_FAMILY}", "Helvetica Neue", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(CHORD_NAME, CANVAS_SIZE / 2, CANVAS_SIZE / 2);
    this.texture.needsUpdate = true;
  }
}

/** 拡大したときに、ドット絵のようにくっきり、かつ縁は滑らかに見せる */
function installSmoothPixelShader(material: THREE.MeshBasicMaterial, textureSize: number) {
  const size = textureSize.toFixed(1);
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <map_pars_fragment>',
        `#include <map_pars_fragment>
vec2 smoothPixelUv(vec2 uv) {
  vec2 texSize = vec2(${size});
  vec2 pixel = uv * texSize;
  vec2 seam = floor(pixel + 0.5);
  vec2 dudv = max(fwidth(pixel), vec2(1e-4));
  vec2 sampled = seam + clamp((pixel - seam) / dudv, -0.5, 0.5);
  return sampled / texSize;
}`,
      )
      .replace('texture2D( map, vMapUv )', 'texture2D( map, smoothPixelUv( vMapUv ) )');
  };
  material.customProgramCacheKey = () => 'featured-capsulechord-smooth-pixel-v1';
}
