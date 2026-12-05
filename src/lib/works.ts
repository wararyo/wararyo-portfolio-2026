// 作品の扱い（主カテゴリー、URL、関連作品、並び順、公開先と下書きの振り分け）。
// コンテンツコレクションに依存しない純粋な関数にして、単体テストできるようにする。

import type { CategorySlug } from '../data/categories.ts';

export type WorkLike = {
  id: string;
  data: {
    title: string;
    date: Date;
    endYear?: number;
    categories: CategorySlug[];
    audience: string[];
    draft: boolean;
  };
};

/** 主カテゴリー: categories の先頭 */
export function primaryCategory(work: WorkLike): CategorySlug {
  return work.data.categories[0];
}

/** 作品ページのパス（base を含まない）: /<主カテゴリー>/<slug>/ */
export function workPath(work: WorkLike): string {
  return `/${primaryCategory(work)}/${work.id}/`;
}

/** 新しい順。同じ日付ならslugの順にして、ビルドのたびに順番が変わらないようにする */
export function sortByDateDesc<W extends WorkLike>(works: readonly W[]): W[] {
  return [...works].sort((a, b) => b.data.date.getTime() - a.data.date.getTime() || a.id.localeCompare(b.id));
}

/**
 * 公開先に載せる作品だけを残す。下書きは includeDrafts のときだけ残す。
 * Public に載る作品（audience に public を含む）は、すべての公開先に載る。
 * Private は「Public の作品 + その Private に載せる作品」になる。
 */
export function filterForAudience<W extends WorkLike>(works: readonly W[], audienceId: string, includeDrafts: boolean): W[] {
  return works.filter((w) => isVisibleIn(w.data, audienceId, includeDrafts));
}

/** 作品がその公開先に載るか（filterForAudience と、コンテンツの読み込みでの絞り込みで共通） */
export function isVisibleIn(data: { audience: readonly string[]; draft: boolean }, audienceId: string, includeDrafts: boolean): boolean {
  return (data.audience.includes(audienceId) || data.audience.includes('public')) && (includeDrafts || !data.draft);
}

/** 同じカテゴリの作品: 主カテゴリーが同じ作品（Featuredを含む、自分を除く）を新しい順に */
export function relatedWorks<W extends WorkLike>(work: WorkLike, works: readonly W[]): W[] {
  const category = primaryCategory(work);
  return sortByDateDesc(works.filter((w) => w.id !== work.id && primaryCategory(w) === category));
}

/** 「同じカテゴリの作品」で、これ以上あれば「もっと見る」を出す件数（差分整理D14） */
export const RELATED_MORE_THRESHOLD = 8;

/** Archive: Featuredの作品を除いて新しい順に */
export function archiveWorks<W extends WorkLike>(works: readonly W[], featuredSlugs: readonly string[]): W[] {
  const featured = new Set(featuredSlugs);
  return sortByDateDesc(works.filter((w) => !featured.has(w.id)));
}

/** YEAR の表示: 「2019年」または「2020年-2026年」 */
export function yearLabel(work: WorkLike): string {
  const start = work.data.date.getFullYear();
  const end = work.data.endYear;
  return end && end !== start ? `${start}年-${end}年` : `${start}年`;
}
