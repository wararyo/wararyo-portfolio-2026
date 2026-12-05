import { type PauseReason, Stage } from '../core/Stage.ts';
import { readBackgroundColors } from './background.ts';
import { HeroScene } from './HeroScene.ts';

/*
 * ヒーローの WebGL の入口。webgl-boot.ts から動的 import する（three を Home の初期の JS に含めないため）。
 */

export interface HeroHandle {
  setPaused(reason: PauseReason, paused: boolean): void;
  dispose(): void;
}

export interface StartHeroOptions {
  canvas: HTMLCanvasElement;
  context: WebGL2RenderingContext;
  onFatal: (error: unknown) => void;
  onPauseChange?: (reasons: ReadonlySet<PauseReason>) => void;
}

/** 初回の描画まで同期で行う。失敗したら例外を投げる（呼ぶ側で静止画へ戻す） */
export function startHero(options: StartHeroOptions): HeroHandle {
  const colors = readBackgroundColors();
  const stage = new Stage({
    canvas: options.canvas,
    context: options.context,
    createView: () => new HeroScene(colors),
    onFatal: options.onFatal,
    onPauseChange: options.onPauseChange,
  });
  stage.start();
  return {
    setPaused: (reason, paused) => stage.setPaused(reason, paused),
    dispose: () => stage.dispose(),
  };
}
