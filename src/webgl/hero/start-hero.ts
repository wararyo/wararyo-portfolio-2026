import type { QualityLevelName } from '../core/quality.ts';
import { type PauseReason, Stage } from '../core/Stage.ts';
import { readDevParams } from '../debug/dev-params.ts';
import { readBackgroundColors } from './background.ts';
import { type HeroIntroMilestone, HeroScene } from './HeroScene.ts';
import { loadOrbMatcap } from './orb/Orb.ts';

/*
 * ヒーローの WebGL の入口。webgl-boot.ts から動的 import する（three を Home の初期の JS に含めないため）。
 */

export interface HeroHandle {
  setPaused(reason: PauseReason, paused: boolean): void;
  /** 群れを横切らせる。何度呼んでもよい */
  startIntro(): void;
  dispose(): void;
}

export interface StartHeroOptions {
  canvas: HTMLCanvasElement;
  context: WebGL2RenderingContext;
  onFatal: (error: unknown) => void;
  onPauseChange?: (reasons: ReadonlySet<PauseReason>) => void;
  /** 品質の段が変わったとき */
  onQualityChange?: (level: QualityLevelName) => void;
  /** 導入の節目（横切り始めた、画面を最も覆った、周回に入った） */
  onIntroMilestone?: (milestone: HeroIntroMilestone) => void;
  /** 読み込みの間に中止されたら true を返す（そのときは描画を始めない） */
  isCancelled?: () => boolean;
}

/**
 * テクスチャを読み込んでから、初回の描画まで行う。失敗したら例外を投げる（呼ぶ側で静止画へ戻す）。
 * 中止されたときは null を返す。
 */
export async function startHero(options: StartHeroOptions): Promise<HeroHandle | null> {
  const colors = readBackgroundColors();
  const devParams = readDevParams();
  // 開発用の GPU の時間計測は、開発サーバーで ?gpuTiming=1 のときだけ読み込む
  const [matcap, gpuTiming] = await Promise.all([
    loadOrbMatcap(),
    import.meta.env.DEV && devParams.gpuTiming ? import('../debug/gpu-timing.ts') : null,
  ]);
  if (options.isCancelled?.()) {
    matcap?.dispose();
    return null;
  }
  const gpuTimer = gpuTiming?.createGpuTimer(options.context, 'hero', devParams.gpuTimingRepeat);
  let stage: Stage | undefined;
  let scene: HeroScene | null = null;
  let removeListeners = () => {};
  try {
    stage = new Stage({
      canvas: options.canvas,
      context: options.context,
      createView: (renderer) =>
        (scene = new HeroScene({
          renderer,
          colors,
          matcap,
          devParams,
          logoElement: document.querySelector<HTMLElement>('[data-hero-stage-logo]'),
          stillElement: document.querySelector<HTMLElement>('[data-backdrop] .backdrop__still--default'),
          onIntroMilestone: (milestone) => {
            // 品質は、群れが横切り始めてから測る（いちばん重い場面を含めるため）
            if (milestone === 'crossing-start') stage?.startQualityMeasurement();
            options.onIntroMilestone?.(milestone);
          },
        })),
      onFatal: (error) => {
        removeListeners();
        options.onFatal(error);
      },
      onPauseChange: options.onPauseChange,
      onQualityChange: options.onQualityChange,
      fixedQuality: devParams.quality,
      gpuTimer,
    });
  } catch (error) {
    // HeroScene を作る前に失敗したときは、matcap を解放する人がいない
    matcap?.dispose();
    throw error;
  }
  const heroScene = scene!;
  const startedStage = stage;

  // ポインターでシーンを少し傾ける（コンセプト8.8）。タッチは触れている間だけ傾け、離すと戻す
  const handlePointerMove = (event: PointerEvent) => {
    heroScene.setPointer((event.clientX / window.innerWidth) * 2 - 1, 1 - (event.clientY / window.innerHeight) * 2);
  };
  const handlePointerEnd = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse') heroScene.resetPointer();
  };
  const handlePointerLeave = () => heroScene.resetPointer();
  window.addEventListener('pointermove', handlePointerMove, { passive: true });
  window.addEventListener('pointerup', handlePointerEnd, { passive: true });
  window.addEventListener('pointercancel', handlePointerEnd, { passive: true });
  document.documentElement.addEventListener('pointerleave', handlePointerLeave);
  removeListeners = () => {
    window.removeEventListener('pointermove', handlePointerMove);
    window.removeEventListener('pointerup', handlePointerEnd);
    window.removeEventListener('pointercancel', handlePointerEnd);
    document.documentElement.removeEventListener('pointerleave', handlePointerLeave);
  };

  startedStage.start();
  return {
    setPaused: (reason, paused) => startedStage.setPaused(reason, paused),
    startIntro: () => heroScene.startIntro(),
    dispose: () => {
      removeListeners();
      startedStage.dispose();
    },
  };
}
