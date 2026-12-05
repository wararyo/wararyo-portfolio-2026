import { defineCollection } from 'astro:content';
import { pathToFileURL } from 'node:url';
import { glob } from 'astro/loaders';
import { filterByAudience } from './lib/content/audience-loader.ts';
import { makeFeaturedSchema, makeWorkSchema } from './lib/content/schema.ts';
import { getAudienceId, getContentDir, listAudiences, PUBLIC_AUDIENCE } from './lib/site-config.ts';

const contentDir = getContentDir();
// Windowsの絶対パスはURLとして渡す（文字列だとドライブ名がURLのスキームと解釈される）
const contentUrl = (sub: string) => pathToFileURL(`${contentDir}/${sub}/`);
const byFolder = ({ entry }: { entry: string }) => entry.split('/')[0];

// 作品: CONTENT_DIR/works/<slug>/index.md(x)。idはフォルダ名（slug）。
// その公開先に載せない作品は、読み込みの段階で取り除く（画像が出力に紛れ込まないように）
const works = defineCollection({
  loader: filterByAudience(glob({ pattern: '*/index.{md,mdx}', base: contentUrl('works'), generateId: byFolder }), {
    audienceId: getAudienceId(),
    knownAudiences: listAudiences(contentDir),
    includeDrafts: import.meta.env.DEV,
  }),
  schema: ({ image }) => makeWorkSchema(image),
});

// Public の Featured: このリポジトリの src/featured/<slug>/featured.yaml
const featuredPublic = defineCollection({
  loader: glob({ pattern: '*/featured.yaml', base: './src/featured', generateId: byFolder }),
  schema: ({ image }) => makeFeaturedSchema(image),
});

// Private の Featured: CONTENT_DIR/private-featured/<slug>/featured.yaml。
// Public のビルドでは一切読み込まない（画像や文字列が Public の出力に紛れ込まないように）
const featuredPrivate = defineCollection({
  loader: glob({
    pattern: getAudienceId() === PUBLIC_AUDIENCE ? '__never_in_public_builds__/*.yaml' : '*/featured.yaml',
    base: contentUrl('private-featured'),
    generateId: byFolder,
  }),
  schema: ({ image }) => makeFeaturedSchema(image),
});

export const collections = { works, featuredPublic, featuredPrivate };
