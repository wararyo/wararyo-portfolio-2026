import { describe, expect, it } from 'vitest';
import { validateAudience } from '../../src/lib/content/validate.ts';
import type { AudienceConfig } from '../../src/lib/site-config.ts';

function work(id: string, extra: Partial<{ summary: string; eyecatchAlt: string; audience: string[]; draft: boolean }> = {}) {
  return { id, data: { title: id, summary: 's', eyecatchAlt: 'alt', audience: ['public'], draft: false, ...extra } };
}

const audience = (featured: string[], usedIn: Record<string, string[]> = {}): AudienceConfig => ({
  id: 'public',
  base: '/',
  featured,
  usedIn,
});

const levels = (issues: { level: string }[]) => issues.map((i) => i.level);

describe('公開先の設定とコンテンツの検証', () => {
  const works = [work('a'), work('b')];

  it('問題がなければ何も返さない', () => {
    expect(validateAudience(audience(['a'], { hardware: ['b'] }), works, works, ['public'], false)).toEqual([]);
  });

  it('存在しない作品を featured・usedIn に書くとエラー（lenient では警告）', () => {
    const cfg = audience(['x'], { hardware: ['y'] });
    expect(levels(validateAudience(cfg, works, works, ['public'], false))).toEqual(['error', 'error']);
    expect(levels(validateAudience(cfg, works, works, ['public'], true))).toEqual(['warning', 'warning']);
  });

  it('下書きの作品を featured に書くとエラー', () => {
    const all = [...works, work('d', { draft: true })];
    const issues = validateAudience(audience(['d']), all, works, ['public'], false);
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toContain('この公開先に載せない作品');
  });

  it('知らない Capabilities の項目はエラー', () => {
    const issues = validateAudience(audience([], { unknown: ['a'] }), works, works, ['public'], true);
    expect(levels(issues)).toEqual(['error']);
  });

  it('featured の重複はエラー', () => {
    expect(levels(validateAudience(audience(['a', 'a']), works, works, ['public'], false))).toEqual(['error']);
  });

  it('作品の audience に定義されていない公開先があればエラー', () => {
    const all = [work('a', { audience: ['privat-a'] })];
    expect(levels(validateAudience(audience([]), all, [], ['public', 'private-a'], true))).toEqual(['error']);
  });

  it('ひとことの説明と代替テキストが空ならエラー（lenient では警告）', () => {
    const w = [work('a', { summary: ' ', eyecatchAlt: '' })];
    expect(levels(validateAudience(audience([]), w, w, ['public'], false))).toEqual(['error', 'error']);
    expect(levels(validateAudience(audience([]), w, w, ['public'], true))).toEqual(['warning', 'warning']);
  });
});
