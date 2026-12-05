import { defineCollection } from 'astro:content';
import { pathToFileURL } from 'node:url';
import { glob } from 'astro/loaders';
import { makeWorkSchema } from './lib/content/schema.ts';
import { getContentDir } from './lib/site-config.ts';

// 作品: CONTENT_DIR/works/<slug>/index.md(x)。idはフォルダ名（slug）
const works = defineCollection({
  loader: glob({
    pattern: '*/index.{md,mdx}',
    // Windowsの絶対パスはURLとして渡す（文字列だとドライブ名がURLのスキームと解釈される）
    base: pathToFileURL(`${getContentDir()}/works/`),
    generateId: ({ entry }) => entry.split('/')[0],
  }),
  schema: ({ image }) => makeWorkSchema(image),
});

export const collections = { works };
