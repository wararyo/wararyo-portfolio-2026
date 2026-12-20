import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AudienceConfigError,
  getBaseOverride,
  isNoindexRequested,
  isSubBase,
  listAudiences,
  loadAudience,
} from '../../src/lib/site-config.ts';

const fixtures = join(process.cwd(), 'fixtures', 'content');
let tmp: string | undefined;

function contentWith(files: Record<string, string>): string {
  tmp = mkdtempSync(join(tmpdir(), 'audiences-'));
  mkdirSync(join(tmp, 'audiences'));
  for (const [name, body] of Object.entries(files)) writeFileSync(join(tmp, 'audiences', name), body);
  return tmp;
}

afterEach(() => {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
  tmp = undefined;
});

describe('公開先の設定', () => {
  it('fixtures の設定を読める。Public の base は「/」', () => {
    expect(listAudiences(fixtures)).toEqual(['public', 'private-a']);
    expect(loadAudience(fixtures, 'public').base).toBe('/');
    expect(loadAudience(fixtures, 'private-a').base).toBe('/p/fixture-private-a/');
    expect(loadAudience(fixtures, 'public').featured).toEqual(['sample-product', 'sample-web']);
  });

  it('Private の base がなければ、またはルートなら失敗する', () => {
    const dir = contentWith({ 'public.yaml': '', 'p.yaml': 'featured: []', 'q.yaml': 'base: /' });
    expect(() => loadAudience(dir, 'p')).toThrow(AudienceConfigError);
    expect(() => loadAudience(dir, 'q')).toThrow(AudienceConfigError);
  });

  it('知らない項目があれば失敗する', () => {
    const dir = contentWith({ 'public.yaml': 'feature: [a]' });
    expect(() => loadAudience(dir, 'public')).toThrow(/知らない項目/);
  });

  it('public.yaml がなければ失敗する', () => {
    const dir = contentWith({ 'p.yaml': 'base: /p/x/' });
    expect(() => listAudiences(dir)).toThrow(AudienceConfigError);
  });
});

describe('ビルドの base と noindex の指定', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('ルート以外の base は、「/」で始まり「/」で終わるパスだけを受け付ける', () => {
    expect(isSubBase('/preview/')).toBe(true);
    expect(isSubBase('/a/b-c_1/')).toBe(true);
    for (const bad of ['/', 'preview/', '/preview', '/a//b/', '/../x/', '/a b/']) expect(isSubBase(bad)).toBe(false);
  });

  it('SITE_BASE がなければ undefined。「/」とルート以外の正しいパスは受け付け、それ以外は失敗する', () => {
    vi.stubEnv('SITE_BASE', '');
    expect(getBaseOverride()).toBeUndefined();
    vi.stubEnv('SITE_BASE', '/');
    expect(getBaseOverride()).toBe('/');
    vi.stubEnv('SITE_BASE', '/preview/');
    expect(getBaseOverride()).toBe('/preview/');
    vi.stubEnv('SITE_BASE', '/preview');
    expect(() => getBaseOverride()).toThrow(AudienceConfigError);
  });

  it('SITE_NOINDEX が 1 のときだけ noindex にする', () => {
    vi.stubEnv('SITE_NOINDEX', '');
    expect(isNoindexRequested()).toBe(false);
    vi.stubEnv('SITE_NOINDEX', '1');
    expect(isNoindexRequested()).toBe(true);
  });
});
