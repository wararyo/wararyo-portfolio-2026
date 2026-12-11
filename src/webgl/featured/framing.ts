// Featured の3Dモデルの写し方（純粋な関数。three に依存しない）。
// CapsuleChord の Web サイトの3D表示（fitCameraToObject）の構図を移したもの。

/**
 * 基準の構図（CapsuleChord の Web サイトの3D表示の fitCameraToObject）: 画角 30°で、
 * モデルの大きさ（最も長い辺）を 1 としたとき、(0.18, 0.52, 0.5 / tan(15°) × zoom) から原点を見る。
 * 画角を変えると、カメラはこの位置と原点を結ぶ線の上を動く（見る向きと写る大きさは、ほぼ変わらない）。
 */
const REFERENCE = { fovDeg: 30, x: 0.18, y: 0.52 } as const;
const halfTan = (fovDeg: number) => Math.tan((fovDeg * Math.PI) / 360);

/**
 * カメラの手前と奥の範囲（m）。
 * モデルは実寸（glTF の 1 = 1m）で、カメラの距離は CapsuleChord で約 0.18m、
 * MameJog で約 0.25m、モデルを包む球の半径は約 0.09〜0.11m。
 * それらが余裕をもって収まるような固定値を設定している。
 */
export const CAMERA_NEAR = 0.02;
export const CAMERA_FAR = 2;

export interface CameraPlacement {
  position: [number, number, number];
  near: number;
  far: number;
}

/**
 * モデルの最も長い辺から、カメラの位置を決める（注視点は原点。モデルは原点に中心を合わせておく）。
 * 画角を広げると、写る大きさが変わらないようにカメラを近づける。近くから広く写すので、パースが強くなる。
 * 画角が 30°のときは、元の実装と同じ位置になる。
 * @param maxDimension モデルの最も長い辺
 * @param zoom 距離の倍率。小さいほど大きく写る
 * @param fovDeg 画角（度。縦方向）
 */
export function placeCamera(maxDimension: number, zoom: number, fovDeg: number): CameraPlacement {
  const referenceZ = (0.5 / halfTan(REFERENCE.fovDeg)) * zoom;
  // 画角が広いほど近づける
  const scale = (halfTan(REFERENCE.fovDeg) / halfTan(fovDeg)) * maxDimension;
  const position: [number, number, number] = [REFERENCE.x * scale, REFERENCE.y * scale, referenceZ * scale];
  return { position, near: CAMERA_NEAR, far: CAMERA_FAR };
}

export const degToRad = (deg: number) => (deg * Math.PI) / 180;

/**
 * ポインターの位置から、マウスで傾ける角度（ラジアン）を求める。静止の向きに、ワールド座標の軸の回りで掛ける
 * （world-tilt.ts）。下へ動かすと X、右へ動かすと Z の回りに、それぞれ最大 tiltDeg まで傾ける。
 * @param pointer 画面の中央を 0 とし、端を ±1 とした位置（下が +y）
 */
export function pointerTiltAngles(tiltDeg: number, pointer: { x: number; y: number }): { x: number; z: number } {
  const clamp = (v: number) => Math.min(Math.max(v, -1), 1);
  const tilt = degToRad(tiltDeg);
  return { x: clamp(pointer.y) * tilt, z: -clamp(pointer.x) * tilt };
}

/** ポインターに追従する速さ（1秒あたり。元の実装の「1フレームに差の0.2」を60fpsで換算した値） */
export const POINTER_FOLLOW_RATE = -Math.log(1 - 0.2) * 60;
