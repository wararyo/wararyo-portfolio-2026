import { describe, expect, it, vi } from 'vitest';
import { GpuTimer, summarize } from '../../src/webgl/debug/gpu-timing.ts';

// 開発用の GPU の時間計測（?gpuTiming=1）。拡張がない環境の readPixels の方式と、集計を確かめる

describe('GPU の時間計測', () => {
  it('平均・中央値・p90 にまとめる', () => {
    expect(summarize([4, 1, 3, 2, 10])).toEqual({ frames: 5, meanMs: 4, medianMs: 3, p90Ms: 10 });
  });

  it('拡張がなければ、readPixels で GPU の完了を待って測り、repeat 回描く', () => {
    const readPixels = vi.fn();
    const gl = { getExtension: () => null, readPixels, RGBA: 0, UNSIGNED_BYTE: 0 } as unknown as WebGL2RenderingContext;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const timer = new GpuTimer(gl, 'hero', 3);
    expect(timer.mode).toBe('readpixels');
    const work = vi.fn();
    timer.measure(work);
    timer.measure(work);
    expect(work).toHaveBeenCalledTimes(6);
    // 描く前と後に 1px ずつ読む
    expect(readPixels).toHaveBeenCalledTimes(4);
    expect(timer.report()?.frames).toBe(2);
    timer.reset();
    expect(timer.report()).toBeNull();
  });
});
