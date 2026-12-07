import { describe, expect, it } from 'vitest';
import { CAMERA_SHAKE, cameraShakeEndSec, cameraShakeEnvelope, cameraShakeOffset } from '../../src/webgl/hero/camera-shake.ts';

describe('群れが横切るときのカメラの振動', () => {
  const { delaySec, attackSec, decaySec } = CAMERA_SHAKE;

  it('横切り始めてから遅らせる間と、揺らし終えた後は揺らさない', () => {
    expect(cameraShakeEnvelope(-0.1)).toBe(0);
    expect(cameraShakeEnvelope(delaySec * 0.5)).toBe(0);
    expect(cameraShakeOffset(delaySec * 0.5)).toEqual({ x: 0, y: 0, pan: 0, tilt: 0 });
    expect(cameraShakeEnvelope(cameraShakeEndSec() + 0.01)).toBe(0);
    expect(cameraShakeOffset(cameraShakeEndSec() + 0.01)).toEqual({ x: 0, y: 0, pan: 0, tilt: 0 });
  });

  it('遅らせた後、短く立ち上がってから、だんだん収まる', () => {
    expect(cameraShakeEnvelope(delaySec)).toBe(0);
    expect(cameraShakeEnvelope(delaySec + attackSec)).toBeCloseTo(1);
    expect(cameraShakeEnvelope(delaySec + attackSec + decaySec * 2)).toBeLessThan(cameraShakeEnvelope(delaySec + attackSec + decaySec));
    expect(cameraShakeEnvelope(cameraShakeEndSec())).toBeLessThan(0.05);
  });

  it('遅らせる長さを変えると、揺れ始めがその分ずれる', () => {
    const later = { ...CAMERA_SHAKE, delaySec: delaySec + 0.5 };
    expect(cameraShakeEnvelope(delaySec + attackSec, later)).toBe(0);
    expect(cameraShakeEnvelope(delaySec + 0.5 + attackSec, later)).toBeCloseTo(1);
    const shifted = cameraShakeOffset(delaySec + 0.5 + 0.05, 1, later);
    const original = cameraShakeOffset(delaySec + 0.05);
    expect(shifted.x).toBeCloseTo(original.x, 9);
    expect(shifted.y).toBeCloseTo(original.y, 9);
    expect(shifted.pan).toBeCloseTo(original.pan, 9);
    expect(shifted.tilt).toBeCloseTo(original.tilt, 9);
  });

  it('ずれは決めた強さを超えない。強さ 0 なら揺らさない', () => {
    for (let t = 0; t < cameraShakeEndSec(); t += 0.01) {
      const offset = cameraShakeOffset(t);
      expect(Math.abs(offset.x)).toBeLessThanOrEqual(CAMERA_SHAKE.amplitudePosition);
      expect(Math.abs(offset.y)).toBeLessThanOrEqual(CAMERA_SHAKE.amplitudePosition);
      expect(Math.abs(offset.pan)).toBeLessThanOrEqual(CAMERA_SHAKE.amplitudeRotation);
      expect(Math.abs(offset.tilt)).toBeLessThanOrEqual(CAMERA_SHAKE.amplitudeRotation);
    }
    expect(cameraShakeOffset(0.2, 0)).toEqual({ x: 0, y: 0, pan: 0, tilt: 0 });
  });
});
