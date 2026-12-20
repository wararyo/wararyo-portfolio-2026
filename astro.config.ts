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
import { getAudienceId, getBaseOverride, getContentDir, loadAudience, SITE_URL } from './src/lib/site-config.ts';
import { workVideos } from './src/lib/video-integration.ts';

const contentDir = getContentDir();
const audienceId = getAudienceId();
const audience = loadAudience(contentDir, audienceId);
const base = getBaseOverride() ?? audience.base;

export default defineConfig({
  site: SITE_URL,
  base,
  outDir: `./dist/${process.env.SITE_OUT_DIR?.trim() || audienceId}`,
  trailingSlash: 'always',
  build: { format: 'directory' },
  markdown: {
    processor: satteri({
      features: MARKDOWN_FEATURES,
      mdastPlugins: [makeDirectivePlugin(base), imageSizePlugin],
      hastPlugins: [rawHtmlGuardPlugin, embedPlugin, makeBaseLinkPlugin(base)],
    }),
  },
  integrations: [mdx(), workVideos({ contentDir, base })],
  vite: {
    // コンテンツのリポジトリはプロジェクトの外にあるので、開発サーバーから読めるようにする
    server: { fs: { allow: ['.', contentDir] } },
  },
});
