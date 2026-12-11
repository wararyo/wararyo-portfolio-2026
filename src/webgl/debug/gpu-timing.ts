/*
 * 開発用の GPU の時間計測（EXT_disjoint_timer_query_webgl2）。プロトタイプの gpu-timing.ts を移したもの（2026-12-11）。
 * 開発サーバーで `?gpuTiming=1` を付けたときだけ、start-hero.ts・start-featured.ts が動的 import する。
 *
 * Stage ごとに、1フレームの描画（View の render）を TIME_ELAPSED のクエリで囲み、結果は数フレーム後に回収する。
 * 拡張がないブラウザー（Android の Chrome、Safari など）では、描画の前後で 1px の readPixels により GPU の完了を待ち、
 * 経過時間を測る（CPU の送信の時間も含む近似。条件どうしの比較用）。gl.finish() は、環境によって GPU の完了を待たないので使わない。
 * GPU が速く、差が分解能に埋もれるときは `gpuTimingRepeat=N` で N 回描いて平均する（readPixels の方式のとき）。
 *
 * 集計はブラウザーの console から読む:
 *   __gpuTiming.report()  … Stage ごと（hero、featured:<slug>）の平均・中央値・p90（ms）
 *   __gpuTiming.reset()   … 集計をやり直す
 */

type TimerExtension = {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
};

type PendingQuery = { label: string; query: WebGLQuery };

export type GpuTimingReport = Record<string, { frames: number; meanMs: number; medianMs: number; p90Ms: number }>;

/** Stage から使う形（Stage は計測の中身を知らない） */
export interface GpuFrameTimer {
  /** 1フレームの描画を、計測の区間で囲んで実行する */
  measure(work: () => void): void;
  /** 前のフレームまでの結果を回収する（毎フレーム1回呼ぶ） */
  collect(): void;
  dispose(): void;
}

/** 集計した値を、平均・中央値・p90 にまとめる */
export function summarize(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const pick = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  const mean = sorted.reduce((sum, v) => sum + v, 0) / sorted.length;
  return {
    frames: sorted.length,
    meanMs: Number(mean.toFixed(3)),
    medianMs: Number(pick(0.5).toFixed(3)),
    p90Ms: Number(pick(0.9).toFixed(3)),
  };
}

/** 直近のこの数だけを集計に使う */
const MAX_SAMPLES = 2000;

export class GpuTimer implements GpuFrameTimer {
  readonly label: string;
  readonly mode: 'timer-query' | 'readpixels';
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: TimerExtension | null;
  private readonly repeat: number;
  private readonly pending: PendingQuery[] = [];
  private readonly free: WebGLQuery[] = [];
  private readonly samples: number[] = [];
  private readonly syncPixel = new Uint8Array(4);
  private active = false;

  constructor(gl: WebGL2RenderingContext, label: string, repeat = 1) {
    this.gl = gl;
    this.label = label;
    this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as TimerExtension | null;
    if (!this.ext) console.warn(`[gpuTiming] ${label}: EXT_disjoint_timer_query_webgl2 がないので、readPixels で GPU の完了を待って測る`);
    this.mode = this.ext ? 'timer-query' : 'readpixels';
    this.repeat = this.ext ? 1 : Math.max(1, Math.round(repeat));
  }

  measure(work: () => void) {
    if (!this.ext) {
      this.sync();
      const start = performance.now();
      for (let i = 0; i < this.repeat; i += 1) work();
      // work() が描いた先（canvas）が bind されたままなので、そこを 1px 読む
      this.sync();
      this.record((performance.now() - start) / this.repeat);
      return;
    }
    const query = this.free.pop() ?? this.gl.createQuery();
    if (!query || this.active) {
      work();
      return;
    }
    this.active = true;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, query);
    try {
      work();
    } finally {
      this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.pending.push({ label: this.label, query });
      this.active = false;
    }
  }

  collect() {
    if (!this.ext) return;
    const gl = this.gl;
    const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT) as boolean;
    while (this.pending.length > 0) {
      const entry = this.pending[0];
      if (!gl.getQueryParameter(entry.query, gl.QUERY_RESULT_AVAILABLE)) break;
      this.pending.shift();
      const nanoseconds = gl.getQueryParameter(entry.query, gl.QUERY_RESULT) as number;
      this.free.push(entry.query);
      // GPU の時刻が飛んだ（省電力など）フレームは数えない
      if (!disjoint) this.record(nanoseconds / 1e6);
    }
  }

  reset() {
    this.samples.length = 0;
  }

  report() {
    return this.samples.length > 0 ? summarize(this.samples) : null;
  }

  dispose() {
    for (const { query } of this.pending) this.gl.deleteQuery(query);
    for (const query of this.free) this.gl.deleteQuery(query);
    this.pending.length = 0;
    this.free.length = 0;
    unregister(this);
  }

  private record(ms: number) {
    this.samples.push(ms);
    if (this.samples.length > MAX_SAMPLES) this.samples.shift();
  }

  /** 今 bind されている framebuffer から 1px 読み、それまでの GPU の処理の完了を待つ */
  private sync() {
    const gl = this.gl;
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.syncPixel);
  }
}

const timers = new Set<GpuTimer>();

function unregister(timer: GpuTimer) {
  timers.delete(timer);
}

/** 計測を作り、console から読めるようにする（window.__gpuTiming） */
export function createGpuTimer(gl: WebGL2RenderingContext, label: string, repeat = 1): GpuTimer {
  const timer = new GpuTimer(gl, label, repeat);
  timers.add(timer);
  (window as unknown as { __gpuTiming?: unknown }).__gpuTiming = {
    report(): GpuTimingReport {
      const result: GpuTimingReport = {};
      for (const t of timers) {
        const summary = t.report();
        if (summary) result[t.label] = summary;
      }
      return result;
    },
    reset() {
      for (const t of timers) t.reset();
    },
  };
  return timer;
}
