import { describe, expect, it } from 'vitest';
import { FixedStepper, FrameClock, MAX_FRAME_DELTA, followFactor } from '../../src/webgl/core/frame-clock.ts';

describe('FrameClock', () => {
  it('最初のフレームは 0、その後は前のフレームとの差（秒）', () => {
    const clock = new FrameClock();
    expect(clock.tick(1000)).toBe(0);
    expect(clock.tick(1016)).toBeCloseTo(0.016);
  });

  it('大きな差は打ち切る', () => {
    const clock = new FrameClock();
    clock.tick(0);
    expect(clock.tick(5000)).toBe(MAX_FRAME_DELTA);
  });

  it('reset の後は 0（止めていた間を進めない）', () => {
    const clock = new FrameClock();
    clock.tick(0);
    clock.reset();
    expect(clock.tick(10_000)).toBe(0);
    expect(clock.tick(10_010)).toBeCloseTo(0.01);
  });
});

describe('FixedStepper', () => {
  const countSteps = (deltas: number[]) => {
    const stepper = new FixedStepper(1 / 60);
    let steps = 0;
    for (const delta of deltas) stepper.advance(delta, () => (steps += 1));
    return steps;
  };

  it('フレームレートによらず、同じ時間なら同じ回数だけ進める', () => {
    expect(countSteps([1 / 30, 1 / 30])).toBe(4);
    expect(countSteps([1 / 60, 1 / 60, 1 / 60, 1 / 60])).toBe(4);
    expect(countSteps(Array.from({ length: 144 }, () => 1 / 144))).toBe(60);
  });

  it('端数を持ち越し、補間の割合を返す', () => {
    const stepper = new FixedStepper(0.1);
    let steps = 0;
    expect(stepper.advance(0.25, () => (steps += 1))).toBeCloseTo(0.5);
    expect(steps).toBe(2);
    stepper.advance(0.05, () => (steps += 1));
    expect(steps).toBe(3);
  });

  it('大きな差は打ち切る', () => {
    expect(countSteps([10])).toBe(Math.round(MAX_FRAME_DELTA * 60));
  });
});

describe('followFactor', () => {
  it('フレームを分けても、同じ時間で同じだけ近づく', () => {
    const once = followFactor(2, 0.1);
    const half = followFactor(2, 0.05);
    expect(1 - (1 - half) * (1 - half)).toBeCloseTo(once);
  });
});
