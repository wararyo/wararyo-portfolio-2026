// 本文（Markdown）の変換に使う、Sätteri のプラグイン（実装計画1-5）。

import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Paragraph } from 'mdast';
import type { HastPluginDefinition, MdastPluginDefinition } from 'satteri';
import { POSTER_EXTENSIONS, readMp4Size, resolveWorkFile, VIDEO_EXTENSIONS, videoProperties, workFileUrl } from '../video.ts';
import { embedHast, parseEmbedUrl } from './embed.ts';

/** Sätteri の機能のうち、本文で使うもの。astro.config.ts とテストで共通 */
export const MARKDOWN_FEATURES = { directive: true };

const VIDEO_ATTRIBUTES = new Set(['src', 'poster', 'loop']);

/**
 * `::` で始まる記法（directive）。使えるのは本文の動画（`::video[説明]{src=./demo.mp4 loop}`、差分整理D44）だけ。
 *
 * - `::video` は <video> にする。src と poster は作品のフォルダーからの相対パスで、出力の `_videos/<slug>/` を指すURLにする。
 * - ほかの `::名前` と `:::` はビルドを止める（綴りの間違いを、黙って消さないため）。
 * - 文の中の `:名前`（「注意:これ」「10:30」など、日本語の文で普通に現れる）は、記法として読まれてしまうので、元の文字に戻す。
 */
export function makeDirectivePlugin(base: string): MdastPluginDefinition {
  const where = (fileURL: URL | undefined) => (fileURL ? fileURLToPath(fileURL) : '(不明なファイル)');
  return {
    name: 'portfolio-directive',
    options: { position: true },
    textDirective(node, ctx) {
      const start = node.position?.start.offset;
      const end = node.position?.end.offset;
      if (start === undefined || end === undefined) return { type: 'text', value: `:${node.name}` };
      return { type: 'text', value: ctx.source.slice(start, end) };
    },
    containerDirective(node, ctx) {
      throw new Error(`${where(ctx.fileURL)}: 「:::${node.name}」の記法は使えない（使えるのは ::video だけ）`);
    },
    leafDirective(node, ctx) {
      const file = where(ctx.fileURL);
      if (node.name !== 'video') throw new Error(`${file}: 「::${node.name}」の記法は使えない（使えるのは ::video だけ）`);
      const attrs = node.attributes ?? {};
      const unknown = Object.keys(attrs).filter((k) => !VIDEO_ATTRIBUTES.has(k));
      if (unknown.length) throw new Error(`${file}: ::video の「${unknown.join('、')}」は使えない（src、poster、loop だけ）`);
      if (!ctx.fileURL) throw new Error('::video は、作品のファイルの中でだけ使える');
      const label = ctx.textContent(node).trim();
      if (!label) throw new Error(`${file}: ::video の [] に、動画の説明（代替テキスト）を書く`);
      const src = attrs.src;
      if (!src) throw new Error(`${file}: ::video に src を書く（例: {src=./demo.mp4}）`);

      const workDir = dirname(fileURLToPath(ctx.fileURL));
      const slug = basename(workDir);
      let srcRel = '';
      let posterRel: string | undefined;
      let size = { width: 0, height: 0 };
      try {
        srcRel = resolveWorkFile(workDir, src, VIDEO_EXTENSIONS, '動画');
        if (attrs.poster) posterRel = resolveWorkFile(workDir, attrs.poster, POSTER_EXTENSIONS, 'ポスター画像');
        size = readMp4Size(`${workDir}/${srcRel}`);
      } catch (e) {
        throw new Error(`${file}: ${(e as Error).message}`);
      }
      const properties = videoProperties({
        src: workFileUrl(base, slug, workDir, srcRel),
        poster: posterRel ? workFileUrl(base, slug, workDir, posterRel) : undefined,
        width: size.width,
        height: size.height,
        label,
        mode: attrs.loop !== undefined && attrs.loop !== null ? 'loop' : 'default',
      });
      // 段落を <video> として出す（mdast の data.hName）。説明の文は、動画を再生できないブラウザで <video> の代わりに出る
      const video = { type: 'paragraph', data: { hName: 'video', hProperties: properties }, children: [{ type: 'text', value: label }] };
      return video as unknown as Paragraph;
    },
  };
}

/**
 * URLだけの段落（YouTube・SoundCloud）を、埋め込みのプレーヤーに置き換える。
 * GFMの自動リンクで `<p><a href="URL">URL</a></p>` になったものが対象。
 */
export const embedPlugin: HastPluginDefinition = {
  name: 'portfolio-embed',
  element: {
    filter: ['p'],
    visit(node, ctx) {
      const children = node.children.filter((c) => !(c.type === 'text' && !c.value.trim()));
      if (children.length !== 1) return;
      const link = children[0];
      if (link.type !== 'element' || link.tagName !== 'a') return;
      const href = String(link.properties?.href ?? '');
      if (ctx.textContent(link).trim() !== href) return;
      const embed = parseEmbedUrl(href);
      if (!embed) return;
      ctx.replaceNode(node, embedHast(embed));
    },
  },
};

/**
 * 本文に直接書かれたHTMLを許さない（コンセプト6.5）。
 * 移行したコンテンツからはHTMLを取り除いてあるので、見つかったらビルドを止める。
 * 部品が要る作品は .mdx にして、用意した部品を使う。
 */
export const rawHtmlGuardPlugin: HastPluginDefinition = {
  name: 'portfolio-raw-html-guard',
  raw(node, ctx) {
    const file = ctx.fileURL ? fileURLToPath(ctx.fileURL) : '(不明なファイル)';
    const snippet = String((node as { value?: unknown }).value ?? '').slice(0, 80);
    throw new Error(`${file}: 本文に直接HTMLを書かない（.mdx の部品を使う）: ${snippet}`);
  },
};

/**
 * 本文の中の、サイト内へのリンク（「/」で始まるもの）に base を付ける。
 * Private の公開先では base が「/p/…/」になるので、付けないと Private の場所の外へ出てしまう。
 */
export function makeBaseLinkPlugin(base: string): HastPluginDefinition {
  const prefix = base.replace(/\/$/, '');
  return {
    name: 'portfolio-base-link',
    element: {
      filter: ['a'],
      visit(node, ctx) {
        const href = node.properties?.href;
        if (!prefix || typeof href !== 'string' || !href.startsWith('/') || href.startsWith('//')) return;
        if (href === prefix || href.startsWith(`${prefix}/`)) return;
        ctx.setProperty(node, 'href', `${prefix}${href}`);
      },
    },
  };
}
