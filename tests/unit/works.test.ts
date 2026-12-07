import { describe, expect, it } from 'vitest';
import type { CategorySlug } from '../../src/data/categories.ts';
import {
  archiveWorks,
  filterForAudience,
  primaryCategory,
  RELATED_LIMIT,
  relatedPreview,
  relatedWorks,
  sortByDateDesc,
  workPath,
  yearLabel,
  type WorkLike,
} from '../../src/lib/works.ts';

function work(id: string, date: string, categories: CategorySlug[], extra: Partial<WorkLike['data']> = {}): WorkLike {
  return { id, data: { title: id, date: new Date(date), categories, audience: ['public'], draft: false, ...extra } };
}

const a = work('a', '2020-01-01', ['product']);
const b = work('b', '2022-01-01', ['game', 'music']);
const c = work('c', '2021-01-01', ['product']);
const d = work('d', '2023-01-01', ['product'], { draft: true });
const p = work('p', '2024-01-01', ['product'], { audience: ['private-a'] });

describe('作品の扱い', () => {
  it('主カテゴリーは categories の先頭、URLは /<主カテゴリー>/<slug>/', () => {
    expect(primaryCategory(b)).toBe('game');
    expect(workPath(b)).toBe('/game/b/');
  });

  it('新しい順に並べ、同じ日付はslugの順にする', () => {
    const same = work('0', '2020-01-01', ['web']);
    expect(sortByDateDesc([a, b, c, same]).map((w) => w.id)).toEqual(['b', 'c', '0', 'a']);
  });

  it('公開先の振り分け: Public の作品はすべての公開先に載り、Private だけの作品はその公開先にだけ載る', () => {
    const all = [a, b, p];
    expect(filterForAudience(all, 'public', false).map((w) => w.id)).toEqual(['a', 'b']);
    expect(filterForAudience(all, 'private-a', false).map((w) => w.id)).toEqual(['a', 'b', 'p']);
    expect(filterForAudience(all, 'private-b', false).map((w) => w.id)).toEqual(['a', 'b']);
  });

  it('下書きは includeDrafts のときだけ残す', () => {
    expect(filterForAudience([a, d], 'public', false).map((w) => w.id)).toEqual(['a']);
    expect(filterForAudience([a, d], 'public', true).map((w) => w.id)).toEqual(['a', 'd']);
  });

  it('同じカテゴリの作品: 自分の主カテゴリーをどこかに持つものを、自分を除いて新しい順に', () => {
    expect(relatedWorks(a, [a, b, c]).map((w) => w.id)).toEqual(['c']);
    // b（game, music）の主カテゴリーは game。game を持つ作品はほかにない
    expect(relatedWorks(b, [a, b, c])).toEqual([]);
    // music が主カテゴリーの作品には、music を副カテゴリーに持つ b も並ぶ
    const m = work('m', '2019-01-01', ['music']);
    const m2 = work('m2', '2018-01-01', ['music']);
    expect(relatedWorks(m, [a, b, c, m, m2]).map((w) => w.id)).toEqual(['b', 'm2']);
  });

  it('同じカテゴリの作品は8件まで並べ、並べきれないときだけ「もっと見る」を出す', () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => i);
    expect(RELATED_LIMIT).toBe(8);
    expect(relatedPreview(list(0))).toEqual({ shown: [], hasMore: false });
    expect(relatedPreview(list(8))).toEqual({ shown: list(8), hasMore: false });
    expect(relatedPreview(list(9))).toEqual({ shown: list(8), hasMore: true });
  });

  it('Archive は Featured の作品を除く', () => {
    expect(archiveWorks([a, b, c], ['b']).map((w) => w.id)).toEqual(['c', 'a']);
  });

  it('YEAR の表示', () => {
    expect(yearLabel(a)).toBe('2020年');
    expect(yearLabel(work('e', '2020-09-22', ['product'], { endYear: 2026 }))).toBe('2020年-2026年');
    expect(yearLabel(work('f', '2020-09-22', ['product'], { endYear: 2020 }))).toBe('2020年');
  });
});
