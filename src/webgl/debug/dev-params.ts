/*
 * 開発サーバーでだけ有効な、URL のクエリによる確認用の設定（コンセプト8.5）。
 * 本番のビルドでは import.meta.env.DEV が false になり、すべて既定の値になる。
 *
 * - refractionScissor=0     屈折のパスを画面全体に描く（Orb のまわりに絞らない）
 * - refractionScissor=debug 絞った範囲の外をマゼンタで塗る（Orb にマゼンタが映れば範囲が足りない）
 * - refractionScale=0.5     屈折の RenderTarget の解像度（CSS のピクセルに対する比）
 * - orbDetail=31            Orb の頂点の細かさ
 * - orbIor=1.15             Orb の屈折率
 * - orbBlur=0               屈折像のぼかしの半径（CSS のピクセル）
 * - quality=high|medium|low 品質の段を固定する（自動では切り替えない）
 * - intro=0                 導入を飛ばし、最初から周回させる
 * - introDebug=1            導入の曲線を重ねて表示する。R キーで導入をやり直す
 * - logoRevealMs=6000       導入のロゴが現れるのにかかる時間（ミリ秒）
 * - cameraShake=2           群れが横切るときのカメラの振動の強さ（0 で揺らさない）
 * - gpuTiming=1             Stage ごとの描画の GPU の時間を測る（console で __gpuTiming.report()。gpu-timing.ts）
 * - gpuTimingRepeat=4       GPU の時間を測るとき、拡張がない環境で何回描いて平均するか
 */

import { QUALITY_LEVELS, type QualityLevelName } from '../core/quality.ts';

export interface DevParams {
  refractionScissor: 'on' | 'off' | 'debug';
  refractionScale?: number;
  orbDetail?: number;
  orbIor?: number;
  orbBlur?: number;
  intro: boolean;
  introDebug: boolean;
  quality?: QualityLevelName;
  logoRevealMs?: number;
  cameraShake?: number;
  gpuTiming: boolean;
  gpuTimingRepeat?: number;
}

const DEFAULTS: DevParams = { refractionScissor: 'on', intro: true, introDebug: false, gpuTiming: false };

export function readDevParams(): DevParams {
  if (!import.meta.env.DEV) return DEFAULTS;
  const params = new URLSearchParams(window.location.search);
  const number = (key: string) => {
    const raw = params.get(key);
    if (raw === null) return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
  };
  const scissor = params.get('refractionScissor');
  return {
    refractionScissor: scissor === '0' ? 'off' : scissor === 'debug' ? 'debug' : 'on',
    refractionScale: number('refractionScale'),
    orbDetail: number('orbDetail'),
    orbIor: number('orbIor'),
    orbBlur: number('orbBlur'),
    intro: params.get('intro') !== '0',
    introDebug: params.get('introDebug') === '1',
    quality: QUALITY_LEVELS.find((level) => level.name === params.get('quality'))?.name,
    logoRevealMs: number('logoRevealMs'),
    cameraShake: number('cameraShake'),
    gpuTiming: params.get('gpuTiming') === '1',
    gpuTimingRepeat: number('gpuTimingRepeat'),
  };
}
