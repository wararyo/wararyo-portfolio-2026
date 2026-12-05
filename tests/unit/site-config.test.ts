import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { AudienceConfigError, listAudiences, loadAudience } from '../../src/lib/site-config.ts';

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
