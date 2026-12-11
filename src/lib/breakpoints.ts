/*
 * ブレークポイント（実装計画 Phase 4、2026-12-11）。
 * - スマートフォン: 〜560px
 * - タブレット: 561〜1024px
 * - デスクトップ: 1025px〜（Figma のデザイン案のまま）
 *
 * CSS の @media には変数を使えないので、同じ値を直接書き、コメントでこのファイルを指す。
 * 値を変えるときは、`max-width: 560px`・`max-width: 1024px` を検索してそろえる。
 */

export const PHONE_MAX_WIDTH_PX = 560;
export const TABLET_MAX_WIDTH_PX = 1024;

export const MEDIA = {
  /** スマートフォン */
  phone: `(max-width: ${PHONE_MAX_WIDTH_PX}px)`,
  /** タブレットとスマートフォン（デスクトップより狭い） */
  compact: `(max-width: ${TABLET_MAX_WIDTH_PX}px)`,
  /** ヒーローを縦に積む（Orb が上、文字が下）。デスクトップより狭い縦長の画面 */
  heroStacked: `(max-width: ${TABLET_MAX_WIDTH_PX}px) and (orientation: portrait)`,
  /** ヒーローを横に並べたまま縮める。デスクトップより狭い横長の画面（iPad の横、スマートフォンの横） */
  heroCompactWide: `(max-width: ${TABLET_MAX_WIDTH_PX}px) and (orientation: landscape)`,
} as const;
