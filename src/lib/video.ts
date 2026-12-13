// 自前で置く動画（YouTubeに投稿しない動画）。本文の `::video` と、frontmatter の embed（type: video）で使う（差分整理D44）。
//
// 動画は最適化しない。作品のフォルダーにあるファイルを、そのまま出力の `_videos/<slug>/` へコピーする。
// コピーするのは、ビルドの出力のHTMLが参照しているものだけ（lib/video-integration.ts）。
// そのため、その公開先に載せない作品（読み込みの段階で取り除いたもの）の動画は出力に入らない。
// Node.js の型の除去（type stripping）でも動くよう、型注釈以外のTypeScriptの構文は使わない。

import { createHash } from 'node:crypto';
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { extname, isAbsolute, posix, relative, resolve, sep } from 'node:path';

/** 出力の中で動画を置く場所（base からの相対） */
export const VIDEO_DIR = '_videos';

export const VIDEO_EXTENSIONS = ['.mp4'];
export const POSTER_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp', '.avif'];

/** 見せ方。default: 操作ボタンあり・音あり・自動では再生しない。loop: ミュート・自動再生・ループ・操作ボタンなし */
export type VideoMode = 'default' | 'loop';

/**
 * 作品のフォルダーからの相対パスを確かめ、作品のフォルダーの中の実在するファイルを指すなら、
 * フォルダーの中の位置（「/」区切り）を返す。
 */
export function resolveWorkFile(workDir: string, src: string, extensions: readonly string[], what: string): string {
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) || isAbsolute(src) || src.startsWith('/')) {
    throw new Error(`${what}「${src}」は、作品のフォルダーからの相対パスにする（例: ./demo.mp4）`);
  }
  const abs = resolve(workDir, src);
  const rel = relative(workDir, abs);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
    throw new Error(`${what}「${src}」が作品のフォルダーの外を指している`);
  }
  if (!extensions.includes(extname(abs).toLowerCase())) {
    throw new Error(`${what}「${src}」は ${extensions.join('・')} のファイルにする`);
  }
  if (!existsSync(abs)) throw new Error(`${what}「${src}」が見つからない（${abs}）`);
  return rel.split(sep).join('/');
}

const hashCache = new Map<string, { key: string; hash: string }>();

/** ファイルの中身から作る短いハッシュ。差し替えたときに、ブラウザのキャッシュの古い動画が出ないよう、URLのクエリに付ける */
function contentHash(file: string): string {
  const st = statSync(file);
  const key = `${st.size}:${st.mtimeMs}`;
  const cached = hashCache.get(file);
  if (cached?.key === key) return cached.hash;
  const hash = createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 8);
  hashCache.set(file, { key, hash });
  return hash;
}

/** 作品のフォルダーの中のファイルを、出力のURLにする（base 付き） */
export function workFileUrl(base: string, slug: string, workDir: string, rel: string): string {
  const prefix = base.endsWith('/') ? base : `${base}/`;
  const path = posix.join(VIDEO_DIR, slug, rel).split('/').map(encodeURIComponent).join('/');
  return `${prefix}${path}?v=${contentHash(resolve(workDir, rel))}`;
}

export type VideoSize = { width: number; height: number };

/**
 * MP4の映像の大きさを読む（表示の場所を先に確保して、読み込みでレイアウトがずれないようにするため）。
 * moov → trak（hdlr が vide のもの）→ tkhd の幅と高さを読み、回転の行列が90度・270度なら縦横を入れ替える。
 */
export function readMp4Size(file: string): VideoSize {
  const fd = openSync(file, 'r');
  try {
    const fileSize = statSync(file).size;
    const read = (pos: number, len: number) => {
      const buf = Buffer.alloc(len);
      const n = readSync(fd, buf, 0, len, pos);
      return buf.subarray(0, n);
    };
    type Box = { type: string; start: number; end: number };
    const boxes = (start: number, end: number): Box[] => {
      const list: Box[] = [];
      let pos = start;
      while (pos + 8 <= end) {
        const h = read(pos, 16);
        if (h.length < 8) break;
        let size = h.readUInt32BE(0);
        const type = h.toString('latin1', 4, 8);
        let header = 8;
        if (size === 1) {
          size = Number(h.readBigUInt64BE(8));
          header = 16;
        } else if (size === 0) {
          size = end - pos;
        }
        if (size < header) break;
        list.push({ type, start: pos + header, end: Math.min(pos + size, end) });
        pos += size;
      }
      return list;
    };
    const child = (box: Box, type: string) => boxes(box.start, box.end).find((b) => b.type === type);

    const moov = boxes(0, fileSize).find((b) => b.type === 'moov');
    if (!moov) throw new Error('moov がない');
    for (const trak of boxes(moov.start, moov.end).filter((b) => b.type === 'trak')) {
      const mdia = child(trak, 'mdia');
      const hdlr = mdia && child(mdia, 'hdlr');
      if (!hdlr || read(hdlr.start + 8, 4).toString('latin1') !== 'vide') continue;
      const tkhd = child(trak, 'tkhd');
      if (!tkhd) continue;
      const body = read(tkhd.start, tkhd.end - tkhd.start);
      // version 0 は時刻と長さが32ビット、1 は64ビット
      const matrixAt = body[0] === 1 ? 52 : 40;
      const a = body.readInt32BE(matrixAt);
      const b = body.readInt32BE(matrixAt + 4);
      const width = Math.round(body.readUInt32BE(matrixAt + 36) / 65536);
      const height = Math.round(body.readUInt32BE(matrixAt + 40) / 65536);
      if (!width || !height) continue;
      return a === 0 && b !== 0 ? { width: height, height: width } : { width, height };
    }
    throw new Error('映像のトラックがない');
  } catch (e) {
    throw new Error(`動画「${file}」の大きさを読めない（H.264のMP4にする）: ${(e as Error).message}`);
  } finally {
    closeSync(fd);
  }
}

export type VideoView = {
  src: string;
  poster?: string;
  width: number;
  height: number;
  /** 代替テキスト（aria-label）。動画を再生できないときに出す文にも使う */
  label: string;
  mode: VideoMode;
};

/** <video> の属性。.astro と hast（本文）で共通。名前は hast の書き方（.astro では videoHtmlAttributes で変える） */
export function videoProperties(view: VideoView): Record<string, string | number | boolean> {
  const loop = view.mode === 'loop';
  const props: Record<string, string | number | boolean> = {
    className: `video video--${view.mode}`,
    src: view.src,
    width: view.width,
    height: view.height,
    ariaLabel: view.label,
    dataVideo: view.mode,
    // JSが動かないとき・動きを減らす設定のときは、自分で再生できるように操作ボタンを出す。
    // ループの動画は、src/scripts/videos.ts が操作ボタンを消し、画面に入ったときに再生する
    controls: true,
    playsInline: true,
    preload: loop ? 'none' : 'metadata',
  };
  if (loop) {
    props.muted = true;
    props.loop = true;
  }
  if (view.poster) props.poster = view.poster;
  return props;
}

/**
 * <video> を包む枠の属性。最大の幅・高さ（CSSの .video-frame）を縦横比から決めるため、縦横比を変数で渡す。
 * data-video-frame は、src/scripts/videos.ts が中央の再生ボタンを出すかどうかを決めるのに使う
 */
export function videoFrameProperties(view: VideoView): Record<string, string> {
  return { className: 'video-frame', style: `--video-ratio: ${view.width} / ${view.height}`, dataVideoFrame: view.mode };
}

/** 中央の再生ボタンの読み上げの名前 */
export function playButtonLabel(view: VideoView): string {
  return `${view.label}を再生`;
}

/**
 * 本文の動画のhast（枠・<video>・再生ボタン）。ループの動画は自動で再生するので、再生ボタンを付けない。
 * 再生ボタンはJSが動くときだけ使えるので、hidden で出しておき、src/scripts/videos.ts が見せる
 */
export function videoHast(view: VideoView) {
  const children: unknown[] = [
    { type: 'element', tagName: 'video', properties: videoProperties(view), children: [{ type: 'text', value: view.label }] },
  ];
  if (view.mode !== 'loop') {
    children.push({
      type: 'element',
      tagName: 'button',
      properties: { type: 'button', className: 'video-play', ariaLabel: playButtonLabel(view), hidden: true },
      children: [{ type: 'element', tagName: 'span', properties: { className: 'video-play__icon', ariaHidden: 'true' }, children: [] }],
    });
  }
  return { type: 'element', tagName: 'div', properties: videoFrameProperties(view), children };
}

const HTML_NAMES: Record<string, string> = {
  className: 'class',
  ariaLabel: 'aria-label',
  dataVideo: 'data-video',
  dataVideoFrame: 'data-video-frame',
  playsInline: 'playsinline',
};

function toHtmlNames(props: Record<string, string | number | boolean>) {
  return Object.fromEntries(Object.entries(props).map(([k, v]) => [HTML_NAMES[k] ?? k, v]));
}

/** videoProperties を、.astro の要素に渡せる属性の名前にする */
export function videoHtmlAttributes(view: VideoView): Record<string, string | number | boolean> {
  return toHtmlNames(videoProperties(view));
}

/** videoFrameProperties を、.astro の要素に渡せる属性の名前にする */
export function videoFrameHtmlAttributes(view: VideoView): Record<string, string | number | boolean> {
  return toHtmlNames(videoFrameProperties(view));
}
