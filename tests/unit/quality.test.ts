import { describe, expect, it } from 'vitest';
import { AdaptiveQuality, QUALITY_PARAMS, type QualityLevelName } from '../../src/webgl/core/quality.ts';

/** 一定の fps でフレームを送り続ける。time は動き始めてからの秒 */
const run = (quality: AdaptiveQuality, fps: (time: number) => number, from: number, seconds: number) => {
  let time = from;
  while (time < from + seconds) {
    const delta = 1 / fps(time);
    time += delta;
    quality.sample(time, delta);
  }
  return time;
};

const make = (fixed?: QualityLevelName) => {
  const changes: QualityLevelName[] = [];
  const fallbacks: number[] = [];
  const quality = new AdaptiveQuality({
    onChange: (_ratio, level) => changes.push(level),
    onFallback: (fps) => fallbacks.push(fps),
    fixed,
  });
  return { quality, changes, fallbacks };
};

const MEASURE = QUALITY_PARAMS.warmupSec + QUALITY_PARAMS.sampleSec + 0.1;

describe('品質の自動の切り替え', () => {
  it('60fps なら high のまま', () => {
    const { quality, changes, fallbacks } = make();
    quality.start(0);
    run(quality, () => 60, 0, MEASURE * 3);
    expect(quality.level).toBe('high');
    expect(changes).toEqual([]);
    expect(fallbacks).toEqual([]);
  });

  it('35fps なら medium に下げ、速くなればそのまま止める', () => {
    const { quality, changes } = make();
    quality.start(0);
    const t = run(quality, () => 35, 0, MEASURE);
    run(quality, () => 60, t, MEASURE * 2);
    expect(changes).toEqual(['medium']);
    expect(quality.maxPixelRatio).toBe(1.5);
  });

  it('25fps なら low に下げる。下げる方向だけで、戻さない', () => {
    const { quality, changes, fallbacks } = make();
    quality.start(0);
    const t = run(quality, () => 25, 0, MEASURE);
    run(quality, () => 60, t, MEASURE * 3);
    expect(changes).toEqual(['low']);
    expect(quality.level).toBe('low');
    expect(fallbacks).toEqual([]);
  });

  it('最低の段でも 20fps に届かなければ、静止画に戻す', () => {
    const { quality, changes, fallbacks } = make();
    quality.start(0);
    run(quality, () => 15, 0, MEASURE * 3);
    expect(changes).toEqual(['low']);
    expect(fallbacks).toHaveLength(1);
    expect(fallbacks[0]).toBeLessThan(QUALITY_PARAMS.fallbackBelowFps);
  });

  it('start() を呼ぶまでは測らない', () => {
    const { quality, changes, fallbacks } = make();
    run(quality, () => 10, 0, MEASURE * 3);
    expect(changes).toEqual([]);
    expect(fallbacks).toEqual([]);
  });

  it('止まっていた間（長い間隔だけ）は数えず、測り直す', () => {
    const { quality, changes, fallbacks } = make();
    quality.start(0);
    // 1秒おきのフレームだけ（タブが隠れていたなど）
    const t = run(quality, () => 1, 0, MEASURE);
    expect(changes).toEqual([]);
    run(quality, () => 60, t, MEASURE);
    expect(quality.level).toBe('high');
    expect(fallbacks).toEqual([]);
  });

  it('段を固定したら、自動では変えない', () => {
    const { quality, changes, fallbacks } = make('medium');
    quality.start(0);
    run(quality, () => 10, 0, MEASURE * 3);
    expect(quality.level).toBe('medium');
    expect(changes).toEqual([]);
    expect(fallbacks).toEqual([]);
  });
});
