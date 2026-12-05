import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import matcapUrl from '../../../assets/webgl/orb-matcap.webp?url';
import { makeWorldColor, type MistUniforms } from '../background.ts';
import { BLACK_FRAGMENT_GLSL, ORB_DEPTH_VERTEX_GLSL, ORB_FRAGMENT_GLSL, ORB_VERTEX_GLSL } from './orb-glsl.ts';

export const ORB_RADIUS = 1.0;

/**
 * IcosahedronGeometry の細かさ（1辺を ORB_DETAIL + 1 分割）。Blender の Icosphere Subdivisions 6 相当は 31。
 * 陰影は頂点シェーダーで求めた法線を補間するので、減らして変わるのは主に輪郭の角張り。
 * 1920×1080 で 31 と比べると、15 で色の差は平均 0.75/255、屈折の読む位置のずれは 99% が 2.3px 以内だった
 * （ぼかしで隠れる）。実機で見て 10 でようやく気になる程度だったので 15 にしている（コンセプト8.4）。
 */
const ORB_DETAIL = 15;

const ORB_PARAMS = {
  noiseAmount: 0.4, // Geometry Nodes の Value
  noiseDrift: 0.4, // Geometry Nodes の Vector（× Scene Time）
  /** Blender の IOR は 1.15。屈折の見え方を穏やかにするため Web では 1.10（コンセプト8.2） */
  ior: 1.1,
  specularIorLevel: 0.42,
  /** 屈折した後の出射光線を、どれだけ先で投影するか（スクリーンスペースの近似の調整値） */
  sampleDistance: 1.5,
  /**
   * 屈折像のぼかしの半径（CSS のピクセル。DPR によらず見た目の大きさがそろう）。0 でぼかさない。
   * 表示スケール 150%（DPR 1.5）の画面で、描画バッファの 8px として調整した見た目と同じ値
   */
  blurRadius: 8 / 1.5,
  /** 前景かどうかを深度で比べるときの余裕 */
  depthBias: 0.00012,
};

/** 変形した Orb を必ず含む半径（ORB_RADIUS に対する倍率）。実測の画面上の半径は 1.0〜1.06 */
const ORB_BOUND_SCALE = 1.1;
/**
 * 屈折が Orb の外側をどこまで読むか（Orb の画面上の半径に対する割合）。
 * 実測の最大は約 0.55（IOR 1.10 / sampleDistance 1.5。変形に合わせて時間で変わる）。
 * IOR や sampleDistance を上げたら測り直すこと（refractionScissor=debug で確かめられる）
 */
const REFRACTION_READ_MARGIN = 0.75;

/** 屈折で読む RenderTarget と、その大きさ */
export interface OrbRefractionInputs {
  candidateTexture: THREE.Texture;
  candidateDepth: THREE.DepthTexture;
  orbDepth: THREE.DepthTexture;
  /** 描画バッファの大きさ（画素） */
  resolution: THREE.Vector2;
  /** 屈折の RenderTarget の大きさ（画素） */
  targetResolution: THREE.Vector2;
  mist: MistUniforms;
}

export interface OrbOptions {
  /** loadOrbMatcap() で読み込んだもの。Orb が解放する */
  matcap?: THREE.Texture | null;
  detail?: number;
  ior?: number;
  /** CSS のピクセル */
  blurRadius?: number;
}

export class Orb {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** 前面の深度のパスで使う、同じ変形をかけた代理のメッシュ（専用のシーンに入れる） */
  readonly depthProxy: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** 光る層（Bloom）で、奥の光を隠すための黒い Orb（前面の深度のパスと同じ変形・同じマテリアル） */
  readonly bloomOccluder: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly matcap: THREE.Texture | null;
  private readonly time = { value: 0 };
  private readonly center = new THREE.Vector3();
  private readonly worldScale = new THREE.Vector3();
  private readonly rectCenter = new THREE.Vector3();
  private readonly blurRadiusCss: number;
  private disposed = false;

  constructor(inputs: OrbRefractionInputs, camera: THREE.PerspectiveCamera, options: OrbOptions = {}) {
    const geometry = makeGeometry(Math.max(1, Math.round(options.detail ?? ORB_DETAIL)));
    this.blurRadiusCss = Math.max(0, options.blurRadius ?? ORB_PARAMS.blurRadius);
    const deformUniforms = {
      uTime: this.time,
      uNoiseAmount: { value: ORB_PARAMS.noiseAmount },
      uNoiseDrift: { value: ORB_PARAMS.noiseDrift },
    };

    // matcap がないとき（読み込みに失敗したとき）は、ガラスだけで描く
    this.matcap = options.matcap ?? null;

    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...deformUniforms,
        ...inputs.mist,
        uCandidateTexture: { value: inputs.candidateTexture },
        uCandidateDepth: { value: inputs.candidateDepth },
        uOrbDepth: { value: inputs.orbDepth },
        uResolution: { value: inputs.resolution },
        uTargetResolution: { value: inputs.targetResolution },
        uProjection: { value: camera.projectionMatrix },
        uDepthBias: { value: ORB_PARAMS.depthBias },
        uOrbCenterView: { value: new THREE.Vector3() },
        uOrbRadius: { value: ORB_RADIUS },
        uIor: { value: options.ior ?? ORB_PARAMS.ior },
        uSpecularIorLevel: { value: ORB_PARAMS.specularIorLevel },
        uSampleDistance: { value: ORB_PARAMS.sampleDistance },
        uBlurRadius: { value: this.blurRadiusCss },
        uWorldColor: { value: makeWorldColor() },
        uMatcap: { value: this.matcap },
        uMatcapReady: { value: this.matcap ? 1 : 0 },
      },
      depthTest: true,
      depthWrite: true,
      side: THREE.FrontSide,
      vertexShader: ORB_VERTEX_GLSL,
      fragmentShader: ORB_FRAGMENT_GLSL,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'orb';
    this.mesh.renderOrder = 4;

    this.depthProxy = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: deformUniforms,
        depthTest: true,
        depthWrite: true,
        side: THREE.FrontSide,
        vertexShader: ORB_DEPTH_VERTEX_GLSL,
        fragmentShader: BLACK_FRAGMENT_GLSL,
      }),
    );
    this.depthProxy.name = 'orb-depth-proxy';
    this.depthProxy.matrixAutoUpdate = false;
    this.bloomOccluder = new THREE.Mesh(geometry, this.depthProxy.material);
    this.bloomOccluder.name = 'orb-bloom-occluder';
    this.bloomOccluder.matrixAutoUpdate = false;
  }

  /**
   * 屈折のパスで描く必要がある矩形（RenderTarget の画素で x, y, 幅, 高さ）を out に入れる。
   * Orb の外側を屈折で読む分と、ぼかしの分も含める。カメラが Orb に近すぎるときは false（全体を描く）。
   * camera.matrixWorldInverse と Orb の行列は更新済みであること。
   */
  refractionRect(camera: THREE.PerspectiveCamera, target: THREE.Vector2, drawingBuffer: THREE.Vector2, out: THREE.Vector4) {
    const center = this.mesh.getWorldPosition(this.rectCenter).applyMatrix4(camera.matrixWorldInverse);
    const distance = center.length();
    const radius = ORB_RADIUS * ORB_BOUND_SCALE * this.mesh.getWorldScale(this.worldScale).x;
    if (center.z > -radius * 1.5 || distance <= radius * 1.5) return false;

    // 球が見える角度の半径（tan）。視線から外れた球は楕円に伸びるので 10% 大きめに取る
    const tan = radius / Math.sqrt(distance * distance - radius * radius);
    const spread = tan * 1.1 * (1 + REFRACTION_READ_MARGIN);
    const e = camera.projectionMatrix.elements;
    const ndc = center.applyMatrix4(camera.projectionMatrix);
    // ぼかしの半径（描画バッファの画素）を RenderTarget の画素に直し、補間の分を足す
    const pad = (this.mesh.material.uniforms.uBlurRadius.value * target.x) / Math.max(drawingBuffer.x, 1) + 4;
    const toPixel = (value: number, size: number) => (value * 0.5 + 0.5) * size;
    const x0 = Math.max(0, Math.floor(toPixel(ndc.x - spread * e[0], target.x) - pad));
    const x1 = Math.min(target.x, Math.ceil(toPixel(ndc.x + spread * e[0], target.x) + pad));
    const y0 = Math.max(0, Math.floor(toPixel(ndc.y - spread * e[5], target.y) - pad));
    const y1 = Math.min(target.y, Math.ceil(toPixel(ndc.y + spread * e[5], target.y) + pad));
    out.set(x0, y0, Math.max(x1 - x0, 1), Math.max(y1 - y0, 1));
    return true;
  }

  /** 描画バッファの、CSS の 1px あたりの画素数（ぼかしの半径を描画バッファの画素に直すのに使う） */
  setPixelRatio(pixelRatio: number) {
    this.mesh.material.uniforms.uBlurRadius.value = this.blurRadiusCss * pixelRatio;
  }

  /** 変形の時刻と、屈折で使う Orb の中心のビュー座標を更新する（matrixWorld を更新した後に呼ぶ） */
  update(time: number, camera: THREE.Camera) {
    this.time.value = time;
    this.mesh.getWorldPosition(this.center).applyMatrix4(camera.matrixWorldInverse);
    this.mesh.material.uniforms.uOrbCenterView.value.copy(this.center);
    this.mesh.material.uniforms.uOrbRadius.value = ORB_RADIUS * this.mesh.getWorldScale(this.worldScale).x;
    this.depthProxy.matrix.copy(this.mesh.matrixWorld);
    this.depthProxy.matrixWorldNeedsUpdate = true;
    this.bloomOccluder.matrix.copy(this.mesh.matrixWorld);
    this.bloomOccluder.matrixWorldNeedsUpdate = true;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.depthProxy.material.dispose();
    this.matcap?.dispose();
  }
}

/**
 * matcap のテクスチャを読み込む。描き始めてから matcap が遅れて現れないよう、Stage を作る前に読み込む。
 * 失敗したら null（ガラスだけで描く）
 */
export async function loadOrbMatcap(): Promise<THREE.Texture | null> {
  try {
    const texture = await new THREE.TextureLoader().loadAsync(matcapUrl);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    return texture;
  } catch (error) {
    console.warn('Failed to load the orb matcap; drawing the glass only.', error);
    return null;
  }
}

function makeGeometry(detail: number) {
  const source = new THREE.IcosahedronGeometry(ORB_RADIUS, detail);
  source.deleteAttribute('normal');
  source.deleteAttribute('uv');
  const geometry = mergeVertices(source);
  source.dispose();
  // 頂点の変形で形が変わるので、境界の球には変形の最大量の分の余裕を持たせる
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), ORB_RADIUS + ORB_PARAMS.noiseAmount);
  return geometry;
}
