import * as THREE from 'three';
import { MIST_GLSL, type MistUniforms } from './background.ts';
import { mulberry32 } from '../core/random.ts';
import type { Flock } from './flock/Flock.ts';
import { FLOCK_PARAMS } from './flock/params.ts';

/*
 * Dust: Orb のまわりを漂う、ラメ（雲母）のような小片。
 *
 * - A. 小片はそれぞれ向きを持ってゆっくり回り、真上からの光（Ribbon の陰影と同じ）が
 *   ちょうどカメラへ反射した瞬間だけ鋭く光る（頂点シェーダーで計算）
 * - B. Ribbon の頭が近くを通ると、小片がふわっと光ってゆっくり消え、泳ぐ向きへ流されていく（CPU。元の位置には戻らない）
 * - 光っている間は白い芯になり、周りのぼけは Bloom（bloom.ts）で付ける。光っていないときは小さな半透明の粒
 *   （光る層には bloomMesh を描く。ジオメトリと uniform は本体と共有する）
 *
 * 座標は Orb 中心のローカル座標（root と同じ。Flock と同じ空間）。
 * 本体のシーンに入れるので、Orb の屈折越しにも写る。
 */
export const DUST_PARAMS = {
  seed: 5,
  count: 100,
  /**
   * 分布。orbit = Ribbon の周回軌道のまわり（周回の面と殻の半径に沿って、ばらつきを付けて置く）、
   * shell = Orb を囲む上下につぶした殻（innerRadius〜outerRadius、flatten）
   */
  distribution: 'orbit' as 'orbit' | 'shell',
  /** orbit: 周回の殻（FLOCK_PARAMS.shellRadius）からの、半径方向のばらつき（標準偏差、m） */
  orbitRadialSpread: 0.25,
  /** orbit: 周回の面からの、周回軸方向のばらつき（標準偏差、m） */
  orbitThickness: 0.25,
  /** shell: 置く範囲（Orb 中心からの距離、m） */
  innerRadius: 1.35,
  outerRadius: 2.6,
  /** shell: 上下方向の縮め具合（周回の帯に寄せる） */
  flatten: 0.72,
  /** 小片の回転の角速度の範囲（rad/s） */
  minSpinSpeed: 0.15,
  maxSpinSpeed: 0.5,
  /** 反射の鋭さ。大きいほど光る時間が短く、まばらになる */
  glintSharpness: 150,

  /** Ribbon の頭がこの距離（m）より近くを通ると光る */
  wakeRadius: 0.45,
  /** 通ったときの光の強さと、消えるまでの時間（秒、1/e まで） */
  wakeStrength: 0.8,
  wakeDecaySec: 1.5,
  /**
   * 押し流す強さと、押し流された動きが止まるまでの速さ（1/秒）。
   * 元の位置には戻さないので、群れが通るたびに少しずつ流されていく（分布の偏りは許容）。
   */
  pushStrength: 0.4,
  pushDamping: 1.5,
  /** Orb 中心からこの距離（m）より内側へは入らない（Orb の変形ぶんの余裕を含む） */
  minRadius: 1.2,

  /** 光っていないときの粒（白の半透明。大きさは画面の高さの半分 = 1 の単位） */
  speckColor: '#f7ff5f',
  speckAlpha: 0.5,
  speckSize: 0.005,
  /** 光ったときの芯の色と大きさ */
  glowColor: '#fdffe6',
  coreSize: 0.01,
  /** 光る層（Bloom）に描く光の円の大きさと強さ。周りのぼけの広がりは BLOOM_PARAMS で決まる */
  bloomSize: 0.012,
  bloomStrength: 1.5,
};


const DUST_VERTEX = /* glsl */ `
  uniform float uTime;
  uniform vec3 uLightDirection;
  uniform float uSharpness;
  uniform float uSpeckSize;
  uniform float uExtent;
  attribute vec3 dustOffset;
  attribute float dustExcitation;
  attribute vec3 flakeNormal;
  attribute vec4 flakeSpin;
  attribute vec2 corner;
  varying vec2 vOffset;
  varying float vGlow;
  varying float vDistance;

  vec3 rotateAbout(vec3 v, vec3 axis, float angle) {
    float c = cos(angle);
    float s = sin(angle);
    return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
  }

  void main() {
    vec4 world = modelMatrix * vec4(position + dustOffset, 1.0);
    // A. 鏡のような小片: 光の向きとカメラへの向きの中間に法線が来たときだけ光る（表裏どちらでも）
    vec3 normal = normalize(mat3(modelMatrix) * rotateAbout(flakeNormal, flakeSpin.xyz, flakeSpin.w * uTime));
    vec3 halfway = normalize(normalize(cameraPosition - world.xyz) + uLightDirection);
    float glint = pow(abs(dot(normal, halfway)), uSharpness);
    // B. Ribbon が通った光を足す
    vGlow = clamp(glint + dustExcitation, 0.0, 1.5);

    vec4 view = viewMatrix * world;
    vDistance = length(view.xyz);
    vOffset = corner * uExtent;
    float aspect = projectionMatrix[1][1] / projectionMatrix[0][0];
    vec4 clip = projectionMatrix * view;
    clip.xy += vOffset * vec2(1.0 / aspect, 1.0) * clip.w;
    gl_Position = clip;
  }
`;

/** 光る層（Bloom）用: 光っている小片だけを、発光色の柔らかい円として描く（加算） */
const DUST_BLOOM_FRAGMENT = /* glsl */ `
  ${MIST_GLSL}
  uniform vec3 uGlowColor;
  uniform float uBloomSize;
  uniform float uBloomStrength;
  varying vec2 vOffset;
  varying float vGlow;
  varying float vDistance;
  void main() {
    float falloff = 1.0 - smoothstep(0.0, uBloomSize, length(vOffset));
    float light = vGlow * falloff * falloff * uBloomStrength * (1.0 - mistFactor(vDistance));
    if (light < 0.001) discard;
    gl_FragColor = vec4(uGlowColor * light, 1.0);
  }
`;

const DUST_FRAGMENT = /* glsl */ `
  ${MIST_GLSL}
  uniform vec3 uSpeckColor;
  uniform float uSpeckAlpha;
  uniform vec3 uGlowColor;
  uniform float uSpeckSize;
  uniform float uCoreSize;
  varying vec2 vOffset;
  varying float vGlow;
  varying float vDistance;
  void main() {
    float r = length(vOffset);
    float glow = min(vGlow, 1.0);
    float fog = 1.0 - mistFactor(vDistance);
    // 白い芯（周りのぼけは Bloom で付ける）
    float white = glow * (1.0 - smoothstep(uCoreSize * 0.4, uCoreSize, r)) * fog;
    // 光っていないときの半透明の粒（光るほど芯に置き換わる）
    float speck = uSpeckAlpha * (1.0 - smoothstep(uSpeckSize * 0.5, uSpeckSize, r)) * (1.0 - glow) * fog;
    speck *= 1.0 - white;
    float alpha = white + speck;
    if (alpha < 0.002) discard;
    gl_FragColor = vec4((uGlowColor * white + uSpeckColor * speck) / alpha, alpha);
    #include <colorspace_fragment>
  }
`;

export class Dust {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** 光る層（Bloom）に描くメッシュ。root のローカル座標で置く */
  readonly bloomMesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly count: number;
  private readonly home: Float32Array;
  private readonly excitation: Float32Array;
  private readonly offset: Float32Array;
  private readonly offsetVelocity: Float32Array;
  private readonly offsetAttribute: THREE.BufferAttribute;
  private readonly excitationAttribute: THREE.BufferAttribute;

  constructor(mist: MistUniforms) {
    const q = DUST_PARAMS;
    const random = mulberry32(q.seed);
    const randomUnit = () => {
      const z = random() * 2 - 1;
      const angle = random() * Math.PI * 2;
      const r = Math.sqrt(1 - z * z);
      return new THREE.Vector3(r * Math.cos(angle), r * Math.sin(angle), z);
    };

    const n = q.count;
    this.count = n;
    this.home = new Float32Array(n * 3);
    this.excitation = new Float32Array(n);
    this.offset = new Float32Array(n * 3);
    this.offsetVelocity = new Float32Array(n * 3);

    // 四角形1枚 = 4頂点。CPU で動かす値（offset・excitation）は4頂点に同じ値を書く
    const positions = new Float32Array(n * 12);
    const normals = new Float32Array(n * 12);
    const spins = new Float32Array(n * 16);
    const corners = new Float32Array(n * 8);
    const indices: number[] = [];
    const quad = [-1, -1, 1, -1, 1, 1, -1, 1];
    const gaussian = () => {
      const u = Math.max(random(), 1e-9);
      return Math.sqrt(-2 * Math.log(u)) * Math.cos(Math.PI * 2 * random());
    };
    // orbit: Flock と同じく、周回の主軸に直交するゆらぎを加えた軸のまわりの円に沿って置く
    const mainAxis = new THREE.Vector3(...FLOCK_PARAMS.orbitAxis).normalize();
    const axisJitter = THREE.MathUtils.degToRad(FLOCK_PARAMS.axisJitterDeg) * 0.6;
    const orbitPoint = () => {
      const axis = new THREE.Vector3(gaussian(), gaussian(), gaussian()).multiplyScalar(axisJitter);
      axis.addScaledVector(mainAxis, -axis.dot(mainAxis)).add(mainAxis).normalize();
      const u = new THREE.Vector3().crossVectors(axis, Math.abs(axis.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)).normalize();
      const v = new THREE.Vector3().crossVectors(axis, u);
      const angle = random() * Math.PI * 2;
      const radius = FLOCK_PARAMS.shellRadius + gaussian() * q.orbitRadialSpread;
      return u
        .multiplyScalar(Math.cos(angle) * radius)
        .addScaledVector(v, Math.sin(angle) * radius)
        .addScaledVector(axis, gaussian() * q.orbitThickness);
    };
    const shellPoint = () => {
      const direction = randomUnit();
      const distance = q.innerRadius + (q.outerRadius - q.innerRadius) * random();
      const home = direction.multiplyScalar(distance);
      home.y *= q.flatten;
      return home;
    };

    for (let i = 0; i < n; i += 1) {
      const home = q.distribution === 'orbit' ? orbitPoint() : shellPoint();
      home.toArray(this.home, i * 3);
      const normal = randomUnit();
      const spinAxis = randomUnit();
      const speed = q.minSpinSpeed + (q.maxSpinSpeed - q.minSpinSpeed) * random();
      for (let v = 0; v < 4; v += 1) {
        const vertex = i * 4 + v;
        home.toArray(positions, vertex * 3);
        normal.toArray(normals, vertex * 3);
        spinAxis.toArray(spins, vertex * 4);
        spins[vertex * 4 + 3] = speed;
      }
      corners.set(quad, i * 8);
      indices.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('flakeNormal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('flakeSpin', new THREE.BufferAttribute(spins, 4));
    geometry.setAttribute('corner', new THREE.BufferAttribute(corners, 2));
    this.offsetAttribute = new THREE.BufferAttribute(new Float32Array(n * 12), 3).setUsage(THREE.DynamicDrawUsage);
    this.excitationAttribute = new THREE.BufferAttribute(new Float32Array(n * 4), 1).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('dustOffset', this.offsetAttribute);
    geometry.setAttribute('dustExcitation', this.excitationAttribute);
    geometry.setIndex(indices);

    // 本体と光る層で共有する uniform（同じオブジェクトを参照するので、値の更新は両方に効く）
    const shared = {
      ...mist,
      uTime: { value: 0 },
      // 真上からの光
      uLightDirection: { value: new THREE.Vector3(0, 1, 0) },
      uSharpness: { value: q.glintSharpness },
      uGlowColor: { value: new THREE.Color(q.glowColor) },
    };
    const material = new THREE.ShaderMaterial({
      uniforms: {
        ...shared,
        uExtent: { value: Math.max(q.speckSize, q.coreSize) },
        uSpeckSize: { value: q.speckSize },
        uCoreSize: { value: q.coreSize },
        uSpeckColor: { value: new THREE.Color(q.speckColor) },
        uSpeckAlpha: { value: q.speckAlpha },
      },
      vertexShader: DUST_VERTEX,
      fragmentShader: DUST_FRAGMENT,
      transparent: true,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(geometry, material);
    this.mesh.name = 'dust';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;

    // 光る層では、手前の Ribbon・Orb に遮られる（深度テストあり）。光どうしは足し合わせる
    this.bloomMesh = new THREE.Mesh(
      geometry,
      new THREE.ShaderMaterial({
        uniforms: {
          ...shared,
          uExtent: { value: q.bloomSize },
          uBloomSize: { value: q.bloomSize },
          uBloomStrength: { value: q.bloomStrength },
        },
        vertexShader: DUST_VERTEX,
        fragmentShader: DUST_BLOOM_FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      }),
    );
    this.bloomMesh.name = 'dust-bloom';
    this.bloomMesh.frustumCulled = false;
  }

  /** time: 回転用の秒、delta: 前のフレームからの実時間の秒 */
  update(time: number, delta: number, flock: Flock | null) {
    const q = DUST_PARAMS;
    const n = this.count;
    const excitation = this.excitation;
    const offset = this.offset;
    const velocity = this.offsetVelocity;
    const home = this.home;
    const decay = Math.exp(-delta / q.wakeDecaySec);
    const damping = Math.exp(-q.pushDamping * delta);
    for (let i = 0; i < n * 3; i += 1) velocity[i] *= damping;
    for (let i = 0; i < n; i += 1) excitation[i] *= decay;

    // B. Ribbon の頭が近くを通った小片を光らせ、泳ぐ向きへ押し流す（元の位置には戻さない）
    if (flock && delta > 0) {
      const heads = flock.headPositions;
      const headVelocities = flock.headVelocities;
      // 導入中はシミュレーション時間が速いので、実時間あたりの速度に直す
      const timeScale = flock.timeScale;
      const radius = q.wakeRadius;
      const radiusSquared = radius * radius;
      for (let b = 0; b < flock.count; b += 1) {
        const hx = heads[b * 3];
        const hy = heads[b * 3 + 1];
        const hz = heads[b * 3 + 2];
        for (let i = 0; i < n; i += 1) {
          const i3 = i * 3;
          const dx = home[i3] + offset[i3] - hx;
          const dy = home[i3 + 1] + offset[i3 + 1] - hy;
          const dz = home[i3 + 2] + offset[i3 + 2] - hz;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 >= radiusSquared) continue;
          const falloff = 1 - Math.sqrt(d2) / radius;
          excitation[i] = Math.max(excitation[i], falloff * falloff * q.wakeStrength);
          const push = q.pushStrength * falloff * timeScale * delta;
          velocity[i3] += headVelocities[b * 3] * push;
          velocity[i3 + 1] += headVelocities[b * 3 + 1] * push;
          velocity[i3 + 2] += headVelocities[b * 3 + 2] * push;
        }
      }
    }

    const offsetArray = this.offsetAttribute.array as Float32Array;
    const excitationArray = this.excitationAttribute.array as Float32Array;
    for (let i = 0; i < n; i += 1) {
      const i3 = i * 3;
      for (let c = 0; c < 3; c += 1) offset[i3 + c] += velocity[i3 + c] * delta;
      // Orb の中へ押し込まれたら、表面の外まで押し戻し、内向きの動きを消す
      const px = home[i3] + offset[i3];
      const py = home[i3 + 1] + offset[i3 + 1];
      const pz = home[i3 + 2] + offset[i3 + 2];
      const r = Math.hypot(px, py, pz);
      if (r < q.minRadius && r > 1e-6) {
        const nx = px / r;
        const ny = py / r;
        const nz = pz / r;
        const push = q.minRadius - r;
        offset[i3] += nx * push;
        offset[i3 + 1] += ny * push;
        offset[i3 + 2] += nz * push;
        const inward = Math.min(velocity[i3] * nx + velocity[i3 + 1] * ny + velocity[i3 + 2] * nz, 0);
        velocity[i3] -= nx * inward;
        velocity[i3 + 1] -= ny * inward;
        velocity[i3 + 2] -= nz * inward;
      }
      for (let v = 0; v < 4; v += 1) {
        const o = (i * 4 + v) * 3;
        offsetArray[o] = offset[i3];
        offsetArray[o + 1] = offset[i3 + 1];
        offsetArray[o + 2] = offset[i3 + 2];
        excitationArray[i * 4 + v] = excitation[i];
      }
    }
    this.offsetAttribute.needsUpdate = true;
    this.excitationAttribute.needsUpdate = true;
    this.mesh.material.uniforms.uTime.value = time;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.bloomMesh.material.dispose();
  }
}
