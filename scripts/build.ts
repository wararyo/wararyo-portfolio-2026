// 公開先ごとのビルド（実装計画4.2）。
//
//   node scripts/build.ts                  Public だけをビルドする
//   node scripts/build.ts --audience <id>  指定した公開先をビルドする
//   node scripts/build.ts --all            audiences/ のすべての公開先をビルドし、最後にビルド後の検査を行う
//
// 1つの公開先をビルドするときに使えるオプション（--all とは一緒に使えない）:
//   --base <path>  公開先の設定の base の代わりに、この base でビルドする（例: /preview/）
//   --noindex      検索エンジンに載せない（全ページに noindex、sitemap と robots.txt を出さない、X-Robots-Tag）
//   --out <name>   出力のフォルダを dist/<name>/ にする（既定は公開先の id）
//   --verify       ビルドした出力を、同じ条件でビルド後の検査にかける
// 同じオプションを2回書いたときは、後のものを使う（npm run build:preview -- --base /x/ で上書きできる）。
//
// Private は、指定がなくても検索エンジンに載せず、.htaccess に Basic認証を書く。
// base がルート以外の出力の .htaccess には、404 のページと、上の階層の書き換えの規則を受け継がない設定を書く。

import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getContentDir, isSubBase, listAudiences, loadAudience, PUBLIC_AUDIENCE } from '../src/lib/site-config.ts';

const args = process.argv.slice(2);
const option = (name: string) => (args.includes(name) ? args[args.lastIndexOf(name) + 1] : undefined);
const fail = (msg: string): never => {
  console.error(msg);
  process.exit(1);
};

const contentDir = getContentDir();
const all = args.includes('--all');
const audienceArg = option('--audience');
const baseArg = option('--base');
const outArg = option('--out');
const noindexArg = args.includes('--noindex');
const verifyArg = args.includes('--verify');
const known = new Set(['--all', '--audience', '--base', '--out', '--noindex', '--verify', '--no-verify']);
for (const a of args) if (a.startsWith('--') && !known.has(a)) fail(`知らないオプション: ${a}`);

const allAudiences = listAudiences(contentDir);
if (all && (baseArg !== undefined || outArg !== undefined || noindexArg)) fail('--base・--out・--noindex は --all と一緒に使えない');
if (args.includes('--base') && (!baseArg || (baseArg !== '/' && !isSubBase(baseArg)))) {
  fail('--base には「/」で始まり「/」で終わるパスを指定してください。Git Bash では MSYS_NO_PATHCONV=1 を付ける');
}
if (args.includes('--out') && (!outArg || !/^[a-z0-9][a-z0-9-]*$/.test(outArg))) fail('--out には英小文字・数字・「-」のフォルダ名を指定する');

const audiences = all ? allAudiences : [audienceArg ?? PUBLIC_AUDIENCE];
const id0 = audiences[0];
if (outArg && outArg !== id0 && allAudiences.includes(outArg)) fail(`--out ${outArg} は、公開先 ${outArg} の出力と重なる`);
if (baseArg && baseArg !== '/') {
  // ほかの公開先の場所と重なると、送ったときに上書きしてしまう
  for (const other of allAudiences.filter((a) => a !== id0)) {
    const b = loadAudience(contentDir, other).base;
    if (b !== '/' && (b.startsWith(baseArg) || baseArg.startsWith(b))) fail(`--base ${baseArg} は、公開先 ${other} の場所と重なる`);
  }
}

type Built = { id: string; out: string; base: string; noindex: boolean };
const built: Built[] = [];

console.log(`コンテンツ: ${contentDir}`);
for (const id of audiences) {
  const audience = loadAudience(contentDir, id);
  const isPrivate = id !== PUBLIC_AUDIENCE;
  const base = baseArg ?? audience.base;
  const out = outArg ?? id;
  const noindex = isPrivate || noindexArg;
  console.log(`\n=== 公開先 ${id}（base: ${base}、出力: dist/${out}/${noindex ? '、noindex' : ''}）ビルド開始 ===`);
  const outDir = resolve('dist', out);
  rmSync(outDir, { recursive: true, force: true });

  const astroBin = resolve('node_modules', 'astro', 'bin', 'astro.mjs');
  const env: NodeJS.ProcessEnv = { ...process.env, CONTENT_DIR: contentDir, SITE_AUDIENCE: id, SITE_BASE: base, SITE_OUT_DIR: out };
  if (noindexArg) env.SITE_NOINDEX = '1';
  else delete env.SITE_NOINDEX;
  // --force: コンテンツの読み込みのキャッシュ（data-store.json）を使わない。Astro はキャッシュを、content.config.ts の
  // ファイルの中身が変わったときにしか捨てないので、そこから読み込むスキーマ（lib/content/schema.ts）だけを変えると、
  // 古いスキーマで読んだデータのままビルドしてしまう
  const result = spawnSync(process.execPath, [astroBin, 'build', '--force'], { stdio: 'inherit', env });
  if (result.status !== 0) {
    console.error(`公開先 ${id} のビルドに失敗しました`);
    process.exit(result.status ?? 1);
  }

  if (noindex) {
    // sitemap と robots.txt は置かない
    rmSync(join(outDir, 'sitemap.xml'), { force: true });
    rmSync(join(outDir, 'robots.txt'), { force: true });
  }
  const htaccess = htaccessFor({ base, noindex, auth: isPrivate });
  if (htaccess) writeFileSync(join(outDir, '.htaccess'), htaccess);
  built.push({ id, out, base, noindex });
}

if ((all || verifyArg) && !args.includes('--no-verify')) {
  const verifyArgs = all ? [] : ['--audience', id0, '--out', built[0].out, '--base', built[0].base, ...(noindexArg ? ['--noindex'] : [])];
  const verify = spawnSync(process.execPath, [resolve('scripts', 'verify-build.ts'), ...verifyArgs], {
    stdio: 'inherit',
    env: { ...process.env, CONTENT_DIR: contentDir },
  });
  process.exit(verify.status ?? 1);
}

/** 出力に置く .htaccess。置くものがなければ undefined */
function htaccessFor({ base, noindex, auth }: { base: string; noindex: boolean; auth: boolean }): string | undefined {
  const lines: string[] = [];
  if (auth) {
    const htpasswd = process.env.HTPASSWD_PATH?.trim();
    if (!htpasswd) {
      console.warn('HTPASSWD_PATH が指定されていないので、.htaccess の AuthUserFile は仮の値になります。公開には使えません。');
    }
    lines.push('AuthType Basic', 'AuthName "wararyo"', `AuthUserFile ${htpasswd || '/HTPASSWD_PATH/is/not/set'}`, 'Require valid-user', '');
  }
  if (noindex) {
    lines.push('<IfModule mod_headers.c>', '  Header set X-Robots-Tag "noindex, nofollow"', '</IfModule>', '');
  }
  if (base !== '/') {
    lines.push(
      '# 上の階層の .htaccess の RewriteRule を受け継がない',
      '<IfModule mod_rewrite.c>',
      '  RewriteEngine On',
      '</IfModule>',
      '',
      `ErrorDocument 404 ${base}404.html`,
      '',
    );
  }
  return lines.length ? ['# 自動生成ファイルにつき、手で直さないこと', ...lines].join('\n') : undefined;
}
