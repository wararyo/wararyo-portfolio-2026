/*
 * 導入で群れが手前を横切るときの、カメラの小さな振動。three にも DOM にも依存しない。
 * 群れが横切り始めてから delaySec 待ち、短く立ち上がって指数関数的に収まる。
 */

export const CAMERA_SHAKE = {
  /** いちばん強いときの、カメラの位置のずれ（m） */
  amplitude: 0.04,
  /** いちばん強いときの、カメラの傾き（ラジアン） */
  roll: 0.001,
  /** 横切り始めてから、揺れ始めるまで（秒） */
  delaySec: 0.06,
  /** 揺れ始めてから、いちばん強くなるまで（秒） */
  attackSec: 0.10,
  /** いちばん強くなってから、1/e に収まるまで（秒） */
  decaySec: 0.2,
  /** 揺れ始めてから、これより後は揺らさない（秒） */
  durationSec: 1.6,
  /** 揺れの速さ（Hz）。いくつかの正弦波を、この前後の周波数で足す */
  frequency: 2,
};

export interface CameraShakeOffset {
  x: number;
  y: number;
  roll: number;
}

/** 横切り始めてから、揺らし終えるまで（秒） */
export function cameraShakeEndSec(params = CAMERA_SHAKE): number {
  return params.delaySec + params.durationSec;
}

/** 揺れの強さ（0〜1）。elapsed は横切り始めてからの秒 */
export function cameraShakeEnvelope(elapsed: number, params = CAMERA_SHAKE): number {
  const local = elapsed - params.delaySec;
  if (local < 0 || local > params.durationSec) return 0;
  if (local < params.attackSec) {
    const t = local / params.attackSec;
    return t * t * (3 - 2 * t);
  }
  return Math.exp(-(local - params.attackSec) / params.decaySec);
}

/** 横切り始めてからの秒から、カメラのずれを求める。scale で強さを変えられる（0 で揺らさない） */
export function cameraShakeOffset(elapsed: number, scale = 1, params = CAMERA_SHAKE, out: CameraShakeOffset = { x: 0, y: 0, roll: 0 }) {
  const strength = cameraShakeEnvelope(elapsed, params) * scale;
  if (strength === 0) {
    out.x = 0;
    out.y = 0;
    out.roll = 0;
    return out;
  }
  // 揺れ始めた時刻を 0 にする（遅らせても、揺れ始めの形は変わらない）
  const w = 2 * Math.PI * params.frequency * (elapsed - params.delaySec);
  // 周波数をずらした正弦波を足して、規則的に見えないようにする（足した値はおおよそ -1〜1）
  out.x = params.amplitude * strength * (0.6 * Math.sin(w) + 0.4 * Math.sin(w * 1.73 + 1.1));
  out.y = params.amplitude * strength * (0.6 * Math.sin(w * 1.21 + 2.3) + 0.4 * Math.sin(w * 2.07 + 0.4));
  out.roll = params.roll * strength * Math.sin(w * 0.87 + 0.7);
  return out;
}
