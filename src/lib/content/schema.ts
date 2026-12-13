// 作品のfrontmatterのスキーマ（コンセプト6.2）。
// 画像の項目は、コンテンツコレクションでは Astro の image() を、単体テストでは文字列のスキーマを渡す。

import { z } from 'astro/zod';
import { CATEGORY_SLUGS } from '../../data/categories.ts';
import { plainText } from '../line-break.ts';

/** メインの埋め込み。動画（type: video）は自前で置く動画で、src は作品のフォルダーからの相対パス（差分整理D44） */
function makeEmbedSchema<I extends z.ZodType>(image: () => I) {
  return z.discriminatedUnion('type', [
    z.strictObject({
      type: z.literal('youtube'),
      id: z.string().regex(/^[\w-]{6,}$/, 'YouTubeの動画のIDの形が正しくない'),
      start: z.number().int().nonnegative().optional(),
    }),
    z.strictObject({
      type: z.literal('soundcloud'),
      url: z.url().refine((u) => new URL(u).hostname.endsWith('soundcloud.com'), 'SoundCloudのURLにする'),
    }),
    z.strictObject({
      type: z.literal('video'),
      src: z
        .string()
        .regex(/^(?![a-z][a-z0-9+.-]*:|\/)/i, '作品のフォルダーからの相対パスにする（例: ./demo.mp4）')
        .regex(/\.mp4$/i, 'MP4（.mp4）のファイルにする'),
      poster: image().optional(),
      /** 省略: 操作ボタンあり・音あり。loop: ミュート・自動再生・ループ・操作ボタンなし */
      mode: z.literal('loop').optional(),
    }),
  ]);
}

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
      embed: makeEmbedSchema(image).optional(),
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
    })
    // summary には区切りの記法（lib/line-break.ts、差分整理D42）を書ける。区切りを使うのは Featured のカードだけなので、
    // summary は区切りを取り除いた文字列にし（作品のカード、作品ページ、meta の description に漏らさない）、
    // 区切り付きの元の文字列は summaryMarked に残す
    .transform((d) => ({ ...d, summary: plainText(d.summary), summaryMarked: d.summary }));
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
  preset: z.enum(['capsulechord', 'mamejog']).optional(),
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
});

/** Featured の紹介文とボタン（差分整理D28）。作品名とひとことの説明は作品の frontmatter から読む */
export function makeFeaturedSchema<I extends z.ZodType>(image: () => I) {
  return z.strictObject({
    /** WebGL で描く3Dモデル。使えないときは image（なければ作品の eyecatch）を見せる */
    model: featuredModelSchema.optional(),
    /** 段落ごとの紹介文。区切りの記法（lib/line-break.ts、差分整理D42）で、文節の切れ目（`|`）とデスクトップでの改行を書ける */
    description: z.array(z.string().min(1)).min(1),
    actions: z
      .array(
        z.discriminatedUnion('kind', [
          z.strictObject({ kind: z.literal('work'), label: z.string().min(1) }),
          z.strictObject({ kind: z.literal('external'), label: z.string().min(1), href: z.url() }),
        ]),
      )
      .min(1),
    /** カードからはみ出す正方形の箱に置く、背景を透過した画像（1:1 で用意する）。3Dモデルがあれば、WebGL が使えないときのフォールバックになる */
    image: image().optional(),
    imageAlt: z.string().default(''),
  });
}
