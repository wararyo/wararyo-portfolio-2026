import { z } from 'astro/zod';
import { describe, expect, it } from 'vitest';
import { makeWorkSchema } from '../../src/lib/content/schema.ts';

// 単体テストでは、画像の項目を文字列として扱う
const schema = makeWorkSchema(() => z.string());

const valid = {
  title: 'サンプル',
  date: '2024-04-01',
  categories: ['product'],
  summary: 'ひとことの説明',
  eyecatch: './eyecatch.png',
};

describe('作品のスキーマ', () => {
  it('最小限の項目で通り、既定値が入る', () => {
    const r = schema.parse(valid);
    expect(r.audience).toEqual(['public']);
    expect(r.tags).toEqual([]);
    expect(r.links).toEqual([]);
    expect(r.draft).toBe(false);
    expect(r.eyecatchAlt).toBe('');
    expect(r.date).toBeInstanceOf(Date);
  });

  it('知らない項目があれば失敗する（綴りの間違いを見つける）', () => {
    expect(schema.safeParse({ ...valid, sumary: 'x' }).success).toBe(false);
  });

  it('必須の項目がなければ失敗する', () => {
    const { title: _t, ...noTitle } = valid;
    expect(schema.safeParse(noTitle).success).toBe(false);
    const { summary: _s, ...noSummary } = valid;
    expect(schema.safeParse(noSummary).success).toBe(false);
  });

  it('知らないカテゴリーは失敗する', () => {
    expect(schema.safeParse({ ...valid, categories: ['pick-up'] }).success).toBe(false);
    expect(schema.safeParse({ ...valid, categories: [] }).success).toBe(false);
  });

  it('endYear は date の年より前にできない', () => {
    expect(schema.safeParse({ ...valid, endYear: 2023 }).success).toBe(false);
    expect(schema.safeParse({ ...valid, endYear: 2026 }).success).toBe(true);
  });

  it('埋め込みの形を確かめる', () => {
    expect(schema.safeParse({ ...valid, embed: { type: 'youtube', id: 'abcdefg', start: 30 } }).success).toBe(true);
    expect(schema.safeParse({ ...valid, embed: { type: 'youtube', id: 'a b' } }).success).toBe(false);
    expect(schema.safeParse({ ...valid, embed: { type: 'soundcloud', url: 'https://api.soundcloud.com/tracks/1' } }).success).toBe(true);
    expect(schema.safeParse({ ...valid, embed: { type: 'soundcloud', url: 'https://example.com/x' } }).success).toBe(false);
    expect(schema.safeParse({ ...valid, embed: { type: 'video', src: './demo.mp4' } }).success).toBe(true);
    expect(schema.safeParse({ ...valid, embed: { type: 'video', src: './demo.mp4', poster: './p.png', mode: 'loop' } }).success).toBe(true);
    expect(schema.safeParse({ ...valid, embed: { type: 'video', src: './demo.webm' } }).success).toBe(false);
    expect(schema.safeParse({ ...valid, embed: { type: 'video', src: '/demo.mp4' } }).success).toBe(false);
    expect(schema.safeParse({ ...valid, embed: { type: 'video', src: 'https://example.com/demo.mp4' } }).success).toBe(false);
    expect(schema.safeParse({ ...valid, embed: { type: 'video', src: './demo.mp4', mode: 'gif' } }).success).toBe(false);
  });

  it('summary は区切りを取り除き、区切り付きの元の文字列を summaryMarked に残す', () => {
    const r = schema.parse({ ...valid, summary: 'ひとことの|説明\nダミー' });
    expect(r.summary).toBe('ひとことの説明ダミー');
    expect(r.summaryMarked).toBe('ひとことの|説明\nダミー');
  });

  it('リンクのURLを確かめる', () => {
    expect(schema.safeParse({ ...valid, links: [{ type: 'github', label: 'GitHub', url: 'https://github.com/x' }] }).success).toBe(true);
    expect(schema.safeParse({ ...valid, links: [{ type: 'github', label: 'GitHub', url: 'not a url' }] }).success).toBe(false);
  });
});
