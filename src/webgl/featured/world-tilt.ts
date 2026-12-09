import * as THREE from 'three';
import { degToRad } from './framing.ts';

/*
 * Featured の3Dモデルの向き。静止の向き（YAML の rotation）に、マウスで傾ける分を
 * ワールド座標の軸の回りで掛ける（2026-12-10）。モデルのローカルの軸で回すと、静止の向きによっては
 * マウスを動かした方向と傾く方向がずれるため。
 */

const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, -1, 0);
const tiltX = new THREE.Quaternion();
const tiltY = new THREE.Quaternion();

/** 静止の向き（度。X・Y・Z の順に回す）を四元数にする */
export function restQuaternion(rotationDeg: readonly [number, number, number]): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(
    new THREE.Euler(degToRad(rotationDeg[0]), degToRad(rotationDeg[1]), degToRad(rotationDeg[2]), 'XYZ'),
  );
}

/**
 * 静止の向きに、ワールドの X 軸・Z 軸の回りの傾きを掛けた向きを out に書く。
 * @param x ワールドの X 軸の回りの角度（ラジアン）
 * @param y ワールドの Y 軸の回りの角度（ラジアン）
 */
export function composeWorldTilt(rest: THREE.Quaternion, x: number, y: number, out: THREE.Quaternion): THREE.Quaternion {
  tiltX.setFromAxisAngle(X_AXIS, x);
  tiltY.setFromAxisAngle(Y_AXIS, y);
  // 後から掛ける（左から掛ける）回転は、ワールドの軸の回りになる
  return out.copy(rest).premultiply(tiltY).premultiply(tiltX);
}
