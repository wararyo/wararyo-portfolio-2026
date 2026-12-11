import type * as THREE from 'three';
import { disposeObjectTree } from '../core/dispose.ts';
import type { QualityLevelName } from '../core/quality.ts';
import { type PauseReason, Stage } from '../core/Stage.ts';
import { readDevParams } from '../debug/dev-params.ts';
import type { FeaturedModelConfig } from './config.ts';
import { loadFeaturedModel } from './load-model.ts';
import { ModelView } from './ModelView.ts';
import { attachTouchTilt } from './touch-tilt.ts';
import { loadScreenAssets, type ScreenAssets } from './presets/capsulechord/screen.ts';

/*
 * Featured の3Dモデルの入口。featured-webgl-boot.ts から動的 import する（three を Home の初期の JS に含めないため）。
 * 実装計画3-2で rendererを共有するまでは、カードごとに Stage（renderer）を持つ。
 */

export interface FeaturedHandle {
  setPaused(reason: PauseReason, paused: boolean): void;
  dispose(): void;
}

/**
 * レンダリング画像を書き出すときの時刻（秒）。MameJog の右のジョグが4回転し終えた所（元の向き）で、
 * CapsuleChord の画面の枠が光っていない所（拍と拍の間）
 */
const CAPTURE_TIME = 8 / 3;

/** 開発用: カードの id ごとに、レンダリング画像（PNG の data URL）を書き出す関数（scripts/render-featured.ts から呼ぶ） */
type FeaturedCaptureRegistry = Record<string, (size: number) => string>;

export interface StartFeaturedOptions {
  /** カードの id（作品の slug）。開発サーバーで、レンダリング画像を書き出す関数の名前に使う */
  id?: string;
  canvas: HTMLCanvasElement;
  context: WebGL2RenderingContext;
  config: FeaturedModelConfig;
  onFatal: (error: unknown) => void;
  onPauseChange?: (reasons: ReadonlySet<PauseReason>) => void;
  onQualityChange?: (level: QualityLevelName) => void;
  /** 読み込みの間に中止されたら true を返す（そのときは描画を始めない） */
  isCancelled?: () => boolean;
}

/**
 * モデルと素材を読み込んでから、初回の描画まで行う。失敗したら例外を投げる（呼ぶ側で画像へ戻す）。
 * 中止されたときは null を返す。
 */
export async function startFeatured(options: StartFeaturedOptions): Promise<FeaturedHandle | null> {
  const { config } = options;
  const devParams = readDevParams();
  const [model, screenAssets, gpuTiming] = await Promise.all([
    loadFeaturedModel(config.url),
    config.preset === 'capsulechord' ? loadScreenAssets() : Promise.resolve<ScreenAssets | undefined>(undefined),
    // 開発用の GPU の時間計測は、開発サーバーで ?gpuTiming=1 のときだけ読み込む
    import.meta.env.DEV && devParams.gpuTiming ? import('../debug/gpu-timing.ts') : null,
  ]);
  if (options.isCancelled?.()) {
    disposeObjectTree(model);
    return null;
  }
  const gpuTimer = gpuTiming?.createGpuTimer(options.context, `featured:${options.id ?? config.url}`, devParams.gpuTimingRepeat);

  let view: ModelView | null = null;
  let removeListeners = () => {};
  let removeCapture = () => {};
  let stage: Stage;
  try {
    stage = new Stage({
      canvas: options.canvas,
      context: options.context,
      createView: (renderer) => (view = new ModelView({ renderer, model, config, screenAssets })),
      onFatal: (error) => {
        removeListeners();
        removeCapture();
        options.onFatal(error);
      },
      onPauseChange: options.onPauseChange,
      onQualityChange: options.onQualityChange,
      fixedQuality: devParams.quality,
      gpuTimer,
    });
  } catch (error) {
    // View を作る前に失敗したときは、モデルを解放する人がいない
    if (!view) disposeObjectTree(model as THREE.Object3D);
    throw error;
  }
  const modelView = view!;

  // マウスの位置で少し傾ける（差分整理U4・D39、2026-12-09）。タッチは canvas の中央の円でのドラッグで傾ける（touch-tilt.ts）
  const handlePointerMove = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') return;
    modelView.setPointer((event.clientX / window.innerWidth) * 2 - 1, (event.clientY / window.innerHeight) * 2 - 1);
  };
  const handlePointerLeave = (event: PointerEvent) => {
    if (event.pointerType === 'mouse') modelView.setPointer(0, 0);
  };
  window.addEventListener('pointermove', handlePointerMove, { passive: true });
  document.documentElement.addEventListener('pointerleave', handlePointerLeave);
  const detachTouch = attachTouchTilt(options.canvas, modelView);
  removeListeners = () => {
    window.removeEventListener('pointermove', handlePointerMove);
    document.documentElement.removeEventListener('pointerleave', handlePointerLeave);
    detachTouch();
  };

  // 開発サーバーでだけ、レンダリング画像を書き出せるようにする
  if (import.meta.env.DEV && options.id) {
    const id = options.id;
    const registry = ((window as unknown as { __featuredCapture?: FeaturedCaptureRegistry }).__featuredCapture ??= {});
    registry[id] = (size) => stage.capturePng(size, () => modelView.poseForCapture(CAPTURE_TIME));
    removeCapture = () => {
      delete registry[id];
    };
  }

  stage.start();
  // 品質は描き始めてから測る
  stage.startQualityMeasurement();
  return {
    setPaused: (reason, paused) => stage.setPaused(reason, paused),
    dispose: () => {
      removeListeners();
      removeCapture();
      stage.dispose();
    },
  };
}
