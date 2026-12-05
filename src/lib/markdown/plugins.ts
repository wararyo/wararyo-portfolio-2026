// 本文（Markdown）の変換に使う、Sätteri の hast プラグイン（実装計画1-5）。

import { fileURLToPath } from 'node:url';
import type { HastPluginDefinition } from 'satteri';
import { embedHast, parseEmbedUrl } from './embed.ts';

/**
 * URLだけの段落（YouTube・SoundCloud）を、押すと読み込む埋め込みに置き換える。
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
