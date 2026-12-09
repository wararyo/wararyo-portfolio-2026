/*
 * 端末に合わせて、品質を自動で下げる（コンセプト8.9）。three にも DOM にも依存しない。
 *
 * 群れが横切り始めてから 0.5 秒後の 3 秒間、フレームの間隔（中央値）を測り、遅ければ描画バッファの画素の比の上限を下げる。
 * 下げたらもう一度測り、まだ遅ければさらに下げる。下げる方向だけで、戻さない（行ったり来たりしない）。
 * 最低の段でも 20fps に届かなければ、WebGL をやめて静止画に戻す（onFallback。プロトタイプでは未実装だった）。
 *
 * 画面のリフレッシュレートは区別しない。30Hz の画面や、iOS の低電力モード（rAF が約 30fps に制限される）でも
 * 品質が下がるが、低電力モードで画質を下げるのはむしろ望ましいので許容する。
 * MSAA はコンテキストを作るときにしか指定できないので、常にオン。
 */

export type QualityLevelName = 'high' | 'medium' | 'low';

export const QUALITY_LEVELS: ReadonlyArray<{ name: QualityLevelName; maxPixelRatio: number }> = [
  { name: 'high', maxPixelRatio: 2.0 },
  { name: 'medium', maxPixelRatio: 1.5 },
  { name: 'low', maxPixelRatio: 1.0 },
];

export const QUALITY_PARAMS = {
  /** 測り始める前に捨てる時間（秒）。シェーダーのコンパイルや、品質を変えた直後の引っかかりを除く */
  warmupSec: 0.5,
  /** 測る時間（秒） */
  sampleSec: 3,
  /** この fps を下回ったら medium */
  mediumBelowFps: 40,
  /** この fps を下回ったら low */
  lowBelowFps: 30,
  /** 最低の段でもこの fps を下回ったら、静止画に戻す */
  fallbackBelowFps: 20,
  /** 測った間隔がこれより少なければ（ほとんど止まっていた）、測り直す */
  minSamples: 10,
  /** これより長い間隔は数えない（止めていた直後など。秒） */
  maxInterval: 0.25,
};

/** 最低の段でも遅いので、静止画に戻すときの理由（失敗ではないので、呼ぶ側で区別する） */
export class QualityFallbackError extends Error {
  readonly fps: number;

  constructor(fps: number) {
    super(`WebGL is too slow even at the lowest quality (${fps.toFixed(1)}fps)`);
    this.name = 'QualityFallbackError';
    this.fps = fps;
  }
}

export interface AdaptiveQualityOptions {
  /** 品質の段が変わったとき（画素の比の上限を変えて、描画バッファを作り直す） */
  onChange: (maxPixelRatio: number, level: QualityLevelName) => void;
  /** 最低の段でも fallbackBelowFps を下回ったとき */
  onFallback: (fps: number) => void;
  /** 開発用: 段を固定する（自動では切り替えない） */
  fixed?: QualityLevelName;
  log?: (message: string) => void;
}

export class AdaptiveQuality {
  private levelIndex = 0;
  private readonly options: AdaptiveQualityOptions;
  /** 測っている区間の開始の時刻（秒）。null = 測っていない */
  private windowStart: number | null = null;
  private readonly intervals: number[] = [];
  private finished = false;

  constructor(options: AdaptiveQualityOptions) {
    this.options = options;
    if (options.fixed) {
      this.levelIndex = Math.max(
        0,
        QUALITY_LEVELS.findIndex((level) => level.name === options.fixed),
      );
      this.finished = true;
    }
  }

  get maxPixelRatio() {
    return QUALITY_LEVELS[this.levelIndex].maxPixelRatio;
  }

  get level() {
    return QUALITY_LEVELS[this.levelIndex].name;
  }

  /** 測り始める（ヒーローは群れが横切り始めたとき、Featured は描き始めたとき）。time は動き始めてからの秒。2回目からは何もしない */
  start(time: number) {
    if (this.finished || this.windowStart !== null) return;
    this.windowStart = time + QUALITY_PARAMS.warmupSec;
  }

  /**
   * 毎フレーム呼ぶ。delta は前のフレームからの実時間の秒。
   * 止めていた直後など、0 や極端に長い間隔は数えない。
   */
  sample(time: number, delta: number) {
    if (this.finished || this.windowStart === null || time < this.windowStart) return;
    if (delta > 0 && delta < QUALITY_PARAMS.maxInterval) this.intervals.push(delta);
    if (time < this.windowStart + QUALITY_PARAMS.sampleSec) return;
    this.decide(time);
  }

  private decide(time: number) {
    const q = QUALITY_PARAMS;
    const intervals = this.intervals.sort((a, b) => a - b);
    if (intervals.length < q.minSamples) {
      this.intervals.length = 0;
      this.windowStart = time + q.warmupSec;
      return;
    }
    const median = intervals[intervals.length >> 1];
    const fps = 1 / median;
    this.intervals.length = 0;

    let target = this.levelIndex;
    if (fps < q.lowBelowFps) target = QUALITY_LEVELS.length - 1;
    else if (fps < q.mediumBelowFps) target = 1;
    target = Math.max(target, this.levelIndex);

    const fpsText = `${fps.toFixed(1)}fps（1フレーム ${(median * 1000).toFixed(1)}ms）`;
    if (target > this.levelIndex) {
      this.levelIndex = target;
      const level = QUALITY_LEVELS[target];
      this.options.log?.(`${fpsText} → 品質を ${level.name}（画素の比の上限 ${level.maxPixelRatio}）に下げて測り直す`);
      this.options.onChange(level.maxPixelRatio, level.name);
      this.windowStart = time + q.warmupSec;
      return;
    }

    this.finished = true;
    this.windowStart = null;
    if (fps < q.fallbackBelowFps && this.levelIndex === QUALITY_LEVELS.length - 1) {
      this.options.log?.(`${fpsText} → 最低の品質でも遅いので、静止画に戻す`);
      this.options.onFallback(fps);
      return;
    }
    this.options.log?.(`${fpsText} → 品質は ${this.level}（画素の比の上限 ${this.maxPixelRatio}）のまま`);
  }
}
