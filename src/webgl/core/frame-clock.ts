// フレームの時間の扱い（コンセプト8.5: フレームレートに依存しない更新）。three に依存しない。

/** 1回の更新で進める時間の上限（秒）。タブの復帰や長い停止の後に、まとめて進めないため */
export const MAX_FRAME_DELTA = 0.25;

/**
 * rAF の時刻から、前のフレームとの差（秒）を求める。
 * 最初のフレームと、reset() の後のフレームは 0 を返す（止めていた間の時間を進めない）。
 */
export class FrameClock {
  private last: number | null = null;

  /** @param now ミリ秒（performance.now() や rAF の引数） */
  tick(now: number): number {
    const last = this.last;
    this.last = now;
    if (last === null) return 0;
    return Math.min(Math.max((now - last) / 1000, 0), MAX_FRAME_DELTA);
  }

  /** 止めたときに呼ぶ。次の tick() は 0 を返す */
  reset() {
    this.last = null;
  }
}

/**
 * 固定の刻み（既定は 60Hz）でシミュレーションを進める。
 * 端数は持ち越すので、1/30秒を2回進めても、1/60秒を4回進めても、同じ回数だけ step が呼ばれる。
 */
export class FixedStepper {
  readonly step: number;
  private readonly maxDelta: number;
  private accumulator = 0;

  /**
   * @param step 刻み（秒）
   * @param maxDelta 1回の advance() で進める時間の上限。時間を速めて進めるときは、呼ぶ側で速める前に打ち切り、ここは Infinity にする
   */
  constructor(step = 1 / 60, maxDelta = MAX_FRAME_DELTA) {
    this.step = step;
    this.maxDelta = maxDelta;
  }

  /** 次の刻みまでに溜まっている時間（秒） */
  get remainder() {
    return this.accumulator;
  }

  /**
   * @param delta 進める時間（秒）。maxDelta で打ち切る
   * @param onStep 刻みごとに呼ぶ
   * @returns 次の刻みまでの割合（0〜1）。描画で前の刻みとの間を補間するのに使う
   */
  advance(delta: number, onStep: (step: number) => void): number {
    this.accumulator += Math.min(Math.max(delta, 0), this.maxDelta);
    // 浮動小数の誤差で、ちょうど刻みの倍数のときに1回少なくならないよう、わずかに余裕を持たせる
    const epsilon = this.step * 1e-6;
    while (this.accumulator + epsilon >= this.step) {
      this.accumulator = Math.max(this.accumulator - this.step, 0);
      onStep(this.step);
    }
    return this.accumulator / this.step;
  }

  reset() {
    this.accumulator = 0;
  }
}

/**
 * 目標へ近づける割合。1秒あたり、目標との差が exp(-rate) 倍に縮む。
 * `value += (target - value) * followFactor(rate, dt)` のように使う。
 */
export function followFactor(rate: number, delta: number): number {
  return 1 - Math.exp(-rate * delta);
}
