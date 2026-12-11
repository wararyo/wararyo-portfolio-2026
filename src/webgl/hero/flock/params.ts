/*
 * Flock / Ribbon の調整値。Concept.blend の移植（コンセプト8.3）。
 *
 * - Flock: `Scripts/flock_boids.py` の boids のシミュレーションをリアルタイムにしたもの。
 *   各 boid は Ribbon の「頭」で、固定の dt で進め、頭の軌跡を履歴に積む。
 * - Ribbon: Geometry Nodes `Ribbon` の移植。直近 Body Seconds 秒の軌跡を切り出し、
 *   ロール・うねり・太さのカーブを与えて、正方形の断面のメッシュにする。
 *
 * 座標系: Blender (x, y, z) [Z-up] → Three.js (x, z, -y) [Y-up]。単位は Blender と同じ（Orb の半径 ≈ 1）。
 * 調整値はここの定数で持ち、localStorage には保存しない（コンセプト8.5）。
 */

/** flock_boids.py の P（キーの名前は camelCase にして対応させている） */
export const FLOCK_PARAMS = {
  n: 48,
  seed: 7,
  /** 導入なしのとき、表示を始める前に回しておく時間（最初から体がそろっている状態にする） */
  preRollSec: 10.0,
  /** Blender のシーンの fps と同じ刻み */
  simulationHz: 60,
  coreRadius: 1.12,
  avoidMargin: 0.3,
  shellRadius: 1.85,
  speed: 1.0,
  speedJitter: 0.2,
  maxAcc: 2.5,
  neighborR: 1.0,
  sepR: 0.3,
  wSep: 3.0,
  wAlign: 1.6,
  wCoh: 0.8,
  wOrbit: 1.2,
  wShell: 4.0,
  wAvoid: 10.0,
  wWander: 0.5,
  wanderTau: 1.5,
  /** Blender (0.25, -0.15, 1.0) */
  orbitAxis: [0.25, 1.0, 0.15] as const,
  axisJitterDeg: 15.0,
  bankG: 3.0,
  bankSmoothSec: 0.4,
};

/** 画面上の位置と、Orb の中心からの深さで決める点 */
export interface ScreenAnchor {
  /** 画面の幅に対する割合（0 = 左端、1 = 右端。範囲の外は画面の外） */
  x: number;
  /** 画面の高さに対する割合（0 = 上端、1 = 下端） */
  y: number;
  /** Orb の中心からカメラ側への距離（カメラは 10） */
  z: number;
}

/**
 * ページを開いたときの導入。群れは1本のなめらかな曲線に沿って泳ぐ:
 *   画面の左下の手前 → 右上へ抜けながら奥へ沈む → Orb の右後ろを回る → 後ろ側の周回の流れ（右→左）に合流
 *
 * 速さはシミュレーションの時間を実時間より速く進めて出す（軌道の形・体の長さは通常時と同じ）。
 * うねりとロールは実時間で回すので、速く泳いでもせわしなくならない。
 * 時間の速さ・周回の力・ポインターの影響は、曲線の上の進み具合に応じて連続的に切り替える。
 */
export const FLOCK_INTRO_PARAMS = {
  /** 体の分の履歴を作るため、画面の外で先に回しておくシミュレーションの時間 */
  preRollSec: 1.9,
  /** 先に回した後でも画面の外に収まるよう、さらに後ろへ置く距離（m） */
  leadIn: 0.6,
  /** 群れの最初の広がり（標準偏差、m） */
  spread: 0.3,
  /** 横切っている間の時間の速さ（実時間の倍率） */
  timeScale: 20,
  /*
   * 曲線の制御点。座標は Orb の中心のローカル座標（x = 右、y = 上、z = カメラ側。カメラは z = 10）。
   * 曲線は start → exit → waypoints の順に通る Catmull-Rom 曲線になる。
   *
   * 始点と終点は、固定の座標（start / exit）と、画面に対する位置（startScreen / exitScreen）を screenBlend の割合で混ぜて決める
   * （2026-12-11）。画面に対する位置だけだと、縦長の画面で群れがほぼ縦に横切ってその後の動きが乱れ、
   * 固定の座標だけだと、縦長の画面で横向きになりすぎて、横切るところがあまり見えなかったため。
   */
  /** 始点（固定の座標）。Orb の左下の手前（カメラから 1.5m） */
  start: [-0.7, -1, 8.5] as readonly [number, number, number],
  /** 右上へ抜ける点（固定の座標）。start より奥（カメラから 4m）にすると、横切りながら奥へ沈む */
  exit: [3, 2.5, 6] as readonly [number, number, number],
  /** 始点（画面に対する位置）。画面の左下の外 */
  startScreen: { x: -0.1, y: 1.4, z: 8.5 } satisfies ScreenAnchor,
  /** 右上へ抜ける点（画面に対する位置）。画面の右上の外 */
  exitScreen: { x: 1.0, y: -0.45, z: 6 } satisfies ScreenAnchor,
  /** 画面に対する位置を混ぜる割合（0 = 固定の座標だけ、1 = 画面に対する位置だけ） */
  screenBlend: 0.5,
  /** 抜けた後の経由点。Orb の右後ろを回り、後ろ側を右から左へ流れる周回へつながる */
  waypoints: [
    [1.0, 1.5, 0.0],
    [-0.4, 0.5, -2.0],
    [-1.5, -0.5, -0.5],
    [-0.5, -0.2, 1.5],
    [0.8, 0.0, 1],
  ] as ReadonlyArray<readonly [number, number, number]>,
  /** 曲線の接線の方向へ泳ぐ力 */
  wFollow: 2.5,
  /** 曲線へ引き戻す力 */
  wPath: 1.5,
  /** 接線を取る位置を、最寄りの点からどれだけ先にするか（曲線の上のサンプルの数） */
  lookAhead: 6,
  /** 曲線の終わりから何 m 手前で周回の力へ移り始めるか */
  orbitBlendLength: 0.1,
  /**
   * 進み具合（先頭の個体の最寄りの点）が 1 ステップで進める量の下限・上限（基準の速さ × dt の倍率）。
   * 上限は、カーブの内側を近道した個体で進み具合が跳び、時間の速さが急に落ちるのを防ぐ。
   * 下限は、周回へ移って曲線から離れても、導入が必ず終わるようにする。
   */
  progressMinRate: 0.5,
  progressMaxRate: 1.6,
  /**
   * 1つの塊のまま周回し続けないよう、周回へ移り始めてからしばらく群れをほどく時間（実時間の秒、0 で無効）。
   * 個体ごとの速さの差を広げ、整列・結合を弱める。周回の力に合わせて強まり、最後の3秒で元に戻す。
   */
  disperseSec: 5,
  disperseSpeedSpread: 0.4,
  disperseFlocking: 0.8,
};

/** Geometry Nodes `Ribbon` モディファイアの入力値。うねりの波長（waveLength）は Blender（0.45）より長い */
export const RIBBON_PARAMS = {
  bodySeconds: 100 / 60,
  width: 0.055,
  bankStrength: 1.0,
  rollAmount: 0.45,
  rollSpeed: 0.35,
  rollWave: 3.0,
  waveAmount: 0.025,
  waveLength: 0.9,
  waveSpeed: 1.6,
  /** 導入で横切っている間のうねりの倍率（導入が終わるにつれて 1 へ戻る） */
  introWaveScale: 0.1,
  /** 導入で横切っている間のロール（rollAmount の分。bank は含まない）の倍率 */
  introRollScale: 0.1,
};

/**
 * Ribbon の陰影。ライトは使わず、真上から光が当たっているものとして、面の向きだけで決める。
 * 影は Photoshop の「焼き込み（カラー）」と同じ式で、暗くしながら彩度を上げる。
 */
export const RIBBON_SHADING = {
  /** 真下を向いた面での焼き込みの強さ（合成色 = 1 − この値。0 で影なし） */
  shadowBurn: 0.4,
  /**
   * 影の彩度の上げ方。0 = 乗算（色味はそのまま暗くする）、1 = 焼き込み（カラー）そのもの。
   * 間の値は、同じ合成色で乗算した色と焼き込んだ色を混ぜる。
   */
  burnSaturation: 0.7,
};

/**
 * Ribbon を頭から尾へ流れる光（コンセプト8.3。今は無効のまま残す: core と bloom が 0）。
 * Ribbon ごとに seed で時刻をずらし、period 秒ごとに1回流れる。光っている部分の色は、リニアの値を exposure 倍にする。
 */
export const RIBBON_GLOW = {
  exposure: 1.0,
  /** 1回の光が流れてから、次の光が始まるまで（秒） */
  period: 4.0,
  /** period のうち、光が頭から尾まで流れる時間の割合（残りは光らない） */
  travel: 0.2,
  /** 光の帯の幅（体の長さに対する割合） */
  width: 0.05,
  /** 本体の色を光の色へ寄せる強さ（1 で光の帯の中心は影がなくなり、光の色そのものになる） */
  core: 0,
  /** 光る層に描く強さ（周りのぼけの明るさ） */
  bloom: 0,
};

/** Body Seconds × 60fps の区間に Blender が残す点の数（両端を含む） */
export const RIBBON_POINTS = 101;

/**
 * Ribbon の Float Curve（Spline Parameter Factor → 太さ）。
 * Blender の CurveMapping.evaluate で 0..1 を 128 分割して採取した値。Factor 0 が尾、1 が頭。
 */
export const RIBBON_WIDTH_LUT = new Float32Array([
  0.03, 0.0393, 0.0486, 0.058, 0.0673, 0.0766, 0.0859, 0.0952, 0.1046, 0.1139, 0.1232, 0.1326, 0.1419, 0.1512,
  0.1605, 0.1699, 0.1792, 0.1886, 0.1979, 0.2073, 0.2166, 0.226, 0.2353, 0.2447, 0.2541, 0.2634, 0.2728, 0.2822,
  0.2916, 0.301, 0.3104, 0.3198, 0.3292, 0.3386, 0.348, 0.3574, 0.3669, 0.3763, 0.3857, 0.3952, 0.4046, 0.4141,
  0.4235, 0.433, 0.4424, 0.452, 0.4619, 0.4719, 0.4828, 0.4938, 0.5057, 0.5178, 0.5306, 0.5439, 0.5577, 0.5722,
  0.5871, 0.6025, 0.6185, 0.6349, 0.6516, 0.6687, 0.6859, 0.7032, 0.7205, 0.7375, 0.7543, 0.7708, 0.7868, 0.802,
  0.8167, 0.8309, 0.8441, 0.8567, 0.8688, 0.8797, 0.8903, 0.9, 0.9091, 0.9178, 0.9256, 0.9331, 0.9398, 0.9462,
  0.952, 0.9574, 0.9624, 0.9669, 0.9713, 0.975, 0.9786, 0.9817, 0.9845, 0.9873, 0.9895, 0.9915, 0.9936, 0.9949,
  0.9962, 0.9976, 0.9983, 0.999, 0.9997, 1.0001, 0.9999, 0.9992, 0.9979, 0.9959, 0.9932, 0.9897, 0.9853, 0.98,
  0.9736, 0.966, 0.9572, 0.947, 0.9354, 0.9225, 0.9082, 0.8928, 0.8765, 0.8599, 0.8428, 0.8217, 0.794, 0.7572,
  0.7059, 0.6264, 0.3508,
]);

/**
 * Ribbon の色の Color Ramp（seed → 色、sRGB）。手で調整してよい。
 * 初めの値は Blender のマテリアル `RibbonColor` の Color Ramp に、Hue/Saturation/Value ノード
 * （彩度 ×0.9、明度 ×1.3。リニアの値に対して）を掛け、1 を超えた分を切り詰めたもの。
 * 停止点の間は Blender と同じくリニアRGBで補間する。
 */
export const RIBBON_COLOR_RAMP: ReadonlyArray<readonly [number, string]> = [
  [0.0, '#7a9f54'],
  [0.1, '#6eb63d'],
  [0.2, '#75db4c'],
  [0.3, '#9fef54'],
  [0.4, '#eded83'],
  [0.5, '#f8f897'],
  [0.6, '#ffe165'],
  [0.7, '#ffcb65'],
  [0.8, '#ffbf74'],
  [0.9, '#f4a276'],
];

/** 太さのカーブを引く（factor: 0 = 尾、1 = 頭） */
export function sampleRibbonWidth(factor: number) {
  const lut = RIBBON_WIDTH_LUT;
  const x = Math.min(1, Math.max(0, factor)) * (lut.length - 1);
  const i = Math.min(lut.length - 2, Math.floor(x));
  const t = x - i;
  return lut[i] + (lut[i + 1] - lut[i]) * t;
}
