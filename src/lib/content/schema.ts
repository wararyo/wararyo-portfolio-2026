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

/** 3つの数（X・Y・Z の順の角度など） */
const vector3Schema = z.tuple([z.number(), z.number(), z.number()]);

/**
 * Featured の3Dモデル（実装計画3-4、差分整理D10）。角度は度で書く。
 * 既定の値は CapsuleChord の Web サイトの3D表示に合わせたもの。
 */
export const featuredModelSchema = z.strictObject({
  /** featured.yaml からの相対パス（.glb） */
  src: z.string().regex(/\.glb$/, '.glb のファイルを指定する'),
  /** 作品ごとの材質などの作り込み（コードの部品の名前）。なければモデルの材質のまま描く */
  preset: z.enum(['capsulechord']).optional(),
  /** 静止しているときの向き（度。X・Y・Z の順に回す） */
  rotation: vector3Schema.default([0, 0, 0]),
  /** マウスの位置で傾く最大の角度（度）。0 で傾けない */
  pointerTilt: z.number().min(0).max(45).default(3.4),
  /** カメラの距離の倍率。小さいほど大きく写る */
  zoom: z.number().positive().default(0.7),
  /** カメラの画角（度。縦方向）。大きいほどパースが強くなる（写る大きさと見る向きは変わらない） */
  fov: z.number().min(5).max(120).default(30),
  /** カメラの左右の首振り（度）。正で右を向き、モデルは canvas の左へ寄る */
  pan: z.number().min(-60).max(60).default(0),
  /** カメラの上下の首振り（度）。正で上を向き、モデルは canvas の下へ寄る */
  tilt: z.number().min(-60).max(60).default(0),
  /** canvas の箱の縦横比（幅÷高さ） */
  aspectRatio: z.number().positive().default(1.5),
  /**
   * canvas の箱を、中心を変えずに広げる倍率。モデルの写り方（大きさ、パース、位置）は変わらない。
   * モデルが箱からはみ出して切れるときに大きくし、余白が多ければ小さくする。
   * 1 で、レンダリング画像の箱の CANVAS_BASE_SCALE 倍（webgl/featured/config.ts）
   */
  canvasScale: z.number().min(0.5).max(4).default(1),
});

/** Featured の紹介文とボタン（差分整理D28）。作品名とひとことの説明は作品の frontmatter から読む */
export function makeFeaturedSchema<I extends z.ZodType>(image: () => I) {
  return z.strictObject({
    /** WebGL で描く3Dモデル。使えないときは image（なければ作品の eyecatch）を見せる */
    model: featuredModelSchema.optional(),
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
