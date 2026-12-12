import { describe, expect, it } from 'vitest';
import { hasLineBreakMarks, parseLineBreaks, plainText } from '../../src/lib/line-break.ts';

describe('折り返しの区切りの記法', () => {
  it('区切りがなければ、1行1文節のまま', () => {
    expect(hasLineBreakMarks('テスト用の文。')).toBe(false);
    expect(parseLineBreaks('テスト用の文。')).toEqual([['テスト用の文。']]);
    expect(plainText('テスト用の文。')).toBe('テスト用の文。');
  });

  it('`|` で文節に分ける', () => {
    expect(hasLineBreakMarks('テスト用の|文。')).toBe(true);
    expect(parseLineBreaks('テスト用の、|ダミーの|文。')).toEqual([['テスト用の、', 'ダミーの', '文。']]);
  });

  it('改行で行に分ける（CRLF も）', () => {
    expect(hasLineBreakMarks('1行目\n2行目')).toBe(true);
    expect(parseLineBreaks('1行目の|文、\r\n2行目の|文。')).toEqual([
      ['1行目の', '文、'],
      ['2行目の', '文。'],
    ]);
  });

  it('連続した `|`、先頭と末尾の `|`、空の行は無視する', () => {
    expect(parseLineBreaks('|テスト||用の|\n\n文。|')).toEqual([['テスト', '用の'], ['文。']]);
  });

  it('文節の前後の空白は残す', () => {
    expect(parseLineBreaks('A、B、C…　|テスト')).toEqual([['A、B、C…　', 'テスト']]);
  });

  it('plainText は区切りを取り除き、行をつなげる', () => {
    expect(plainText('テスト用の、|ダミーの|文。\n2行目の|文。')).toBe('テスト用の、ダミーの文。2行目の文。');
  });
});
