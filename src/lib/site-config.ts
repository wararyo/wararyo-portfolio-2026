// ビルドの設定（コンテンツの場所、公開先）を環境変数から決める。
// astro.config.ts、コンテンツコレクション、scripts/ の各スクリプトから共通で使う。
// Node.js の型の除去（type stripping）でも動くよう、型注釈以外のTypeScriptの構文は使わない。

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';

export const SITE_URL = 'https://work.wararyo.com';
export const PUBLIC_AUDIENCE = 'public';

// ビルドの途中ではこのファイルがまとめ直されて別の場所から読まれるので、import.meta.url ではなく
// 作業ディレクトリ（npm のスクリプトはプロジェクトの直下で動く）を基準にする
const projectRoot = process.cwd();

/** コンテンツのリポジトリの場所。未指定ならテスト用のダミーの作品 */
export function getContentDir(): string {
  const dir = process.env.CONTENT_DIR?.trim();
  return dir ? resolve(dir) : join(projectRoot, 'fixtures', 'content');
}

/** ビルドする公開先のid */
export function getAudienceId(): string {
  return process.env.SITE_AUDIENCE?.trim() || PUBLIC_AUDIENCE;
}

/** 本番のルート以外に置く base として正しいか（「/」で始まり「/」で終わる、ルート以外のパス） */
export function isSubBase(base: string): boolean {
  return /^\/[A-Za-z0-9/_-]+\/$/.test(base) && !base.includes('//');
}

/** 公開先の設定の base の代わりに使う base（SITE_BASE、scripts/build.ts の --base）。指定がなければ undefined */
export function getBaseOverride(): string | undefined {
  const base = process.env.SITE_BASE?.trim();
  if (!base) return undefined;
  if (base !== '/' && !isSubBase(base)) throw new AudienceConfigError(`SITE_BASE は「/」で始まり「/」で終わるパスにする: ${base}`);
  return base;
}

/** 検索エンジンに載せないビルドか（SITE_NOINDEX=1、scripts/build.ts の --noindex）。Private は指定がなくても載せない */
export function isNoindexRequested(): boolean {
  return process.env.SITE_NOINDEX === '1';
}

/** コンテンツの不足（ひとことの説明や代替テキストが空、存在しない作品への参照）を、エラーではなく警告にするか */
export function isLenient(): boolean {
  return process.env.CONTENT_LENIENT === '1';
}

export type AudienceConfig = {
  id: string;
  /** サイトの基準のパス。Publicは「/」、Privateは「/p/…/」のような推測できない場所 */
  base: string;
  /** Featuredに並べる作品のslug */
  featured: string[];
  /** Capabilitiesの項目のidごとの「Used in」の作品のslug */
  usedIn: Record<string, string[]>;
};

export class AudienceConfigError extends Error {}

/** `audiences/<id>.yaml` を読み、形を検証する */
export function loadAudience(contentDir: string, id: string): AudienceConfig {
  const file = join(contentDir, 'audiences', `${id}.yaml`);
  if (!existsSync(file)) throw new AudienceConfigError(`公開先の設定がない: ${file}`);
  const raw = parseYaml(readFileSync(file, 'utf8')) ?? {};
  const where = `audiences/${id}.yaml`;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new AudienceConfigError(`${where}: 形が正しくない`);

  const known = new Set(['base', 'featured', 'usedIn']);
  for (const key of Object.keys(raw)) {
    if (!known.has(key)) throw new AudienceConfigError(`${where}: 知らない項目「${key}」`);
  }

  let base = '/';
  if (id !== PUBLIC_AUDIENCE) {
    if (typeof raw.base !== 'string' || !isSubBase(raw.base)) {
      throw new AudienceConfigError(`${where}: base は「/」で始まり「/」で終わる、ルート以外のパスにする`);
    }
    base = raw.base;
  } else if (raw.base !== undefined && raw.base !== '/') {
    throw new AudienceConfigError(`${where}: Public の base は省略するか「/」にする`);
  }

  const featured = raw.featured ?? [];
  if (!Array.isArray(featured) || featured.some((s: unknown) => typeof s !== 'string')) {
    throw new AudienceConfigError(`${where}: featured は作品のslugの配列にする`);
  }
  const usedIn = raw.usedIn ?? {};
  if (typeof usedIn !== 'object' || Array.isArray(usedIn)) {
    throw new AudienceConfigError(`${where}: usedIn は「項目のid: 作品のslugの配列」にする`);
  }
  for (const [key, list] of Object.entries(usedIn)) {
    if (!Array.isArray(list) || list.some((s: unknown) => typeof s !== 'string')) {
      throw new AudienceConfigError(`${where}: usedIn.${key} は作品のslugの配列にする`);
    }
  }
  return { id, base, featured, usedIn: usedIn as Record<string, string[]> };
}

/** `audiences/` に定義されたすべての公開先のid。Public を先頭にする */
export function listAudiences(contentDir: string): string[] {
  const dir = join(contentDir, 'audiences');
  const ids = readdirSync(dir)
    .filter((f) => f.endsWith('.yaml'))
    .map((f) => f.slice(0, -'.yaml'.length));
  if (!ids.includes(PUBLIC_AUDIENCE)) throw new AudienceConfigError(`${dir}: public.yaml がない`);
  return [PUBLIC_AUDIENCE, ...ids.filter((id) => id !== PUBLIC_AUDIENCE).sort()];
}
