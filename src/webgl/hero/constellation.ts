import * as THREE from 'three';
import { MIST_GLSL, type MistUniforms } from './background.ts';
import { mulberry32 } from '../core/random.ts';

/*
 * Constellation: Concept.png（Blender にはなく、Photoshop で足した要素）の周辺部にある、ぼけた点と線。
 *
 * - カメラから Orb へ向かう軸の、楕円断面の円柱の側面に、線分の中点を散らす（断面は画面の縦横比に合わせる）
 * - 線分の向きと長さはランダムで、両端に点を置く（独立した点は作らない）
 * - 各線分は中点を中心に、線分ごとにランダムな軸・一定の角速度でゆっくり回る（頂点シェーダーで回す）
 * - 被写界深度の代わりに、点・線ごとにカメラからの距離でボケの大きさを決め、シェーダーでぼかして描く
 *
 * 点と線の境目が二重に濃くならないよう、まず「覆われ具合」を MAX 合成で別の RenderTarget に描き、
 * それを1色で画面へ重ねる。本番のパスの後にだけ描く（屈折用のパスには写らない）。
 * 座標は Orb 中心のローカル座標（root と同じ）なので、ポインターで root が傾くとカメラ近くの点ほど大きく動く。
 */
export const CONSTELLATION_PARAMS = {
  seed: 86,
  /** 線分の数（中点が画面に入るものだけを数える）。点はその2倍 */
  count: 16,
  /** 円柱の断面の半径（画面の短辺方向、m）。長辺方向は画面の縦横比倍 */
  radius: 2.4,
  /** 線分の中点を置く範囲（円柱の軸に沿ったカメラからの距離、m）。Orb はおよそ 10 */
  nearDistance: 4,
  farDistance: 8,
  /** 画面のどこまでを「入る」とみなすか（NDC。1 = 画面の端。ぼけた点は少しはみ出してもよい） */
  screenMargin: 1.2,
  /** 線分の長さの範囲（m） */
  minLength: 0.4,
  maxLength: 1.4,
  /** 中点まわりの回転の角速度の範囲（rad/s）。回転軸は線分ごとにランダムで、途中で変えない */
  minAngularSpeed: 0.04,
  maxAngularSpeed: 0.12,
  /** 点の半径と線の太さ（m） */
  dotRadius: 0.035,
  lineWidth: 0.007,
  color: '#789a7e',
  opacity: 0.7,
  /** ボケ: 画面の高さの半分を 1 とした大きさ = blurBase + aperture × |1/距離 − 1/focusDistance| */
  focusDistance: 10,
  blurBase: 0.015,
  aperture: 0.25,
  /** 覆われ具合を描く RenderTarget の解像度（CSS のピクセル比。DPR によらない） */
  coverageScale: 1.0,
};


// --- シェーダー ------------------------------------------------------------------------
// 画面上の長さは「画面の高さの半分 = 1」の単位で扱う（NDC の y と同じ、x は縦横比で割る）。

const BLUR_GLSL = /* glsl */ `
  uniform float uTime;
  attribute vec3 segmentMiddle;
  attribute vec3 segmentHalf;
  attribute vec4 segmentSpin;
  // 線分の端（side = -1 / 1）。中点まわりに segmentSpin.xyz の軸で segmentSpin.w rad/s 回す
  vec3 segmentEnd(float side) {
    vec3 axis = segmentSpin.xyz;
    float angle = segmentSpin.w * uTime;
    float c = cos(angle);
    float s = sin(angle);
    vec3 v = segmentHalf;
    vec3 rotated = v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
    return segmentMiddle + rotated * side;
  }
  uniform float uBlurBase;
  uniform float uAperture;
  uniform float uFocusDistance;
  float constellationBlur(float depth) {
    return uBlurBase + uAperture * abs(1.0 / depth - 1.0 / uFocusDistance);
  }
`;

// 半径 a の円 / 半幅 a の線を、幅 c でぼかしたときの覆われ具合（広がった分だけ濃さを下げる）
const COVERAGE_GLSL = /* glsl */ `
  ${MIST_GLSL}
  float discCoverage(float r, float a, float c) {
    float peak = min(1.0, 3.3 * a * a / ((a + c) * (a + c)));
    return peak * (1.0 - smoothstep(max(a - c, 0.0), a + c, r));
  }
  float lineCoverage(float x, float a, float c) {
    float peak = min(1.0, 2.0 * a / (a + c));
    return peak * (1.0 - smoothstep(max(a - c, 0.0), a + c, x));
  }
`;

const DOT_VERTEX = /* glsl */ `
  ${BLUR_GLSL}
  uniform float uDotRadius;
  attribute vec2 corner;
  attribute float segmentSide;
  varying vec2 vOffset;
  varying float vRadius;
  varying float vBlur;
  varying float vDistance;
  void main() {
    vec4 view = modelViewMatrix * vec4(segmentEnd(segmentSide), 1.0);
    float depth = -view.z;
    vDistance = length(view.xyz);
    vRadius = uDotRadius * projectionMatrix[1][1] / depth;
    vBlur = constellationBlur(depth);
    vOffset = corner * (vRadius + vBlur);
    float aspect = projectionMatrix[1][1] / projectionMatrix[0][0];
    vec4 clip = projectionMatrix * view;
    vec2 ndc = clip.xy / clip.w + vOffset * vec2(1.0 / aspect, 1.0);
    // w = 1 にして、画面上で線形に補間させる（深度テストはしない）
    gl_Position = vec4(ndc, 0.0, 1.0);
  }
`;

const DOT_FRAGMENT = /* glsl */ `
  ${COVERAGE_GLSL}
  varying vec2 vOffset;
  varying float vRadius;
  varying float vBlur;
  varying float vDistance;
  void main() {
    float coverage = discCoverage(length(vOffset), vRadius, vBlur) * (1.0 - mistFactor(vDistance));
    gl_FragColor = vec4(coverage, coverage, coverage, coverage);
  }
`;

const LINE_VERTEX = /* glsl */ `
  ${BLUR_GLSL}
  uniform float uLineWidth;
  // x: -1 = 始点側、1 = 終点側。y: 線の左右
  attribute vec2 corner;
  varying vec2 vScreen;
  varying vec2 vStart;
  varying vec2 vEnd;
  varying vec2 vHalfWidth;
  varying vec2 vBlur;
  varying vec2 vDistance;
  void main() {
    float aspect = projectionMatrix[1][1] / projectionMatrix[0][0];
    vec4 viewA = modelViewMatrix * vec4(segmentEnd(-1.0), 1.0);
    vec4 viewB = modelViewMatrix * vec4(segmentEnd(1.0), 1.0);
    vec4 clipA = projectionMatrix * viewA;
    vec4 clipB = projectionMatrix * viewB;
    vStart = clipA.xy / clipA.w * vec2(aspect, 1.0);
    vEnd = clipB.xy / clipB.w * vec2(aspect, 1.0);
    vHalfWidth = 0.5 * uLineWidth * projectionMatrix[1][1] / vec2(-viewA.z, -viewB.z);
    vBlur = vec2(constellationBlur(-viewA.z), constellationBlur(-viewB.z));
    vDistance = vec2(length(viewA.xyz), length(viewB.xyz));

    vec2 direction = vEnd - vStart;
    float len = length(direction);
    direction = len > 1e-6 ? direction / len : vec2(1.0, 0.0);
    vec2 normal = vec2(-direction.y, direction.x);
    float extent = max(vHalfWidth.x + vBlur.x, vHalfWidth.y + vBlur.y);
    vec2 base = corner.x > 0.0 ? vEnd : vStart;
    vScreen = base + (direction * corner.x + normal * corner.y) * extent;
    gl_Position = vec4(vScreen / vec2(aspect, 1.0), 0.0, 1.0);
  }
`;

const LINE_FRAGMENT = /* glsl */ `
  ${COVERAGE_GLSL}
  varying vec2 vScreen;
  varying vec2 vStart;
  varying vec2 vEnd;
  varying vec2 vHalfWidth;
  varying vec2 vBlur;
  varying vec2 vDistance;
  void main() {
    // 線分（両端が丸いカプセル）までの距離。太さ・ボケ・フォグは線分上の位置で両端の値を補間する
    vec2 segment = vEnd - vStart;
    float t = clamp(dot(vScreen - vStart, segment) / max(dot(segment, segment), 1e-12), 0.0, 1.0);
    float x = length(vScreen - (vStart + segment * t));
    float coverage = lineCoverage(x, mix(vHalfWidth.x, vHalfWidth.y, t), mix(vBlur.x, vBlur.y, t));
    coverage *= 1.0 - mistFactor(mix(vDistance.x, vDistance.y, t));
    gl_FragColor = vec4(coverage, coverage, coverage, coverage);
  }
`;

const COMPOSITE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const COMPOSITE_FRAGMENT = /* glsl */ `
  uniform sampler2D uCoverage;
  uniform vec3 uColor;
  uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    gl_FragColor = vec4(uColor, texture2D(uCoverage, vUv).r * uOpacity);
    #include <colorspace_fragment>
  }
`;

type Segment = { middle: THREE.Vector3; half: THREE.Vector3; spinAxis: THREE.Vector3; speed: number };

export class Constellation {
  private readonly coverageScene = new THREE.Scene();
  private readonly group = new THREE.Group();
  private readonly compositeScene = new THREE.Scene();
  private readonly compositeCamera = new THREE.Camera();
  private readonly coverageTarget: THREE.WebGLRenderTarget;
  private readonly dotMaterial: THREE.ShaderMaterial;
  private readonly lineMaterial: THREE.ShaderMaterial;
  private readonly compositeMaterial: THREE.ShaderMaterial;
  private dots: THREE.Mesh | null = null;
  private lines: THREE.Mesh | null = null;
  private readonly clearColor = new THREE.Color();

  constructor(renderer: THREE.WebGLRenderer, mist: MistUniforms) {
    const q = CONSTELLATION_PARAMS;
    // 薄くぼけた点の濃さが 8bit だと段になるので、描けるなら half float にする
    const halfFloat = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    // 覆われ具合は1チャンネルで足りるので R だけにする（メモリと帯域を 1/4 にする）
    this.coverageTarget = new THREE.WebGLRenderTarget(1, 1, {
      format: THREE.RedFormat,
      type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
    this.coverageTarget.texture.name = 'constellation-coverage';

    const blurUniforms = () => ({
      ...mist,
      uBlurBase: { value: q.blurBase },
      uAperture: { value: q.aperture },
      uFocusDistance: { value: q.focusDistance },
      uTime: { value: 0 },
    });
    // 覆われ具合は MAX で合成する（点と線が重なっても足し算で濃くならない）
    const coverageMaterial = (vertexShader: string, fragmentShader: string, extra: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({
        uniforms: { ...blurUniforms(), ...extra },
        vertexShader,
        fragmentShader,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.MaxEquation,
        blendEquationAlpha: THREE.MaxEquation,
      });
    this.dotMaterial = coverageMaterial(DOT_VERTEX, DOT_FRAGMENT, { uDotRadius: { value: q.dotRadius } });
    this.lineMaterial = coverageMaterial(LINE_VERTEX, LINE_FRAGMENT, { uLineWidth: { value: q.lineWidth } });

    this.compositeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uCoverage: { value: this.coverageTarget.texture },
        uColor: { value: new THREE.Color(q.color) },
        uOpacity: { value: q.opacity },
      },
      vertexShader: COMPOSITE_VERTEX,
      fragmentShader: COMPOSITE_FRAGMENT,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    // 画面全体を覆う三角形1枚
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    const composite = new THREE.Mesh(triangle, this.compositeMaterial);
    composite.frustumCulled = false;
    this.compositeScene.add(composite);

    this.group.matrixAutoUpdate = false;
    this.coverageScene.add(this.group);
  }

  /**
   * 線分を作り直す（画面の大きさが変わったとき。同じ seed なので同じ線分になる）。
   * root（Orb の中心）が原点にあり、回転していないときの見え方で、中点が画面に入るものを選ぶ。
   * 円柱は、カメラから画面の中央を通って奥へ向かう軸のまわりに置く（2026-12-07、試し）。
   * Orb は投影の窓をずらして画面の左に置いているので（layout.ts）、この軸は Orb を通らない。
   * Orb のまわりではなく、画面全体の周辺部に散らばる。
   */
  rebuild(camera: THREE.PerspectiveCamera) {
    const q = CONSTELLATION_PARAMS;
    const random = mulberry32(q.seed);
    camera.updateMatrixWorld();

    const cameraLocal = camera.position.clone();
    // 画面の中央（NDC の原点）に写る向き
    const axis = new THREE.Vector3(0, 0, 0.5).unproject(camera).sub(cameraLocal).normalize();
    const right = new THREE.Vector3().crossVectors(axis, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, axis);
    const radiusX = q.radius * Math.max(camera.aspect, 1);
    const radiusY = q.radius * Math.max(1 / camera.aspect, 1);
    const randomUnit = () => {
      const z = random() * 2 - 1;
      const angle = random() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      return new THREE.Vector3(r * Math.cos(angle), r * Math.sin(angle), z);
    };

    const segments: Segment[] = [];
    const projected = new THREE.Vector3();
    for (let attempt = 0; attempt < 5000 && segments.length < q.count; attempt += 1) {
      // 乱数は採用・不採用に関わらず同じ数だけ引く
      const along = q.nearDistance + (q.farDistance - q.nearDistance) * random();
      const angle = random() * Math.PI * 2;
      const direction = randomUnit();
      const length = q.minLength + (q.maxLength - q.minLength) * random();
      // 回転軸は線分に垂直にする（平行だと回っても見た目が変わらない）
      const spinAxis = new THREE.Vector3().crossVectors(direction, randomUnit()).normalize();
      const speed = q.minAngularSpeed + (q.maxAngularSpeed - q.minAngularSpeed) * random();

      const middle = cameraLocal
        .clone()
        .addScaledVector(axis, along)
        .addScaledVector(right, Math.cos(angle) * radiusX)
        .addScaledVector(up, Math.sin(angle) * radiusY);
      projected.copy(middle).project(camera);
      if (Math.abs(projected.x) > q.screenMargin || Math.abs(projected.y) > q.screenMargin) continue;
      segments.push({ middle, half: direction.multiplyScalar(length / 2), spinAxis, speed });
    }

    this.setGeometry(segments);
  }

  private setGeometry(segments: Segment[]) {
    for (const mesh of [this.dots, this.lines]) {
      if (!mesh) continue;
      this.group.remove(mesh);
      mesh.geometry.dispose();
    }

    // 四角形1枚 = 4頂点。点は線分1本につき両端の2枚、線は1枚
    const build = (quadsPerSegment: number) => {
      const quads = segments.length * quadsPerSegment;
      const middle = new Float32Array(quads * 12);
      const half = new Float32Array(quads * 12);
      const spin = new Float32Array(quads * 16);
      const side = new Float32Array(quads * 4);
      const corner = new Float32Array(quads * 8);
      const indices: number[] = [];
      const quadCorners = [-1, -1, 1, -1, 1, 1, -1, 1];
      segments.forEach((segment, i) => {
        for (let k = 0; k < quadsPerSegment; k += 1) {
          const quad = i * quadsPerSegment + k;
          for (let v = 0; v < 4; v += 1) {
            const vertex = quad * 4 + v;
            segment.middle.toArray(middle, vertex * 3);
            segment.half.toArray(half, vertex * 3);
            segment.spinAxis.toArray(spin, vertex * 4);
            spin[vertex * 4 + 3] = segment.speed;
            side[vertex] = k === 0 ? -1 : 1;
          }
          corner.set(quadCorners, quad * 8);
          indices.push(quad * 4, quad * 4 + 1, quad * 4 + 2, quad * 4, quad * 4 + 2, quad * 4 + 3);
        }
      });
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('segmentMiddle', new THREE.BufferAttribute(middle, 3));
      geometry.setAttribute('segmentHalf', new THREE.BufferAttribute(half, 3));
      geometry.setAttribute('segmentSpin', new THREE.BufferAttribute(spin, 4));
      geometry.setAttribute('segmentSide', new THREE.BufferAttribute(side, 1));
      geometry.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
      geometry.setIndex(indices);
      return geometry;
    };

    this.dots = new THREE.Mesh(build(2), this.dotMaterial);
    this.lines = new THREE.Mesh(build(1), this.lineMaterial);
    for (const mesh of [this.lines, this.dots]) {
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  setSize(width: number, height: number) {
    const scale = CONSTELLATION_PARAMS.coverageScale;
    this.coverageTarget.setSize(Math.max(1, Math.floor(width * scale)), Math.max(1, Math.floor(height * scale)));
  }

  compile(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    renderer.compile(this.coverageScene, camera);
    renderer.compile(this.compositeScene, this.compositeCamera);
  }

  /** 本番のパスの後に呼ぶ。root の行列に合わせて覆われ具合を描き、1色で重ねる（time は回転用の秒） */
  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera, root: THREE.Object3D, time: number) {
    this.dotMaterial.uniforms.uTime.value = time;
    this.lineMaterial.uniforms.uTime.value = time;
    this.group.matrix.copy(root.matrixWorld);
    this.group.matrixWorldNeedsUpdate = true;

    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    const previousClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    try {
      renderer.setRenderTarget(this.coverageTarget);
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, false, false);
      renderer.render(this.coverageScene, camera);

      renderer.setRenderTarget(previousTarget);
      renderer.setClearColor(this.clearColor, previousClearAlpha);
      renderer.autoClear = false;
      renderer.render(this.compositeScene, this.compositeCamera);
    } finally {
      renderer.autoClear = previousAutoClear;
      renderer.setClearColor(this.clearColor, previousClearAlpha);
      renderer.setRenderTarget(previousTarget);
    }
  }

  dispose() {
    for (const mesh of [this.dots, this.lines]) mesh?.geometry.dispose();
    this.dotMaterial.dispose();
    this.lineMaterial.dispose();
    this.compositeMaterial.dispose();
    (this.compositeScene.children[0] as THREE.Mesh).geometry.dispose();
    this.coverageTarget.dispose();
  }
}
