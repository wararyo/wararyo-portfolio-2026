import * as THREE from 'three';

/*
 * Bloom: 光る部分だけを別の小さな RenderTarget（光る層）に描き、ぼかして画面へ加算で重ねる。
 *
 * - 光る層には、光るもの（Dust など）を発光色で、遮るもの（Ribbon・Orb）を黒で描く。
 *   同じ深度で前後関係が決まるので、手前の Ribbon や Orb の後ろの光は隠れる
 *   （Orb の奥の屈折には Bloom を付けない）。
 * - ぼかしは Dual Filtering（縮小しながら 5 タップ、拡大しながら 8 タップ）。拡大の各段で
 *   その段の縮小結果を足すので、小さいぼけと大きいぼけが重なった Bloom らしい広がりになる。
 * - 本番のパスは今までどおり画面へ直接描く（MSAA を保つ）。Bloom はその後に重ねるだけ。
 * - 光る層の解像度は CSS のピクセル × scale（DPR によらない）。
 */
export const BLOOM_PARAMS = {
  /** 光る層の解像度（CSS のピクセル比） */
  scale: 0.5,
  /** 縮小の段の数（多いほど大きく広がる） */
  levels: 5,
  /** 画面へ重ねる強さ */
  intensity: 0.05,
  /** 拡大のときに、下の段のぼけをどれだけ足すか（大きいほど遠くまで広がる） */
  spread: 2.0,
};

const QUAD_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = position.xy * 0.5 + 0.5;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

// Dual Filtering の縮小: 中心 ×4 と、斜め4方向（半ピクセルずらし）の平均
const DOWNSAMPLE_FRAGMENT = /* glsl */ `
  uniform sampler2D uSource;
  uniform vec2 uHalfPixel;
  varying vec2 vUv;
  void main() {
    vec3 sum = texture2D(uSource, vUv).rgb * 4.0;
    sum += texture2D(uSource, vUv - uHalfPixel).rgb;
    sum += texture2D(uSource, vUv + uHalfPixel).rgb;
    sum += texture2D(uSource, vUv + vec2(uHalfPixel.x, -uHalfPixel.y)).rgb;
    sum += texture2D(uSource, vUv - vec2(uHalfPixel.x, -uHalfPixel.y)).rgb;
    gl_FragColor = vec4(sum / 8.0, 1.0);
  }
`;

// Dual Filtering の拡大（テントフィルター）に、同じ段の縮小結果を足す
const UPSAMPLE_FRAGMENT = /* glsl */ `
  uniform sampler2D uSource;
  uniform sampler2D uSameLevel;
  uniform vec2 uHalfPixel;
  uniform float uSpread;
  varying vec2 vUv;
  void main() {
    vec2 h = uHalfPixel;
    vec3 sum = texture2D(uSource, vUv + vec2(-h.x * 2.0, 0.0)).rgb;
    sum += texture2D(uSource, vUv + vec2(-h.x, h.y)).rgb * 2.0;
    sum += texture2D(uSource, vUv + vec2(0.0, h.y * 2.0)).rgb;
    sum += texture2D(uSource, vUv + vec2(h.x, h.y)).rgb * 2.0;
    sum += texture2D(uSource, vUv + vec2(h.x * 2.0, 0.0)).rgb;
    sum += texture2D(uSource, vUv + vec2(h.x, -h.y)).rgb * 2.0;
    sum += texture2D(uSource, vUv + vec2(0.0, -h.y * 2.0)).rgb;
    sum += texture2D(uSource, vUv + vec2(-h.x, -h.y)).rgb * 2.0;
    gl_FragColor = vec4(texture2D(uSameLevel, vUv).rgb + sum / 12.0 * uSpread, 1.0);
  }
`;

const COMPOSITE_FRAGMENT = /* glsl */ `
  uniform sampler2D uSource;
  uniform vec2 uHalfPixel;
  uniform float uIntensity;
  varying vec2 vUv;
  void main() {
    vec2 h = uHalfPixel;
    vec3 sum = texture2D(uSource, vUv + vec2(-h.x * 2.0, 0.0)).rgb;
    sum += texture2D(uSource, vUv + vec2(-h.x, h.y)).rgb * 2.0;
    sum += texture2D(uSource, vUv + vec2(0.0, h.y * 2.0)).rgb;
    sum += texture2D(uSource, vUv + vec2(h.x, h.y)).rgb * 2.0;
    sum += texture2D(uSource, vUv + vec2(h.x * 2.0, 0.0)).rgb;
    sum += texture2D(uSource, vUv + vec2(h.x, -h.y)).rgb * 2.0;
    sum += texture2D(uSource, vUv + vec2(0.0, -h.y * 2.0)).rgb;
    sum += texture2D(uSource, vUv + vec2(-h.x, -h.y)).rgb * 2.0;
    gl_FragColor = vec4(sum / 12.0 * uIntensity, 1.0);
    #include <colorspace_fragment>
  }
`;

export class Bloom {
  /** 光る層のシーン。root のローカル座標のもの（Dust・Ribbon）は rootGroup に入れる */
  private readonly layerScene = new THREE.Scene();
  private readonly rootGroup = new THREE.Group();
  private readonly layerTarget: THREE.WebGLRenderTarget;
  private readonly downTargets: THREE.WebGLRenderTarget[] = [];
  private readonly upTargets: THREE.WebGLRenderTarget[] = [];
  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.Camera();
  private readonly quad: THREE.Mesh;
  private readonly downMaterial: THREE.ShaderMaterial;
  private readonly upMaterial: THREE.ShaderMaterial;
  private readonly compositeMaterial: THREE.ShaderMaterial;
  private readonly clearColor = new THREE.Color();

  constructor(renderer: THREE.WebGLRenderer) {
    const halfFloat = renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float');
    const makeTarget = (depthBuffer: boolean) => {
      const target = new THREE.WebGLRenderTarget(1, 1, {
        type: halfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer,
        stencilBuffer: false,
        generateMipmaps: false,
      });
      target.texture.name = 'bloom';
      return target;
    };
    this.layerTarget = makeTarget(true);
    for (let i = 0; i < BLOOM_PARAMS.levels; i += 1) {
      this.downTargets.push(makeTarget(false));
      if (i < BLOOM_PARAMS.levels - 1) this.upTargets.push(makeTarget(false));
    }

    const quadMaterial = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
      new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD_VERTEX, fragmentShader, depthTest: false, depthWrite: false });
    this.downMaterial = quadMaterial(DOWNSAMPLE_FRAGMENT, {
      uSource: { value: null },
      uHalfPixel: { value: new THREE.Vector2() },
    });
    this.upMaterial = quadMaterial(UPSAMPLE_FRAGMENT, {
      uSource: { value: null },
      uSameLevel: { value: null },
      uHalfPixel: { value: new THREE.Vector2() },
      uSpread: { value: BLOOM_PARAMS.spread },
    });
    this.compositeMaterial = quadMaterial(COMPOSITE_FRAGMENT, {
      uSource: { value: null },
      uHalfPixel: { value: new THREE.Vector2() },
      uIntensity: { value: BLOOM_PARAMS.intensity },
    });
    // 画面へは加算で重ねる
    this.compositeMaterial.transparent = true;
    this.compositeMaterial.blending = THREE.CustomBlending;
    this.compositeMaterial.blendSrc = THREE.OneFactor;
    this.compositeMaterial.blendDst = THREE.OneFactor;
    this.compositeMaterial.blendSrcAlpha = THREE.ZeroFactor;
    this.compositeMaterial.blendDstAlpha = THREE.OneFactor;

    // 画面全体を覆う三角形1枚
    const triangle = new THREE.BufferGeometry();
    triangle.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.quad = new THREE.Mesh(triangle, this.downMaterial);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);

    this.rootGroup.matrixAutoUpdate = false;
    this.layerScene.add(this.rootGroup);
  }

  /** root のローカル座標で置くもの（Dust・Ribbon）を光る層へ入れる */
  addRootLocal(object: THREE.Object3D) {
    this.rootGroup.add(object);
  }

  /** ワールド座標の行列を自分で持つもの（Orb の遮り用）を光る層へ入れる */
  addWorld(object: THREE.Object3D) {
    this.layerScene.add(object);
  }

  remove(object: THREE.Object3D) {
    object.removeFromParent();
  }

  /** width, height は CSS のピクセル */
  setSize(width: number, height: number) {
    let w = Math.max(1, Math.floor(width * BLOOM_PARAMS.scale));
    let h = Math.max(1, Math.floor(height * BLOOM_PARAMS.scale));
    this.layerTarget.setSize(w, h);
    for (let i = 0; i < this.downTargets.length; i += 1) {
      w = Math.max(1, Math.floor(w / 2));
      h = Math.max(1, Math.floor(h / 2));
      this.downTargets[i].setSize(w, h);
      if (i > 0) this.upTargets[i - 1].setSize(this.downTargets[i - 1].width, this.downTargets[i - 1].height);
    }
  }

  compile(renderer: THREE.WebGLRenderer, camera: THREE.Camera) {
    renderer.compile(this.layerScene, camera);
    for (const material of [this.downMaterial, this.upMaterial, this.compositeMaterial]) {
      this.quad.material = material;
      renderer.compile(this.quadScene, this.quadCamera);
    }
  }

  /** 本番のパスの後に呼ぶ。光る層を描いてぼかし、画面へ加算で重ねる */
  render(renderer: THREE.WebGLRenderer, camera: THREE.Camera, root: THREE.Object3D) {
    this.rootGroup.matrix.copy(root.matrixWorld);
    this.rootGroup.matrixWorldNeedsUpdate = true;

    const previousTarget = renderer.getRenderTarget();
    const previousAutoClear = renderer.autoClear;
    const previousClearAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this.clearColor);
    try {
      renderer.autoClear = false;
      // 1. 光る層
      renderer.setRenderTarget(this.layerTarget);
      renderer.setClearColor(0x000000, 1);
      renderer.clear(true, true, false);
      renderer.render(this.layerScene, camera);

      // 2. 縮小
      let source: THREE.WebGLRenderTarget = this.layerTarget;
      this.quad.material = this.downMaterial;
      for (const target of this.downTargets) {
        this.downMaterial.uniforms.uSource.value = source.texture;
        this.downMaterial.uniforms.uHalfPixel.value.set(0.5 / source.width, 0.5 / source.height);
        renderer.setRenderTarget(target);
        renderer.render(this.quadScene, this.quadCamera);
        source = target;
      }

      // 3. 拡大しながら、同じ段の縮小結果を足す
      this.quad.material = this.upMaterial;
      for (let i = this.upTargets.length - 1; i >= 0; i -= 1) {
        const target = this.upTargets[i];
        this.upMaterial.uniforms.uSource.value = source.texture;
        this.upMaterial.uniforms.uSameLevel.value = this.downTargets[i].texture;
        this.upMaterial.uniforms.uHalfPixel.value.set(0.5 / source.width, 0.5 / source.height);
        renderer.setRenderTarget(target);
        renderer.render(this.quadScene, this.quadCamera);
        source = target;
      }

      // 4. 画面へ加算で重ねる
      this.quad.material = this.compositeMaterial;
      this.compositeMaterial.uniforms.uSource.value = source.texture;
      this.compositeMaterial.uniforms.uHalfPixel.value.set(0.5 / source.width, 0.5 / source.height);
      renderer.setRenderTarget(previousTarget);
      renderer.render(this.quadScene, this.quadCamera);
    } finally {
      renderer.autoClear = previousAutoClear;
      renderer.setClearColor(this.clearColor, previousClearAlpha);
      renderer.setRenderTarget(previousTarget);
    }
  }

  dispose() {
    for (const target of [this.layerTarget, ...this.downTargets, ...this.upTargets]) target.dispose();
    for (const material of [this.downMaterial, this.upMaterial, this.compositeMaterial]) material.dispose();
    this.quad.geometry.dispose();
  }
}
