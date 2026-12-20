// ページから使うサイトのデータ。公開先に載せる作品の一覧と、公開先の設定をまとめて用意する。
// 検証（validate.ts）はここで一度だけ行い、問題があればビルドを止める。

import { getCollection, type CollectionEntry } from 'astro:content';
import { CAPABILITIES } from '../data/capabilities.ts';
import { reportIssues, validateAudience } from './content/validate.ts';
import { getAudienceId, getContentDir, isLenient, isNoindexRequested, listAudiences, loadAudience, PUBLIC_AUDIENCE } from './site-config.ts';
import { archiveWorks, filterForAudience, sortByDateDesc } from './works.ts';

export type Work = CollectionEntry<'works'>;
export type FeaturedCardData = CollectionEntry<'featuredPublic'>['data'];
export type FeaturedItem = { work: Work; card: FeaturedCardData | undefined; isPrivateCard: boolean };

type SiteData = {
  audienceId: string;
  isPrivate: boolean;
  /** 検索エンジンに載せないか（Private と、--noindex を指定したビルド） */
  noindex: boolean;
  works: Work[];
  featured: FeaturedItem[];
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
  const featuredWorks = pick(audience.featured);

  // Featured の紹介文: Private のビルドでは Private 用を優先し、なければ Public 用を使う
  const publicCards = new Map((await getCollection('featuredPublic')).map((e) => [e.id, e.data]));
  const privateCards = new Map((await getCollection('featuredPrivate')).map((e) => [e.id, e.data]));
  const featured: FeaturedItem[] = featuredWorks.map((work) => {
    const privateCard = audienceId === PUBLIC_AUDIENCE ? undefined : privateCards.get(work.id);
    return { work, card: privateCard ?? publicCards.get(work.id), isPrivateCard: !!privateCard };
  });

  return {
    audienceId,
    isPrivate: audienceId !== PUBLIC_AUDIENCE,
    noindex: audienceId !== PUBLIC_AUDIENCE || isNoindexRequested(),
    works,
    featured,
    archive: archiveWorks(works, featuredWorks.map((w) => w.id)),
    capabilities: CAPABILITIES.map((c) => ({ ...c, usedIn: pick(audience.usedIn[c.id] ?? []) })),
  };
}
