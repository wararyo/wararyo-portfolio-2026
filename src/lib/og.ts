// OGPの画像のURLを作る。作品は eyecatch（または ogImage）を 1200×630 に切り抜いて使う。

import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';

export async function ogImageUrl(src: ImageMetadata, site: URL): Promise<string> {
  const image = await getImage({ src, width: 1200, height: 630, fit: 'cover', format: 'jpg' });
  return new URL(image.src, site).href;
}

/** 作品のないページ（Home、404）のOGPの画像 */
export function defaultOgImageUrl(site: URL): string {
  return new URL(`${import.meta.env.BASE_URL}ogp.png`, site).href;
}
