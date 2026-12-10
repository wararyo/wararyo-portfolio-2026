import * as THREE from 'three';

/*
 * MameJog の右のジョグ（ノード DiscR）を回す（2026-12-11）。
 * MameJog.glb の DiscR は、原点が円盤の中心にあり、ノードの Y 軸が円盤の回転軸（上面の向き）になっている。
 */

export const DISC_SPIN = {
  /** 回すノードの名前 */
  nodeName: 'DiscR',
  /** 1分あたりの回転数 */
  rpm: 90,
  /** 上から見て時計回り */
  clockwise: true,
} as const;

const AXIS = new THREE.Vector3(0, 1, 0);

/**
 * 回転の角度（ラジアン）。回転軸の正の向き（上）から見て、時計回りは負の向きになる。
 * @param time 動き始めてからの秒（止めていた間は進まない）
 */
export function spinAngle(time: number, rpm: number, clockwise: boolean): number {
  // 長く動かしても角度の精度が落ちないよう、1回転の中の割合にしてから角度にする
  const turns = (time * rpm) / 60;
  const angle = (turns - Math.floor(turns)) * Math.PI * 2;
  return clockwise ? -angle : angle;
}

/** DiscR を回す関数を返す（毎フレーム、時刻を渡して呼ぶ）。ノードがなければ null */
export function createDiscSpin(root: THREE.Object3D): ((time: number) => void) | null {
  const node = root.getObjectByName(DISC_SPIN.nodeName);
  if (!node) return null;
  const base = node.quaternion.clone();
  const spin = new THREE.Quaternion();
  return (time) => {
    spin.setFromAxisAngle(AXIS, spinAngle(time, DISC_SPIN.rpm, DISC_SPIN.clockwise));
    node.quaternion.copy(base).multiply(spin);
  };
}
