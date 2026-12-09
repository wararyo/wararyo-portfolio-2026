// Featured の3Dモデルの設定。カードの data 属性（JSON）でページから起動のスクリプトへ渡す。
// three にも DOM にも依存しない（ビルドの側と、起動のスクリプトの両方から使うため）。

export type FeaturedModelPreset = 'capsulechord';

export interface FeaturedModelConfig {
  /** .glb の URL（base を含む） */
  url: string;
  preset?: FeaturedModelPreset;
  /** 静止しているときの向き（度。X・Y・Z の順） */
  rotation: [number, number, number];
  /** マウスの位置で傾く最大の角度（度） */
  pointerTilt: number;
  /** カメラの距離の倍率 */
  zoom: number;
  /** カメラの画角（度。縦方向） */
  fov: number;
  /** カメラの左右の首振り（度。正で右を向く） */
  pan: number;
  /** カメラの上下の首振り（度。正で上を向く） */
  tilt: number;
  /** カードからはみ出す箱の縦横比（幅÷高さ） */
  aspectRatio: number;
}

/** カードに付ける data 属性の名前 */
export const FEATURED_MODEL_ATTRIBUTE = 'data-featured-model';

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** data 属性の JSON を読む。形が違えば null（そのカードでは WebGL を始めない） */
export function parseFeaturedModelConfig(json: string | undefined): FeaturedModelConfig | null {
  if (!json) return null;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const c = value as Record<string, unknown>;
  if (typeof c.url !== 'string' || !c.url) return null;
  if (c.preset !== undefined && c.preset !== 'capsulechord') return null;
  if (!Array.isArray(c.rotation) || c.rotation.length !== 3 || !c.rotation.every(isNumber)) return null;
  if (!isNumber(c.pointerTilt) || !isNumber(c.zoom) || !isNumber(c.fov) || !isNumber(c.pan) || !isNumber(c.tilt) || !isNumber(c.aspectRatio)) return null;
  if (c.zoom <= 0 || c.aspectRatio <= 0 || c.fov <= 0 || c.fov >= 180) return null;
  return {
    url: c.url,
    preset: c.preset,
    rotation: [c.rotation[0], c.rotation[1], c.rotation[2]],
    pointerTilt: c.pointerTilt,
    zoom: c.zoom,
    fov: c.fov,
    pan: c.pan,
    tilt: c.tilt,
    aspectRatio: c.aspectRatio,
  };
}
