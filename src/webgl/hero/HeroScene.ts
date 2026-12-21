import * as THREE from 'three';
import type { StageSize, StageView } from '../core/Stage.ts';
import type { DevParams } from '../debug/dev-params.ts';
import type { IntroDebugOverlay } from '../debug/intro-debug.ts';
import { disposeObjectTree } from '../core/dispose.ts';
import { followFactor } from '../core/frame-clock.ts';
import { Bloom } from './bloom.ts';
import { Constellation } from './constellation.ts';
import { Dust } from './dust.ts';
import { type BackgroundColors, makeBackgroundTexture, makeMistUniforms, type MistUniforms } from './background.ts';
import { Flock } from './flock/Flock.ts';
import { resolveIntroControls } from './flock/intro-path.ts';
import { FLOCK_PARAMS } from './flock/params.ts';
import { FlockRibbons, makeRibbonBloomMaterial, makeRibbonMaterial } from './flock/Ribbons.ts';
import { MEDIA } from '../../lib/breakpoints.ts';
import { CAMERA_SHAKE_PHONE_SCALE, cameraShakeEndSec, cameraShakeOffset } from './camera-shake.ts';
import { IntroGlowPlane } from './intro-glow-plane.ts';
import { LogoPlane } from './logo-plane.ts';
import { applyHeroLayout, CAMERA_DISTANCE, computeHeroLayout, desktopStillRect, type HeroLayout, type StillRect } from './layout.ts';
import { Orb } from './orb/Orb.ts';
import { RefractionPass } from './orb/RefractionPass.ts';

/**
 * 群れが画面を最も覆う時点（導入の曲線の上で、画面の上へ抜ける点までの進み具合に対する割合）。
 * 節目 crossing-peak として知らせる（音声のフェーズで SE を合わせるのに使う）。
 * 1440×900 で、群れの重心が画面の中央あたりを通るときに当たる
 */
const INTRO_PEAK_RATIO = 0.75;

/** 導入の節目。HeroScene が知らせる */
export type HeroIntroMilestone = 'logo-revealed' | 'crossing-start' | 'crossing-peak' | 'crossing-exit' | 'orbit';

/**
 * ポインターへの追従の速さ（1/秒）。目標との差が 1 秒あたり exp(-速さ) 倍に縮む。フレームレートに依存しない
 */
const POINTER_TILT_FOLLOW_RATE = 1.8;
const POINTER_SHIFT_FOLLOW_RATE = 1.5;
/** ポインターが画面の端にあるときの、root の傾き（ラジアン）とずれ（m） */
const POINTER_TILT = { x: 0.08, y: 0.13 };
const POINTER_SHIFT = { x: 0.1, y: 0.06 };

export interface HeroSceneOptions {
  renderer: THREE.WebGLRenderer;
  colors: BackgroundColors;
  /** loadOrbMatcap() で読み込んだもの（失敗したら null） */
  matcap: THREE.Texture | null;
  devParams: DevParams;
  /** 導入のロゴの場面の、DOM のロゴの入れ物（[data-hero-stage-logo]）。導入の間、ロゴを WebGL で描く（logo-plane.ts） */
  logoElement?: HTMLElement | null;
  /**
   * 背景の静止画（HomeBackdrop.astro の .backdrop__still--default）。CSS で決まったこの位置と大きさを測り、Orb を同じところに描く。
   * ないときはデスクトップの構図にする
   */
  stillElement?: HTMLElement | null;
  /** 導入の節目を知らせる */
  onIntroMilestone?: (milestone: HeroIntroMilestone) => void;
}

/**
 * ヒーローのシーン。各要素の更新と、描く順番を受け持つ。
 * 描く順番: 屈折の RT → main（画面へ直接。MSAA を保つ）→ Bloom（加算で重ねる）→ Constellation（重ねる）
 * → 画面下部のグラデーション（導入のロゴの場面、intro-glow-plane.ts。main の深度で Orb と群れを避ける）
 * → 導入のロゴ（logo-plane.ts。main の深度で、手前を横切る群れには隠される）。
 * 屈折の RT の中では、背景 → グラデーション → ほかのすべて の順に描く。
 * godray は WebGL では描かない（Hero.astro の CSS の画像を、canvas の上に加算で重ねる）。
 */
export class HeroScene implements StageView {
  private readonly scene = new THREE.Scene();
  /**
   * 導入のロゴだけを入れるシーン。画面下部のグラデーションの後に重ねる。
   * main に入れると、グラデーション（深度を書かないものの上に重なる）の奥になり、高さの低い画面でロゴが薄く見えたため
   */
  private readonly logoScene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  /** Orb を中心にした座標。ポインターで傾ける */
  private readonly root = new THREE.Group();
  private readonly background: THREE.Texture;
  /** 描画バッファの大きさ（画素）。Mist が gl_FragCoord を 0..1 にするのに使う */
  private readonly drawingBufferSize = new THREE.Vector2(1, 1);
  private readonly refraction: RefractionPass;
  private readonly orb: Orb;
  private readonly ribbonMaterial: THREE.ShaderMaterial;
  /** 光る層で、奥の光を隠すための Ribbon（本体とジオメトリ・uniform を共有） */
  private ribbonBloomMesh: THREE.Mesh | null = null;
  private readonly dust: Dust;
  private readonly bloom: Bloom;
  private readonly constellation: Constellation;
  private readonly logo: LogoPlane | null;
  /** 導入のロゴの場面の、画面下部のグラデーション。見え方は大きなロゴに従う */
  private readonly glow: IntroGlowPlane | null;
  private readonly devParams: DevParams;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly stillElement: HTMLElement | null;
  readonly mist: MistUniforms;

  /** 群れは最初の resize で作る（導入の曲線の始点と終点が、画面の大きさで決まるため） */
  private flock: Flock | null = null;
  private ribbons: FlockRibbons | null = null;
  private layout: HeroLayout | null = null;
  private size = { width: 0, height: 0 };
  /** 群れを横切らせるよう頼まれたか */
  private introRequested = false;
  /** まだ知らせていない導入の節目 */
  private readonly pendingMilestones = new Set<HeroIntroMilestone>(['crossing-start', 'crossing-peak', 'crossing-exit', 'orbit']);
  private readonly onIntroMilestone?: (milestone: HeroIntroMilestone) => void;
  private time = 0;
  /** カメラを揺らし始めた時刻（動き始めてからの秒）。null なら揺らさない */
  private shakeStartedAt: number | null = null;
  /** 振動の強さの倍率（揺らし始めるときに、画面の大きさで決める） */
  private shakeScale = 1;
  private readonly shakeOffset = { x: 0, y: 0, pan: 0, tilt: 0 };

  /** ポインターの位置（画面の中央が 0、端が ±1。上が +） */
  private readonly pointerTarget = new THREE.Vector2();

  private introDebug: IntroDebugOverlay | null = null;
  private disposed = false;

  constructor(options: HeroSceneOptions) {
    this.devParams = options.devParams;
    this.renderer = options.renderer;
    this.stillElement = options.stillElement ?? null;
    this.background = makeBackgroundTexture(options.colors);
    this.scene.background = this.background;
    this.mist = makeMistUniforms(this.background, this.drawingBufferSize);
    this.camera.position.set(0, 0, CAMERA_DISTANCE);
    this.scene.add(this.root);

    this.refraction = new RefractionPass(options.devParams);
    this.orb = new Orb(
      {
        candidateTexture: this.refraction.candidate.texture,
        candidateDepth: this.refraction.candidate.depthTexture!,
        orbDepth: this.refraction.orbDepth.depthTexture!,
        resolution: this.drawingBufferSize,
        targetResolution: this.refraction.targetResolution,
        mist: this.mist,
      },
      this.camera,
      {
        matcap: options.matcap,
        detail: options.devParams.orbDetail,
        ior: options.devParams.orbIor,
        blurRadius: options.devParams.orbBlur,
      },
    );
    this.root.add(this.orb.mesh);
    this.refraction.setOrb(this.orb);
    this.ribbonMaterial = makeRibbonMaterial(this.mist);

    this.bloom = new Bloom(options.renderer);
    this.bloom.addWorld(this.orb.bloomOccluder);
    this.dust = new Dust(this.mist);
    this.root.add(this.dust.mesh);
    this.bloom.addRootLocal(this.dust.bloomMesh);
    this.constellation = new Constellation(options.renderer, this.mist);
    // ロゴは root に入れない（ポインターで傾けず、DOM のロゴの位置に合わせる）
    this.logo = options.logoElement
      ? new LogoPlane(options.logoElement, {
          onRevealed: () => options.onIntroMilestone?.('logo-revealed'),
          revealDurationMs: options.devParams.logoRevealMs,
        })
      : null;
    if (this.logo) this.logoScene.add(this.logo.mesh);
    // グラデーションも root に入れない（画面に対して固定）
    this.glow = options.logoElement ? new IntroGlowPlane(options.logoElement) : null;
    if (this.glow) this.scene.add(this.glow.refractionMesh);

    this.onIntroMilestone = options.onIntroMilestone;
    if (import.meta.env.DEV && options.devParams.introDebug) {
      void import('../debug/intro-debug.ts').then(({ IntroDebugOverlay }) => {
        if (this.disposed) return;
        this.introDebug = new IntroDebugOverlay(FLOCK_PARAMS.shellRadius);
        this.introDebug.setPath(this.flock?.introDebugInfo ?? null);
        window.addEventListener('keydown', this.handleIntroDebugKey);
      });
    }
  }

  /** 群れを横切らせる（導入の流れ、hero-intro.ts から）。何度呼んでもよい */
  startIntro() {
    this.introRequested = true;
    this.flock?.startIntro();
  }

  /** ポインターの位置（画面の中央が 0、端が ±1。上が +） */
  setPointer(x: number, y: number) {
    this.pointerTarget.set(x, y);
  }

  resetPointer() {
    this.pointerTarget.set(0, 0);
  }

  resize(size: StageSize) {
    const { width, height } = size;
    const sizeChanged = width !== this.size.width || height !== this.size.height;
    this.size = { width, height };
    this.layout = computeHeroLayout(width, height, this.measureStill(width, height));
    applyHeroLayout(this.camera, this.layout, width, height);
    this.drawingBufferSize.set(Math.round(width * size.pixelRatio), Math.round(height * size.pixelRatio));
    this.orb.setPixelRatio(this.drawingBufferSize.x / width);
    this.logo?.setPixelRatio(this.drawingBufferSize.x / width);
    this.glow?.setViewport(width, height);
    this.refraction.setSize(width, height);
    // Bloom と Constellation の RenderTarget も、DPR によらず CSS のピクセルを基準にする（もともとぼけている）
    this.bloom.setSize(width, height);
    this.constellation.setSize(width, height);
    this.constellation.rebuild(this.camera);
    // 横切り始める前なら、新しい画面の大きさで導入の曲線を作り直す
    if (!this.flock || (sizeChanged && !this.flock.moving)) this.resetFlock();
  }

  /**
   * 静止画の位置と大きさを測る（canvas の左上から、CSS のピクセル）。
   * 静止画は導入の間 visibility: hidden になるが、レイアウトは保たれるので測れる。canvas の大きさが変われば
   * Stage の ResizeObserver から resize が呼ばれる（縦横の向きを変えたときを含む）。
   * canvas の大きさが画面と違うとき（Stage.capturePng）や、静止画が見えない（display: none）ときはデスクトップの構図にする
   */
  private measureStill(width: number, height: number): StillRect {
    const element = this.stillElement;
    const canvas = this.renderer.domElement;
    if (!element || !element.isConnected) return desktopStillRect(width, height);
    const canvasRect = canvas.getBoundingClientRect();
    const rect = element.getBoundingClientRect();
    if (rect.width <= 0 || Math.abs(canvasRect.width - width) > 1 || Math.abs(canvasRect.height - height) > 1) {
      return desktopStillRect(width, height);
    }
    return {
      centerX: rect.left + rect.width / 2 - canvasRect.left,
      centerY: rect.top + rect.height / 2 - canvasRect.top,
      size: rect.width,
    };
  }

  update(time: number, delta: number) {
    this.time = time;
    const flock = this.flock;

    // 導入の間（群れが手前を横切る間）は、ポインターの影響を弱める。
    // root の原点は Orb なので、カメラに近い群れは少し傾けただけでも大きく振られるため
    const pointerInfluence = 1 - (flock?.introAmount ?? 0);
    const pointerX = this.pointerTarget.x * pointerInfluence;
    const pointerY = this.pointerTarget.y * pointerInfluence;
    const tiltFollow = followFactor(POINTER_TILT_FOLLOW_RATE, delta);
    const shiftFollow = followFactor(POINTER_SHIFT_FOLLOW_RATE, delta);
    const root = this.root;
    root.rotation.y += (pointerX * POINTER_TILT.y - root.rotation.y) * tiltFollow;
    root.rotation.x += (-pointerY * POINTER_TILT.x - root.rotation.x) * tiltFollow;
    root.position.x += (pointerX * POINTER_SHIFT.x - root.position.x) * shiftFollow;
    root.position.y += (pointerY * POINTER_SHIFT.y - root.position.y) * shiftFollow;

    flock?.advance(delta);
    if (flock) this.notifyIntroMilestones(flock);
    this.applyCameraShake(time);
    this.ribbons?.update();
    this.dust.update(time, delta, flock);

    this.scene.updateMatrixWorld();
    this.camera.updateMatrixWorld();
    this.orb.update(time, this.camera);
    this.logo?.update(this.layout);
    this.glow?.update(this.logo);
    this.introDebug?.update(this.root, this.camera, flock, this.size.width, this.size.height);
  }

  render(renderer: THREE.WebGLRenderer) {
    // ロゴは別のシーン（logoScene）にあるので、屈折のパスには映らない（Orb より手前にあり、屈折で映るものではない）
    this.refraction.render(renderer, this.scene, this.camera, this.drawingBufferSize, this.mist);
    renderer.setRenderTarget(null);
    // グラデーションは、本番のパスでは Constellation の後に重ねる（下）
    const glowVisible = this.glow?.refractionMesh.visible ?? false;
    if (this.glow) this.glow.refractionMesh.visible = false;
    renderer.render(this.scene, this.camera);
    if (this.glow) this.glow.refractionMesh.visible = glowVisible;
    // 光る部分（Dust）の Bloom を重ねる。Orb の奥の屈折には付けない
    this.bloom.render(renderer, this.camera, this.root);
    // 周辺の点と線は、main の後にだけ重ねる（屈折のパスには映さない）
    this.constellation.render(renderer, this.camera, this.root, this.time);
    // 画面下部のグラデーションを Constellation より手前に重ねる（本番のパスの深度で、Orb と群れの画素は避ける）
    this.glow?.renderOverlay(renderer, this.camera);
    // ロゴをグラデーションの後に重ねる。main の深度で深度テストをするので、ロゴより手前を横切る群れには隠され、
    // 奥の Orb と周回する群れの上には重なる。深度を書かない Dust と Bloom は、ロゴと重なる画素ではロゴの奥になる
    this.renderLogo(renderer);
    this.introDebug?.render(renderer, this.camera);
  }

  private renderLogo(renderer: THREE.WebGLRenderer) {
    if (!this.logo?.mesh.visible) return;
    const previousAutoClear = renderer.autoClear;
    try {
      renderer.autoClear = false;
      renderer.render(this.logoScene, this.camera);
    } finally {
      renderer.autoClear = previousAutoClear;
    }
  }

  compile(renderer: THREE.WebGLRenderer) {
    // 見えていないものはコンパイルされないので、ロゴとグラデーションも一時的に見せてコンパイルする
    const logoVisible = this.logo?.mesh.visible ?? false;
    const glowVisible = this.glow?.refractionMesh.visible ?? false;
    if (this.logo) this.logo.mesh.visible = true;
    if (this.glow) this.glow.refractionMesh.visible = true;
    renderer.compile(this.scene, this.camera);
    renderer.compile(this.logoScene, this.camera);
    if (this.logo) this.logo.mesh.visible = logoVisible;
    if (this.glow) this.glow.refractionMesh.visible = glowVisible;
    this.glow?.compile(renderer, this.camera);
    this.refraction.compile(renderer, this.camera);
    this.bloom.compile(renderer, this.camera);
    this.constellation.compile(renderer, this.camera);
  }

  dispose() {
    this.disposed = true;
    window.removeEventListener('keydown', this.handleIntroDebugKey);
    this.introDebug?.dispose();
    this.introDebug = null;
    this.ribbons?.dispose();
    (this.ribbonBloomMesh?.material as THREE.Material | undefined)?.dispose();
    this.dust.dispose();
    this.bloom.dispose();
    this.constellation.dispose();
    this.logo?.dispose();
    this.glow?.dispose();
    this.orb.dispose();
    this.refraction.dispose();
    disposeObjectTree(this.scene);
    this.ribbonMaterial.dispose();
    this.background.dispose();
  }

  /** 導入の進み具合から、節目を1回ずつ知らせる */
  private notifyIntroMilestones(flock: Flock) {
    const pending = this.pendingMilestones;
    if (pending.size === 0 || !this.introRequested || !flock.moving) return;
    const progress = flock.introProgress;
    const notify = (milestone: HeroIntroMilestone, reached: boolean) => {
      if (!reached || !pending.has(milestone)) return;
      pending.delete(milestone);
      this.onIntroMilestone?.(milestone);
    };
    if (pending.has('crossing-start')) {
      // ロゴの場面から群れが横切るときだけ、カメラを揺らす（飛ばして文字が出ているときは揺らさない）
      if (document.documentElement.dataset.intro === 'crossing') {
        this.shakeStartedAt = this.time;
        // スマートフォン（幅 560px 以下）では強く揺らす
        const phone = window.matchMedia(MEDIA.phone).matches;
        this.shakeScale = (this.devParams.cameraShake ?? 1) * (phone ? CAMERA_SHAKE_PHONE_SCALE : 1);
      }
    }
    notify('crossing-start', true);
    notify('crossing-peak', progress >= flock.introExitProgress * INTRO_PEAK_RATIO);
    // 群れの先頭が画面の上へ抜けた（導入の曲線の exit の点まで進んだ）
    notify('crossing-exit', progress >= flock.introExitProgress);
    notify('orbit', flock.introAmount === 0);
  }

  /** 群れが手前を横切るときの、カメラの小さな振動（camera-shake.ts）。揺らし終えたら元の位置に戻す */
  private applyCameraShake(time: number) {
    if (this.shakeStartedAt === null) return;
    const elapsed = time - this.shakeStartedAt;
    const offset = cameraShakeOffset(elapsed, this.shakeScale, undefined, this.shakeOffset);
    this.camera.position.set(offset.x, offset.y, CAMERA_DISTANCE);
    this.camera.rotation.set(offset.tilt, offset.pan, 0);
    // 揺らす時間が過ぎたら終える（ずれが 0 になっただけでは終えない。揺らし始めた瞬間も 0 なので）
    if (elapsed > cameraShakeEndSec()) this.shakeStartedAt = null;
  }

  /** 群れを作り直す（導入があれば、曲線の手前の端から） */
  private resetFlock() {
    const layout = this.layout;
    if (!layout) return;
    const introControls = this.devParams.intro
      ? resolveIntroControls(layout, this.size.width, this.size.height)
      : null;
    this.flock = new Flock({ introControls });
    if (this.ribbons) {
      this.ribbons.setFlock(this.flock);
    } else {
      this.ribbons = new FlockRibbons(this.flock, this.ribbonMaterial);
      this.root.add(this.ribbons.mesh);
      // 光る層にも同じ形の Ribbon を入れる（今は黒で、奥の Dust の光を隠す）
      this.ribbonBloomMesh = new THREE.Mesh(this.ribbons.mesh.geometry, makeRibbonBloomMaterial(this.ribbonMaterial));
      this.ribbonBloomMesh.frustumCulled = false;
      this.bloom.addRootLocal(this.ribbonBloomMesh);
    }
    this.introDebug?.setPath(this.flock.introDebugInfo);
    if (this.introRequested) this.flock.startIntro();
  }

  /** 開発用: R キーで導入を最初からやり直す（introDebug=1 のときだけ） */
  private readonly handleIntroDebugKey = (event: KeyboardEvent) => {
    if (event.key !== 'r' && event.key !== 'R') return;
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat) return;
    this.resetFlock();
  };
}
