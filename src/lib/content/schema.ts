// 作品のfrontmatterのスキーマ（コンセプト6.2）。
// 画像の項目は、コンテンツコレクションでは Astro の image() を、単体テストでは文字列のスキーマを渡す。

import { z } from 'astro/zod';
import { CATEGORY_SLUGS } from '../../data/categories.ts';

const embedSchema = z.discriminatedUnion('type', [
  z.strictObject({
    type: z.literal('youtube'),
    id: z.string().regex(/^[\w-]{6,}$/, 'YouTubeの動画のIDの形が正しくない'),
    start: z.number().int().nonnegative().optional(),
  }),
  z.strictObject({
    type: z.literal('soundcloud'),
    url: z.url().refine((u) => new URL(u).hostname.endsWith('soundcloud.com'), 'SoundCloudのURLにする'),
  }),
]);

const linkSchema = z.strictObject({
  type: z.string().min(1),
  label: z.string().min(1),
  url: z.url(),
});

export function makeWorkSchema<I extends z.ZodType>(image: () => I) {
  return z
    .strictObject({
      title: z.string().min(1),
      date: z.coerce.date(),
      endYear: z.number().int().min(1990).max(2100).optional(),
      categories: z.array(z.enum(CATEGORY_SLUGS)).min(1),
      tags: z.array(z.string()).default([]),
      // 必須。空のままでも読み込めるが、ビルド時に警告（CONTENT_LENIENT でなければエラー）にする
      summary: z.string(),
      eyecatch: image(),
      eyecatchAlt: z.string().default(''),
      embed: embedSchema.optional(),
      links: z.array(linkSchema).default([]),
      audience: z.array(z.string().min(1)).min(1).default(['public']),
      seoDescription: z.string().optional(),
      ogImage: image().optional(),
      draft: z.boolean().default(false),
      // Contentfulから移した作品の一時的な項目。summary と本文に反映したら消す
      excerpt: z.string().optional(),
    })
    .refine((d) => d.endYear === undefined || d.endYear >= d.date.getFullYear(), {
      message: 'endYear が date の年より前になっている',
      path: ['endYear'],
    });
}

/** Featured の紹介文とボタン（差分整理D28）。作品名とひとことの説明は作品の frontmatter から読む */
export function makeFeaturedSchema<I extends z.ZodType>(image: () => I) {
  return z.strictObject({
    description: z.array(z.string().min(1)).min(1),
    actions: z
      .array(
        z.discriminatedUnion('kind', [
          z.strictObject({ kind: z.literal('work'), label: z.string().min(1) }),
          z.strictObject({ kind: z.literal('external'), label: z.string().min(1), href: z.url() }),
        ]),
      )
      .min(1),
    /** カードからはみ出させる、背景を透過したレンダリング画像。なければ作品の eyecatch をカードの中に置く */
    image: image().optional(),
    imageAlt: z.string().default(''),
  });
}
