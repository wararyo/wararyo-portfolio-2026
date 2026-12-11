import * as THREE from 'three';
import { FrameClock } from './frame-clock.ts';
import type { GpuFrameTimer } from '../debug/gpu-timing.ts';
import { AdaptiveQuality, QualityFallbackError, type QualityLevelName } from './quality.ts';

/*
 * renderer とループを持つ層。シーンの中身は StageView として受け取る。
 * 今は1つの View（ヒーロー）だけを描く。renderer を Featured と共有するとき（実装計画3-2）は、
 * ここに複数の View と、それぞれの viewport・scissor を足す。
 */

/** 描く領域の大きさ（CSS のピクセル）と、描画バッファの画素の比 */
export interface StageSize {
  width: number;
  height: number;
  pixelRatio: number;
}

export interface StageView {
  /** 大きさが変わったとき。最初の描画の前にも1回呼ぶ */
  resize(size: StageSize): void;
  /** @param time 動き始めてからの秒（止めていた間は進まない） @param delta 前のフレームからの秒 */
  update(time: number, delta: number): void;
  render(renderer: THREE.WebGLRenderer): void;
  /** シェーダーをすべてコンパイルする（失敗の検出に使う） */
  compile(renderer: THREE.WebGLRenderer): void;
  dispose(): void;
}

/** 描画を止める理由。どれか1つでもあれば止める */
/** 止める理由。blurred はヒーローだけで使う（背景のぼかしが最大の間、scripts/backdrop-blur.ts） */
export type PauseReason = 'offscreen' | 'modal' | 'hidden' | 'blurred';

export interface StageOptions {
  canvas: HTMLCanvasElement;
  /** 起動の側で作った WebGL2 のコンテキスト（能力判定に使ったもの。context.ts の属性で作る） */
  context: WebGL2RenderingContext;
  createView: (renderer: THREE.WebGLRenderer) => StageView;
  /** 描画を続けられなくなったとき（例外、context lost）。Stage はすでに解放されている */
  onFatal: (error: unknown) => void;
  /** 止まっている理由が変わったとき */
  onPauseChange?: (reasons: ReadonlySet<PauseReason>) => void;
  /** 品質の段が変わったとき（最初の段でも1回呼ぶ） */
  onQualityChange?: (level: QualityLevelName) => void;
  /** 開発用: 品質の段を固定する */
  fixedQuality?: QualityLevelName;
  /** 開発用: 描画の GPU の時間を測る（?gpuTiming=1 のとき、start-* が debug/gpu-timing.ts から作って渡す） */
  gpuTimer?: GpuFrameTimer;
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  private readonly canvas: HTMLCanvasElement;
  private readonly view: StageView;
  private readonly options: StageOptions;
  private readonly clock = new FrameClock();
  private readonly pauseReasons = new Set<PauseReason>();
  private readonly resizeObserver: ResizeObserver;
  /** 品質の段（描画バッファの画素の比の上限）。遅ければ下げ、最低の段でも遅ければ静止画に戻す */
  private readonly quality: AdaptiveQuality;
  private time = 0;
  private frame = 0;
  private running = false;
  private disposed = false;
  private sizeDirty = true;

  private readonly handleContextLost = (event: Event) => {
    event.preventDefault();
    this.fail(new Error('WebGL context lost'));
  };

  constructor(options: StageOptions) {
    this.options = options;
    this.canvas = options.canvas;
    this.quality = new AdaptiveQuality({
      fixed: options.fixedQuality,
      onChange: (_maxPixelRatio, level) => {
        this.sizeDirty = true;
        options.onQualityChange?.(level);
      },
      onFallback: (fps) => this.fail(new QualityFallbackError(fps)),
      log: import.meta.env.DEV ? (message) => console.info(`[quality] ${message}`) : undefined,
    });
    options.onQualityChange?.(this.quality.level);
    this.renderer = new THREE.WebGLRenderer({ canvas: options.canvas, context: options.context, antialias: true });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // Blender の View Transform: Standard に合わせ、トーンマッピングしない
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.canvas.addEventListener('webglcontextlost', this.handleContextLost);
    this.resizeObserver = new ResizeObserver(() => {
      this.sizeDirty = true;
    });
    this.resizeObserver.observe(this.canvas);

    try {
      this.view = options.createView(this.renderer);
      this.applySize();
      this.validateShaders();
      // 初回の描画まで同期で行い、失敗したらここで例外にする（静止画のまま切り替えない）
      this.view.update(0, 0);
      this.view.render(this.renderer);
    } catch (error) {
      this.disposeResources();
      throw error;
    }
  }

  start() {
    if (this.disposed || this.running) return;
    this.running = true;
    this.requestFrame();
  }

  /** 理由ごとに止める・再開する */
  setPaused(reason: PauseReason, paused: boolean) {
    if (this.disposed) return;
    const had = this.pauseReasons.has(reason);
    if (had === paused) return;
    if (paused) this.pauseReasons.add(reason);
    else this.pauseReasons.delete(reason);
    this.options.onPauseChange?.(this.pauseReasons);
    if (this.pauseReasons.size > 0) {
      this.cancelFrame();
      // 止めていた間の時間を進めない
      this.clock.reset();
    } else {
      this.requestFrame();
    }
  }

  get paused() {
    return this.pauseReasons.size > 0;
  }

  /** 品質を測り始める（群れが横切り始めたとき。2回目からは何もしない） */
  startQualityMeasurement() {
    if (!this.disposed) this.quality.start(this.time);
  }

  /**
   * 開発用: 決まった大きさ（正方形、画素）の描画バッファで1回描き、PNG の data URL を返す。
   * 描く前に prepare を呼ぶ（姿勢を決めるなど）。描き終えたら、元の大きさに戻して描き直す。
   * Featured のレンダリング画像を書き出すのに使う（scripts/render-featured.ts）。
   */
  capturePng(size: number, prepare: () => void): string {
    if (this.disposed) throw new Error('Stage is disposed');
    const renderer = this.renderer;
    const previousPixelRatio = renderer.getPixelRatio();
    renderer.setPixelRatio(1);
    renderer.setSize(size, size, false);
    this.view.resize({ width: size, height: size, pixelRatio: 1 });
    prepare();
    this.view.render(renderer);
    // 同じタスクの中で読む（preserveDrawingBuffer なしでも、描いた直後は読める）
    const url = this.canvas.toDataURL('image/png');
    renderer.setPixelRatio(previousPixelRatio);
    this.applySize();
    this.view.render(renderer);
    return url;
  }

  dispose() {
    if (this.disposed) return;
    this.disposeResources();
  }

  private disposeResources() {
    this.disposed = true;
    this.options.gpuTimer?.dispose();
    this.running = false;
    this.cancelFrame();
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    try {
      // view は constructor の途中で失敗したときは未定義
      (this.view as StageView | undefined)?.dispose();
    } finally {
      this.renderer.dispose();
    }
  }

  private fail(error: unknown) {
    if (this.disposed) return;
    try {
      this.disposeResources();
    } catch (disposeError) {
      console.error(disposeError);
    }
    this.options.onFatal(error);
  }

  private requestFrame() {
    if (this.disposed || !this.running || this.frame || this.pauseReasons.size > 0) return;
    this.frame = requestAnimationFrame(this.animate);
  }

  private cancelFrame() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private readonly animate = (now: number) => {
    this.frame = 0;
    if (this.disposed || !this.running || this.pauseReasons.size > 0) return;
    try {
      const delta = this.clock.tick(now);
      this.time += delta;
      if (this.sizeDirty) this.applySize();
      this.view.update(this.time, delta);
      const gpuTimer = this.options.gpuTimer;
      if (gpuTimer) {
        gpuTimer.collect();
        gpuTimer.measure(() => this.view.render(this.renderer));
      } else {
        this.view.render(this.renderer);
      }
      // 遅すぎれば、ここで解放して静止画に戻す（onFatal）
      this.quality.sample(this.time, delta);
    } catch (error) {
      this.fail(error);
      return;
    }
    this.requestFrame();
  };

  private applySize() {
    this.sizeDirty = false;
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (!width || !height) return;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio);
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.view.resize({ width, height, pixelRatio });
  }

  /** シェーダーのコンパイルとリンクの失敗を、例外にする */
  private validateShaders() {
    const debug = this.renderer.debug;
    const previousCheck = debug.checkShaderErrors;
    const previousHandler = debug.onShaderError;
    let failed = false;
    debug.checkShaderErrors = true;
    debug.onShaderError = (gl, program, vertexShader, fragmentShader) => {
      failed = true;
      console.error('WebGL shader compilation or linking failed.', {
        program: gl.getProgramInfoLog(program),
        vertex: gl.getShaderInfoLog(vertexShader),
        fragment: gl.getShaderInfoLog(fragmentShader),
      });
    };
    try {
      this.view.compile(this.renderer);
    } finally {
      debug.checkShaderErrors = previousCheck;
      debug.onShaderError = previousHandler;
    }
    if (failed) throw new Error('WebGL shader validation failed');
  }
}
