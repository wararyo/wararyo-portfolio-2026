// ページから使うサイトのデータ。公開先に載せる作品の一覧と、公開先の設定をまとめて用意する。
// 検証（validate.ts）はここで一度だけ行い、問題があればビルドを止める。

import { getCollection, type CollectionEntry } from 'astro:content';
import { CAPABILITIES } from '../data/capabilities.ts';
import { reportIssues, validateAudience } from './content/validate.ts';
import { getAudienceId, getContentDir, isLenient, listAudiences, loadAudience, PUBLIC_AUDIENCE } from './site-config.ts';
import { archiveWorks, filterForAudience, sortByDateDesc } from './works.ts';

export type Work = CollectionEntry<'works'>;

type SiteData = {
  audienceId: string;
  isPrivate: boolean;
  works: Work[];
  featured: Work[];
  archive: Work[];
  capabilities: Array<(typeof CAPABILITIES)[number] & { usedIn: Work[] }>;
};

let cache: Promise<SiteData> | undefined;

export function getSiteData(): Promise<SiteData> {
  cache ??= load();
  return cache;
}

async function load(): Promise<SiteData> {
  const contentDir = getContentDir();
  const audienceId = getAudienceId();
  const audience = loadAudience(contentDir, audienceId);
  const allWorks = await getCollection('works');
  const works = sortByDateDesc(filterForAudience(allWorks, audienceId, import.meta.env.DEV));

  reportIssues(
    validateAudience(audience, allWorks, works, listAudiences(contentDir), isLenient()),
    `公開先 ${audienceId}`,
  );

  const byId = new Map(works.map((w) => [w.id, w]));
  const pick = (slugs: readonly string[]) => slugs.map((s) => byId.get(s)).filter((w): w is Work => !!w);
  const featured = pick(audience.featured);

  return {
    audienceId,
    isPrivate: audienceId !== PUBLIC_AUDIENCE,
    works,
    featured,
    archive: archiveWorks(works, featured.map((w) => w.id)),
    capabilities: CAPABILITIES.map((c) => ({ ...c, usedIn: pick(audience.usedIn[c.id] ?? []) })),
  };
}
