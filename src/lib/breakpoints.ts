/*
 * ブレークポイント（実装計画 Phase 4、2026-12-11）。
 * - スマートフォン: 〜560px
 * - タブレット: 561〜1024px
 * - デスクトップ: 1025px〜（Figma のデザイン案のまま）
 * - 作品ページの目次: 1281px〜（デスクトップの中の、さらに広い画面だけ。差分整理D45）
 *
 * CSS の @media には変数を使えないので、同じ値を直接書き、コメントでこのファイルを指す。
 * 値を変えるときは、`max-width: 560px`・`max-width: 1024px`・`aspect-ratio`（5/4）を検索してそろえる。
 */

export const PHONE_MAX_WIDTH_PX = 560;
export const TABLET_MAX_WIDTH_PX = 1024;
/** 作品ページで、本文の幅を800pxにして右に目次を出す画面の幅（styles/work-detail.css の `min-width: 1281px`） */
export const TOC_MIN_WIDTH_PX = 1281;

/**
 * ヒーローを縦に積むか、横に並べるかを分ける縦横比（幅÷高さ）。
 * 縦か横か（orientation）で分けると、正方形に近い画面（折りたたみのスマートフォンを開いた画面など）が横長の扱いになり、
 * 右半分の文字の列が狭くなりすぎる。そこで、境目を1:1より横長の側に置く。iPad の横（4:3）は横に並べる側に入る
 */
export const HERO_WIDE_MIN_ASPECT_RATIO = '5/4';

export const MEDIA = {
  /** スマートフォン */
  phone: `(max-width: ${PHONE_MAX_WIDTH_PX}px)`,
  /** タブレットとスマートフォン（デスクトップより狭い） */
  compact: `(max-width: ${TABLET_MAX_WIDTH_PX}px)`,
  /** ヒーローを縦に積む（Orb が上、文字が下）。デスクトップより狭い、縦長か正方形に近い画面 */
  heroStacked: `(max-width: ${TABLET_MAX_WIDTH_PX}px) and (aspect-ratio < ${HERO_WIDE_MIN_ASPECT_RATIO})`,
  /** ヒーローを横に並べたまま縮める。デスクトップより狭い横長の画面（iPad の横、スマートフォンの横） */
  heroCompactWide: `(max-width: ${TABLET_MAX_WIDTH_PX}px) and (aspect-ratio >= ${HERO_WIDE_MIN_ASPECT_RATIO})`,
} as const;
