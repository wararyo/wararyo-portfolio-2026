import * as THREE from 'three';
import { degToRad } from './framing.ts';

/**
 * 原点（モデルの中心）を向いたカメラを、その位置のまま首振りさせる（Featured の3Dモデル）。
 * canvas の中でのモデルの位置を動かし、canvas の中心とモデルの見える範囲の中心を合わせるのに使う。
 * @param panDeg 左右の首振り（度）。正で右を向く（モデルは canvas の左へ寄る）
 * @param tiltDeg 上下の首振り（度）。正で上を向く（モデルは canvas の下へ寄る）
 */
export function aimCamera(camera: THREE.Camera, panDeg: number, tiltDeg: number) {
  camera.lookAt(0, 0, 0);
  // 左右に振ってから、振った後の向きのまま上下に振る
  camera.rotateY(-degToRad(panDeg));
  camera.rotateX(degToRad(tiltDeg));
  camera.updateMatrixWorld();
}
