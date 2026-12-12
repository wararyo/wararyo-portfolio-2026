// 公開先ごとのビルド（実装計画4.2）。
//
//   node scripts/build.ts                  Public だけをビルドする
//   node scripts/build.ts --audience <id>  指定した公開先をビルドする
//   node scripts/build.ts --all            audiences/ のすべての公開先をビルドし、最後にビルド後の検査を行う
//
// 出力は dist/<id>/。Private のビルドでは、sitemap と robots.txt を消し、.htaccess（Basic認証）を書き出す。

import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { getContentDir, listAudiences, loadAudience, PUBLIC_AUDIENCE } from '../src/lib/site-config.ts';

const args = process.argv.slice(2);
const contentDir = getContentDir();
const all = args.includes('--all');
const audienceArg = args.includes('--audience') ? args[args.indexOf('--audience') + 1] : undefined;
const audiences = all ? listAudiences(contentDir) : [audienceArg ?? PUBLIC_AUDIENCE];

console.log(`コンテンツ: ${contentDir}`);
for (const id of audiences) {
  const audience = loadAudience(contentDir, id);
  console.log(`\n=== 公開先 ${id}（base: ${audience.base}）をビルドする ===`);
  const outDir = resolve('dist', id);
  rmSync(outDir, { recursive: true, force: true });

  const astroBin = resolve('node_modules', 'astro', 'bin', 'astro.mjs');
  // --force: コンテンツの読み込みのキャッシュ（data-store.json）を使わない。Astro はキャッシュを、content.config.ts の
  // ファイルの中身が変わったときにしか捨てないので、そこから読み込むスキーマ（lib/content/schema.ts）だけを変えると、
  // 古いスキーマで読んだデータのままビルドしてしまう
  const result = spawnSync(process.execPath, [astroBin, 'build', '--force'], {
    stdio: 'inherit',
    env: { ...process.env, CONTENT_DIR: contentDir, SITE_AUDIENCE: id },
  });
  if (result.status !== 0) {
    console.error(`公開先 ${id} のビルドに失敗した`);
    process.exit(result.status ?? 1);
  }

  if (id !== PUBLIC_AUDIENCE) {
    // Private: sitemap と robots.txt は置かない。Basic認証と検索エンジン避けの .htaccess を書き出す
    rmSync(join(outDir, 'sitemap.xml'), { force: true });
    rmSync(join(outDir, 'robots.txt'), { force: true });
    writeFileSync(join(outDir, '.htaccess'), privateHtaccess(audience.base));
  }
}

if (all && !args.includes('--no-verify')) {
  const verify = spawnSync(process.execPath, [resolve('scripts', 'verify-build.ts')], {
    stdio: 'inherit',
    env: { ...process.env, CONTENT_DIR: contentDir },
  });
  process.exit(verify.status ?? 1);
}

function privateHtaccess(base: string): string {
  const htpasswd = process.env.HTPASSWD_PATH?.trim();
  if (!htpasswd) {
    console.warn('HTPASSWD_PATH が指定されていないので、.htaccess の AuthUserFile は仮の値になる（公開には使えない）');
  }
  return [
    '# scripts/build.ts が書き出した。手で直さない',
    'AuthType Basic',
    'AuthName "wararyo"',
    `AuthUserFile ${htpasswd || '/HTPASSWD_PATH/is/not/set'}`,
    'Require valid-user',
    '',
    '<IfModule mod_headers.c>',
    '  Header set X-Robots-Tag "noindex, nofollow"',
    '</IfModule>',
    '',
    `ErrorDocument 404 ${base}404.html`,
    '',
  ].join('\n');
}
