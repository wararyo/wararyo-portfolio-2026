// ビルド後の検査（実装計画4.3）。1つでも失敗したら終了コード1で終わり、公開しない。
//
//   node scripts/verify-build.ts
//
// dist/<id>/ を、CONTENT_DIR のコンテンツと突き合わせて確かめる。
// - Privateの内容の漏れ: Public の出力に、Public に載らない作品や PrivateのFeatured の内容が入っていない
// - 下書きの漏れ: どの出力にも、下書きの作品が入っていない
// - 内部リンク: href・src・srcset が出力の中の実在するファイルを指す。Private は自分の場所の外を指さない
// - メタデータ: title（重複なし）、description、canonical、OGP がある。OGPの画像が実在する
// - sitemap・robots・.htaccess・noindex: Public と Private で正しく出し分けている

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, extname, join, posix, relative, sep } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { getContentDir, listAudiences, loadAudience, PUBLIC_AUDIENCE, SITE_URL } from '../src/lib/site-config.ts';

type Work = { slug: string; title: string; audience: string[]; draft: boolean; bodyLines: string[] };

const contentDir = getContentDir();
const errors: string[] = [];
const fail = (msg: string) => errors.push(msg);

const TEXT_EXT = new Set(['.html', '.js', '.mjs', '.css', '.xml', '.txt', '.json', '.webmanifest', '.svg']);

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** 本文の中で、漏れの手がかりにする行（短すぎる行や記法だけの行は除く） */
function distinctiveLines(body: string): string[] {
  return body
    .split('\n')
    .map((l) => l.replace(/^#+\s*|^[-*]\s+|^>\s*/g, '').trim())
    .filter((l) => l.length >= 12 && !l.startsWith('![') && !/^https?:\/\//.test(l) && !l.includes('](') && !/[*_`<>]/.test(l));
}

function loadWorks(): Work[] {
  const dir = join(contentDir, 'works');
  return readdirSync(dir)
    .filter((slug) => statSync(join(dir, slug)).isDirectory())
    .map((slug) => {
      const file = ['index.md', 'index.mdx'].map((f) => join(dir, slug, f)).find(existsSync);
      if (!file) throw new Error(`works/${slug}: index.md がない`);
      const src = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
      const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(src);
      if (!m) throw new Error(`works/${slug}: frontmatter がない`);
      const fm = parseYaml(m[1]) ?? {};
      return {
        slug,
        title: String(fm.title ?? ''),
        audience: Array.isArray(fm.audience) ? fm.audience.map(String) : [PUBLIC_AUDIENCE],
        draft: fm.draft === true,
        bodyLines: distinctiveLines(m[2]),
      };
    });
}

/** 出力に含まれてはいけない文字列の一覧 */
function forbiddenStrings(work: Work): string[] {
  return [`/${work.slug}/`, work.title, ...work.bodyLines].filter((s) => s.length > 0);
}

function readText(file: string): string | undefined {
  return TEXT_EXT.has(extname(file).toLowerCase()) || basename(file) === '.htaccess' ? readFileSync(file, 'utf8') : undefined;
}

function checkNoLeak(outDir: string, label: string, works: Work[], extraStrings: string[], extraFileNames: string[]) {
  const files = walk(outDir);
  for (const file of files) {
    const rel = relative(outDir, file).split(sep).join('/');
    for (const name of extraFileNames) {
      if (basename(file).includes(name)) fail(`${label}: ${rel} は PrivateのFeatured のファイル（${name}）`);
    }
    const text = readText(file);
    for (const work of works) {
      if (rel.split('/').includes(work.slug)) fail(`${label}: ${rel} は載せない作品「${work.slug}」のファイル`);
      if (text === undefined) continue;
      for (const s of forbiddenStrings(work)) {
        if (text.includes(s)) fail(`${label}: ${rel} に、載せない作品「${work.slug}」の内容（${s.slice(0, 40)}）がある`);
      }
    }
    if (text !== undefined) {
      for (const s of extraStrings) {
        if (text.includes(s)) fail(`${label}: ${rel} に、Publicに出してはいけない文字列（${s.slice(0, 40)}）がある`);
      }
    }
  }
}

const attrRe = /\s(href|src|srcset|content)="([^"]*)"/g;

function checkHtml(outDir: string, id: string, base: string) {
  const htmlFiles = walk(outDir).filter((f) => f.endsWith('.html'));
  const titles = new Map<string, string>();
  const siteBase = new URL(base, SITE_URL).href;

  for (const file of htmlFiles) {
    const rel = relative(outDir, file).split(sep).join('/');
    const html = readFileSync(file, 'utf8');
    const where = `${id}: ${rel}`;
    const pagePath = base + (rel === 'index.html' ? '' : rel.replace(/index\.html$/, ''));

    // メタデータ
    const title = /<title>([^<]*)<\/title>/.exec(html)?.[1];
    if (!title) fail(`${where}: <title> がない`);
    else if (titles.has(title)) fail(`${where}: <title>「${title}」が ${titles.get(title)} と重複している`);
    else titles.set(title, rel);
    if (!/<meta name="description" content="[^"]+"/.test(html)) fail(`${where}: description がない`);
    const canonical = /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1];
    if (!canonical && rel !== '404.html') fail(`${where}: canonical がない`);
    else if (canonical && !canonical.startsWith(siteBase)) fail(`${where}: canonical（${canonical}）がこの公開先の場所の外を指している`);
    for (const prop of ['og:title', 'og:description', 'og:image']) {
      if (!new RegExp(`<meta property="${prop}" content="[^"]+"`).test(html)) fail(`${where}: ${prop} がない`);
    }
    const ogImage = /<meta property="og:image" content="([^"]+)"/.exec(html)?.[1];
    if (ogImage) checkInternal(ogImage, where, 'og:image');

    const noindex = /<meta name="robots" content="noindex, nofollow"/.test(html);
    if (id === PUBLIC_AUDIENCE && noindex) fail(`${where}: Public なのに noindex がある`);
    if (id !== PUBLIC_AUDIENCE && !noindex) fail(`${where}: Private なのに noindex がない`);

    // 内部リンク
    for (const m of html.matchAll(attrRe)) {
      const [, attr, value] = m;
      if (attr === 'content') continue;
      const urls = attr === 'srcset' ? value.split(',').map((s) => s.trim().split(/\s+/)[0]) : [value];
      for (const url of urls) checkInternal(url, where, attr, pagePath);
    }
  }

  function checkInternal(url: string, where: string, attr: string, pagePath = base) {
    const decoded = url.replace(/&amp;/g, '&');
    if (!decoded || decoded.startsWith('#') || /^(mailto|tel|data|javascript):/i.test(decoded)) return;
    let path: string;
    if (/^https?:\/\//.test(decoded)) {
      if (!decoded.startsWith(new URL(SITE_URL).origin)) return; // 外部のサイト
      path = new URL(decoded).pathname;
    } else if (decoded.startsWith('/')) {
      path = decoded;
    } else {
      path = posix.join(pagePath, decoded);
    }
    path = decodeURI(path.split(/[?#]/)[0]);
    if (!path.startsWith(base)) {
      fail(`${where}: ${attr}「${url}」がこの公開先の場所（${base}）の外を指している`);
      return;
    }
    const local = join(outDir, ...path.slice(base.length).split('/').filter(Boolean));
    const ok = path.endsWith('/') ? existsSync(join(local, 'index.html')) : existsSync(local) || existsSync(join(local, 'index.html'));
    if (!ok) fail(`${where}: ${attr}「${url}」の先にファイルがない`);
  }
}

// ---------------------------------------------------------------------------

const works = loadWorks();
const audienceIds = listAudiences(contentDir);
const privateFeaturedDir = join(contentDir, 'private-featured');
const privateFeaturedFiles = walk(privateFeaturedDir).map((f) => basename(f)).filter((n) => !n.startsWith('.'));
const privateBases = audienceIds.filter((id) => id !== PUBLIC_AUDIENCE).map((id) => loadAudience(contentDir, id).base);

for (const id of audienceIds) {
  const audience = loadAudience(contentDir, id);
  const outDir = join('dist', id);
  if (!existsSync(join(outDir, 'index.html'))) {
    fail(`${id}: dist/${id}/ にビルドの出力がない`);
    continue;
  }
  const drafts = works.filter((w) => w.draft);
  checkNoLeak(outDir, id, drafts, [], []);
  if (id === PUBLIC_AUDIENCE) {
    const hidden = works.filter((w) => !w.draft && !w.audience.includes(PUBLIC_AUDIENCE));
    checkNoLeak(outDir, id, hidden, privateBases, privateFeaturedFiles);
    if (!existsSync(join(outDir, 'sitemap.xml'))) fail(`${id}: sitemap.xml がない`);
    if (!existsSync(join(outDir, 'robots.txt'))) fail(`${id}: robots.txt がない`);
    if (existsSync(join(outDir, '.htaccess')) && /AuthType/.test(readFileSync(join(outDir, '.htaccess'), 'utf8'))) {
      fail(`${id}: Public に Basic認証の .htaccess がある`);
    }
  } else {
    if (existsSync(join(outDir, 'sitemap.xml'))) fail(`${id}: Private に sitemap.xml がある`);
    if (existsSync(join(outDir, 'robots.txt'))) fail(`${id}: Private に robots.txt がある`);
    const htaccess = join(outDir, '.htaccess');
    if (!existsSync(htaccess)) fail(`${id}: .htaccess がない`);
    else {
      const text = readFileSync(htaccess, 'utf8');
      if (!/AuthType Basic/.test(text) || !/Require valid-user/.test(text)) fail(`${id}: .htaccess に Basic認証の設定がない`);
      if (!/X-Robots-Tag "noindex, nofollow"/.test(text)) fail(`${id}: .htaccess に X-Robots-Tag がない`);
      if (/HTPASSWD_PATH\/is\/not\/set/.test(text)) console.warn(`${id}: .htaccess の AuthUserFile が仮の値（HTPASSWD_PATH を指定していない）。公開には使えない`);
    }
  }
  checkHtml(outDir, id, audience.base);
}

if (errors.length) {
  console.error(`\nビルド後の検査: 失敗 ${errors.length}件`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}
console.log(`\nビルド後の検査: すべて通った（公開先 ${audienceIds.join('、')}、作品 ${works.length}件）`);
