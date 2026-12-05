// Archive の絞り込み・検索・並び替え（実装計画2-6、差分整理D4・D26）。
// ビルド時（検索用の文字列を作る）とブラウザ（絞り込む）の両方で使うので、DOM や Astro に依存させない。

export const PERIODS = [
  { id: '-2015', label: '〜2015年', test: (y: number) => y <= 2015 },
  { id: '2016-2019', label: '2016〜2019年', test: (y: number) => y >= 2016 && y <= 2019 },
  { id: '2020-', label: '2020年〜', test: (y: number) => y >= 2020 },
] as const;

export type SortOrder = 'new' | 'old';

export type ArchiveState = {
  /** カテゴリーのslug。null は「すべて」 */
  category: string | null;
  /** PERIODS の id。null は「すべて」 */
  period: string | null;
  query: string;
  sort: SortOrder;
};

export const DEFAULT_STATE: ArchiveState = { category: null, period: null, query: '', sort: 'new' };

/** 検索のための正規化: 全角・半角をそろえ（NFKC）、小文字にし、カタカナをひらがなにする */
export function normalizeForSearch(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/\s+/g, ' ')
    .trim();
}

export type ArchiveItem = {
  categories: readonly string[];
  year: number;
  /** normalizeForSearch 済みの、作品名とタグ */
  search: string;
};

export function matches(item: ArchiveItem, state: ArchiveState): boolean {
  if (state.category && !item.categories.includes(state.category)) return false;
  if (state.period) {
    const period = PERIODS.find((p) => p.id === state.period);
    if (period && !period.test(item.year)) return false;
  }
  const words = normalizeForSearch(state.query).split(' ').filter(Boolean);
  return words.every((w) => item.search.includes(w));
}

/** URLのクエリから状態を読む。知らない値は「すべて」として扱う */
export function parseState(params: URLSearchParams, knownCategories: readonly string[]): ArchiveState {
  const category = params.get('category');
  const period = params.get('period');
  return {
    category: category && knownCategories.includes(category) ? category : null,
    period: period && PERIODS.some((p) => p.id === period) ? period : null,
    query: params.get('q') ?? '',
    sort: params.get('sort') === 'old' ? 'old' : 'new',
  };
}

/** 状態をURLのクエリにする。既定値のものは書かない */
export function toSearchParams(state: ArchiveState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.category) params.set('category', state.category);
  if (state.period) params.set('period', state.period);
  if (state.query.trim()) params.set('q', state.query.trim());
  if (state.sort === 'old') params.set('sort', 'old');
  return params;
}
