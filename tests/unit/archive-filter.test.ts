import { describe, expect, it } from 'vitest';
import { DEFAULT_STATE, matches, normalizeForSearch, parseState, toSearchParams } from '../../src/lib/archive-filter.ts';

const item = (categories: string[], year: number, text: string) => ({ categories, year, search: normalizeForSearch(text) });

describe('Archiveの絞り込み', () => {
  it('検索の正規化: 全角・半角、大文字・小文字、カタカナ・ひらがなをそろえる', () => {
    expect(normalizeForSearch('ＣａｐｓｕｌｅＣｈｏｒｄ　ゲーム')).toBe('capsulechord げーむ');
  });

  it('カテゴリー・発表時期・検索の組み合わせ', () => {
    const it2019 = item(['game', 'music'], 2019, 'エクレア Unity');
    expect(matches(it2019, DEFAULT_STATE)).toBe(true);
    expect(matches(it2019, { ...DEFAULT_STATE, category: 'music' })).toBe(true);
    expect(matches(it2019, { ...DEFAULT_STATE, category: 'web' })).toBe(false);
    expect(matches(it2019, { ...DEFAULT_STATE, period: '2016-2019' })).toBe(true);
    expect(matches(it2019, { ...DEFAULT_STATE, period: '2020-' })).toBe(false);
    expect(matches(it2019, { ...DEFAULT_STATE, query: 'えくれあ unity' })).toBe(true);
    expect(matches(it2019, { ...DEFAULT_STATE, query: 'えくれあ rust' })).toBe(false);
  });

  it('発表時期の境目', () => {
    expect(matches(item([], 2015, ''), { ...DEFAULT_STATE, period: '-2015' })).toBe(true);
    expect(matches(item([], 2016, ''), { ...DEFAULT_STATE, period: '-2015' })).toBe(false);
    expect(matches(item([], 2020, ''), { ...DEFAULT_STATE, period: '2020-' })).toBe(true);
  });

  it('URLのクエリとの往復。知らない値は「すべて」にする', () => {
    const state = parseState(new URLSearchParams('category=game&period=2020-&q=abc&sort=old'), ['game']);
    expect(state).toEqual({ category: 'game', period: '2020-', query: 'abc', sort: 'old' });
    expect(toSearchParams(state).toString()).toBe('category=game&period=2020-&q=abc&sort=old');
    expect(parseState(new URLSearchParams('category=xxx&period=1999&sort=zzz'), ['game'])).toEqual(DEFAULT_STATE);
    expect(toSearchParams(DEFAULT_STATE).toString()).toBe('');
  });
});
