// Featured の3Dモデルの写し方（純粋な関数。three に依存しない）。
// CapsuleChord の Web サイトの3D表示（fitCameraToObject）の構図を移したもの。

/**
 * 基準の構図（CapsuleChord の Web サイトの3D表示の fitCameraToObject）: 画角 30°で、
 * モデルの大きさ（最も長い辺）を 1 としたとき、(0.18, 0.52, 0.5 / tan(15°) × zoom) から原点を見る。
 * 画角を変えると、カメラはこの位置と原点を結ぶ線の上を動く（見る向きと写る大きさは、ほぼ変わらない）。
 */
const REFERENCE = { fovDeg: 30, x: 0.18, y: 0.52 } as const;
const halfTan = (fovDeg: number) => Math.tan((fovDeg * Math.PI) / 360);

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
  const distance = Math.hypot(...position);
  return {
    position,
    near: Math.max(distance / 100, 0.001),
    far: distance * 100,
  };
}

export const degToRad = (deg: number) => (deg * Math.PI) / 180;

/**
 * canvas の箱を canvasScale 倍に広げたときの画角（度）。カメラの位置はそのままで、広げた分だけ広く写すので、
 * モデルの画面上の大きさとパースは変わらない。
 */
export function scaledFov(fovDeg: number, canvasScale: number): number {
  return (2 * Math.atan(canvasScale * Math.tan(degToRad(fovDeg) / 2)) * 180) / Math.PI;
}

/**
 * ポインターの位置から、モデルの目標の向き（ラジアン。X・Y・Z）を求める。
 * 右へ動かすと Z、下へ動かすと X の回りに、それぞれ最大 tiltDeg まで傾ける。
 * @param rotationDeg 静止しているときの向き（度）
 * @param pointer 画面の中央を 0 とし、端を ±1 とした位置（下が +y）
 */
export function targetRotation(
  rotationDeg: readonly [number, number, number],
  tiltDeg: number,
  pointer: { x: number; y: number },
): [number, number, number] {
  const clamp = (v: number) => Math.min(Math.max(v, -1), 1);
  const tilt = degToRad(tiltDeg);
  return [
    degToRad(rotationDeg[0]) + clamp(pointer.y) * tilt,
    degToRad(rotationDeg[1]),
    degToRad(rotationDeg[2]) - clamp(pointer.x) * tilt,
  ];
}

/** ポインターに追従する速さ（1秒あたり。元の実装の「1フレームに差の0.2」を60fpsで換算した値） */
export const POINTER_FOLLOW_RATE = -Math.log(1 - 0.2) * 60;
