// 文章に手で書く、折り返しの区切りの記法（差分整理D42）。Featured の summary と description で使う。
//
// - `|`: 文節の切れ目。画面の幅によらず、ここでだけ折り返す
// - 改行: デスクトップでの改行。デスクトップより狭い画面では、文節の切れ目として扱う
//
// 表示は components/common/PhraseText.astro。区切りを書いていない文字列は、そのまま普通に折り返す。

const PHRASE_MARK = '|';
const LINE_MARK = /\r?\n/;

/** 区切り（`|` か改行）を1つでも書いたかどうか */
export function hasLineBreakMarks(text: string): boolean {
  return text.includes(PHRASE_MARK) || LINE_MARK.test(text);
}

/**
 * 改行で行に分け、各行を `|` で文節に分ける。空の文節と空の行は除く（前後の空白は残す）。
 */
export function parseLineBreaks(text: string): string[][] {
  return text
    .split(LINE_MARK)
    .map((line) => line.split(PHRASE_MARK).filter((phrase) => phrase !== ''))
    .filter((phrases) => phrases.length > 0);
}

/** 区切りを取り除いた文字列。行はそのままつなげる（日本語の文なので、間に空白を入れない） */
export function plainText(text: string): string {
  return parseLineBreaks(text)
    .map((phrases) => phrases.join(''))
    .join('');
}
