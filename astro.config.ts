import mdx from '@astrojs/mdx';
import { satteri } from '@astrojs/markdown-satteri';
import { defineConfig } from 'astro/config';
import {
  embedPlugin,
  imageSizePlugin,
  makeBaseLinkPlugin,
  makeDirectivePlugin,
  MARKDOWN_FEATURES,
  rawHtmlGuardPlugin,
} from './src/lib/markdown/plugins.ts';
import { getAudienceId, getContentDir, loadAudience, SITE_URL } from './src/lib/site-config.ts';
import { workVideos } from './src/lib/video-integration.ts';

const contentDir = getContentDir();
const audienceId = getAudienceId();
const audience = loadAudience(contentDir, audienceId);

export default defineConfig({
  site: SITE_URL,
  base: audience.base,
  outDir: `./dist/${audienceId}`,
  trailingSlash: 'always',
  build: { format: 'directory' },
  markdown: {
    processor: satteri({
      features: MARKDOWN_FEATURES,
      mdastPlugins: [makeDirectivePlugin(audience.base), imageSizePlugin],
      hastPlugins: [rawHtmlGuardPlugin, embedPlugin, makeBaseLinkPlugin(audience.base)],
    }),
  },
  integrations: [mdx(), workVideos({ contentDir, base: audience.base })],
  vite: {
    // コンテンツのリポジトリはプロジェクトの外にあるので、開発サーバーから読めるようにする
    server: { fs: { allow: ['.', contentDir] } },
  },
});
