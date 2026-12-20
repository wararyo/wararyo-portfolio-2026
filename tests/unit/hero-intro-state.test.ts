import { describe, expect, it } from 'vitest';
import { type HeroIntroEvent, inputSkipsIntro, nextHeroIntroState } from '../../src/scripts/hero-intro-state.ts';

const run = (events: HeroIntroEvent[]) => events.reduce(nextHeroIntroState, 'pending' as const as ReturnType<typeof nextHeroIntroState>);

describe('ヒーローの導入の状態', () => {
  it('ロゴの場面 → 群れが横切る → ロゴを消す → 文字の場面の順に進む', () => {
    expect(run([])).toBe('pending');
    expect(run(['start'])).toBe('crossing');
    expect(run(['start', 'peak'])).toBe('clearing');
    expect(run(['start', 'peak', 'crossed'])).toBe('done');
  });

  it('最も覆ったという知らせがなくても、横切り終えたら文字の場面にする', () => {
    expect(run(['start', 'crossed'])).toBe('done');
  });

  it('横切る前の peak・crossed では進まない', () => {
    expect(run(['peak'])).toBe('pending');
    expect(run(['crossed'])).toBe('pending');
  });

  it('操作・待ちすぎ・失敗では、どの状態からでも文字の場面にする', () => {
    for (const event of ['skip', 'timeout', 'failed'] as const) {
      expect(run([event])).toBe('done');
      expect(run(['start', event])).toBe('done');
      expect(run(['start', 'peak', event])).toBe('done');
    }
  });

  it('文字の場面からは戻らない', () => {
    expect(run(['skip', 'start'])).toBe('done');
    expect(run(['timeout', 'start', 'crossed'])).toBe('done');
  });
});

describe('操作で導入を飛ばすか（差分整理D47）', () => {
  it('選ぶ前は、スクロールだけで飛ばす（キーとクリックはイントロ画面のボタンに使う）', () => {
    expect(inputSkipsIntro(null, 'scroll')).toBe(true);
    expect(inputSkipsIntro(null, 'key')).toBe(false);
    expect(inputSkipsIntro(null, 'pointer')).toBe(false);
  });

  it('「音なしで続行」の後は、どの操作でも飛ばす', () => {
    for (const input of ['key', 'pointer', 'scroll'] as const) expect(inputSkipsIntro('silent', input)).toBe(true);
  });

  it('「音ありで続行」の後は、どの操作でも飛ばさない', () => {
    for (const input of ['key', 'pointer', 'scroll'] as const) expect(inputSkipsIntro('sound', input)).toBe(false);
  });
});
