// カテゴリーの一覧（コンセプト6.2）。並び順はArchiveの絞り込みの順。
// 色はPhase 2でFigmaのデザイン案に合わせて決める。

export const CATEGORIES = [
  { slug: 'product', name: 'ハードウェア・プロダクト', color: '#f08c27' },
  { slug: 'web', name: 'Web', color: '#34aff1' },
  { slug: 'music', name: '作曲・編曲', color: '#ec7615' },
  { slug: 'game', name: 'ゲーム', color: '#995ccb' },
  { slug: 'app', name: 'アプリ', color: '#517b66' },
  { slug: 'other', name: 'その他', color: '#8a8a8a' },
] as const;

export type CategorySlug = (typeof CATEGORIES)[number]['slug'];

export const CATEGORY_SLUGS = CATEGORIES.map((c) => c.slug) as [CategorySlug, ...CategorySlug[]];

export function getCategory(slug: CategorySlug) {
  const category = CATEGORIES.find((c) => c.slug === slug);
  if (!category) throw new Error(`知らないカテゴリー: ${slug}`);
  return category;
}
