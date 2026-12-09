// Featured の3Dモデル（実装計画3-4）のファイルを、ビルドの出力の URL にする。
// Public の Featured のモデルは src/featured/<slug>/ に置き、Vite で /_astro/ にハッシュ付きの名前で出す。
// Private の Featured のモデルは、まだ扱わない（CONTENT_DIR からの読み込みと漏れの検査を、載せるときに用意する）。

import { posix } from 'node:path';
import type { z } from 'astro/zod';
import { CANVAS_BASE_SCALE, type FeaturedModelConfig } from '../webgl/featured/config.ts';
import type { featuredModelSchema } from './content/schema.ts';

type FeaturedModelData = z.infer<typeof featuredModelSchema>;

const FEATURED_ROOT = '/src/featured';

// src/featured/ の下のすべての .glb（キーは /src/featured/<slug>/<name>.glb）
const modelUrls = import.meta.glob<string>('/src/featured/*/*.glb', { query: '?url', import: 'default', eager: true });

/**
 * featured.yaml（src/featured/<featuredId>/）からの相対パスを、/src/featured/ からのパスにする。
 * src/featured/ の外を指すときは null。
 */
export function resolveFeaturedModelPath(featuredId: string, src: string): string | null {
  if (posix.isAbsolute(src) || src.includes('\\')) return null;
  const resolved = posix.normalize(posix.join(FEATURED_ROOT, featuredId, src));
  return resolved.startsWith(`${FEATURED_ROOT}/`) ? resolved : null;
}

/**
 * カードに渡す3Dモデルの設定を作る。ファイルが見つからないときと、Private の Featured に
 * モデルが書かれているときは、ビルドを止める（黙って画像だけにしない）。
 */
export function featuredModelConfig(
  featuredId: string,
  model: FeaturedModelData | undefined,
  options: { isPrivateCard: boolean; urls?: Record<string, string> },
): FeaturedModelConfig | undefined {
  if (!model) return undefined;
  if (options.isPrivateCard) {
    throw new Error(
      `private-featured/${featuredId}/featured.yaml: Private の Featured の3Dモデル（model）には、まだ対応していない`,
    );
  }
  const urls = options.urls ?? modelUrls;
  const path = resolveFeaturedModelPath(featuredId, model.src);
  const url = path ? urls[path] : undefined;
  if (!url) {
    throw new Error(`src/featured/${featuredId}/featured.yaml: 3Dモデル ${model.src} が src/featured/ の中に見つからない`);
  }
  return {
    url,
    preset: model.preset,
    rotation: model.rotation,
    pointerTilt: model.pointerTilt,
    zoom: model.zoom,
    fov: model.fov,
    pan: model.pan,
    tilt: model.tilt,
    aspectRatio: model.aspectRatio,
    canvasScale: model.canvasScale * CANVAS_BASE_SCALE,
  };
}
