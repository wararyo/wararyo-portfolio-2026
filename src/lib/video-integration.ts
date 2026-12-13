// 自前で置く動画を、作品のフォルダーから配信する（差分整理D44、lib/video.ts）。
//
// - 開発サーバー: `<base>_videos/<slug>/<ファイル>` を、CONTENT_DIR/works/<slug>/<ファイル> から返す。
// - ビルド: 出力のHTMLが参照している `_videos/` のファイルだけを、出力へコピーする。
//   参照されていないもの（その公開先に載せない作品の動画）はコピーしない。

import type { AstroIntegration } from 'astro';
import { copyFileSync, createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POSTER_EXTENSIONS, VIDEO_DIR, VIDEO_EXTENSIONS } from './video.ts';

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
};

/** `_videos/` からの位置（「<slug>/<ファイル>」）を、作品のフォルダーの中のファイルにする。外を指すもの・対象外の種類は undefined */
function sourceOf(worksDir: string, path: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return undefined;
  }
  const file = resolve(worksDir, decoded);
  const rel = relative(worksDir, file);
  if (!rel || rel.startsWith('..') || rel.split(sep).length < 2) return undefined;
  const ext = extname(file).toLowerCase();
  if (!VIDEO_EXTENSIONS.includes(ext) && !POSTER_EXTENSIONS.includes(ext)) return undefined;
  return file;
}

/** Range（動画の途中からの読み込み。Safari は動画の再生に必須）に対応して返す */
function sendFile(file: string, range: string | undefined, res: ServerResponse) {
  const size = statSync(file).size;
  res.setHeader('Content-Type', MIME[extname(file).toLowerCase()] ?? 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  const m = range && /^bytes=(\d*)-(\d*)$/.exec(range);
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start >= size || start > end) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${size}`);
      res.end();
      return;
    }
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
    res.setHeader('Content-Length', String(end - start + 1));
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.setHeader('Content-Length', String(size));
  createReadStream(file).pipe(res);
}

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function workVideos(options: { contentDir: string; base: string }): AstroIntegration {
  const worksDir = join(options.contentDir, 'works');
  const prefix = `${options.base.endsWith('/') ? options.base : `${options.base}/`}${VIDEO_DIR}/`;
  return {
    name: 'portfolio-work-videos',
    hooks: {
      'astro:config:setup': ({ updateConfig }) => {
        updateConfig({
          vite: {
            plugins: [
              {
                name: 'portfolio-work-videos-dev',
                configureServer(server) {
                  server.middlewares.use((req, res, next) => {
                    const url = req.url?.split(/[?#]/)[0];
                    if (!url?.startsWith(prefix) || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
                    const file = sourceOf(worksDir, url.slice(prefix.length));
                    if (!file || !existsSync(file)) {
                      res.statusCode = 404;
                      res.end();
                      return;
                    }
                    sendFile(file, req.headers.range, res);
                  });
                },
              },
            ],
          },
        });
      },
      'astro:build:done': ({ dir, logger }) => {
        const outDir = fileURLToPath(dir);
        const pattern = new RegExp(`${escapeRegExp(prefix)}([^"'?#\\s)<>]+)`, 'g');
        const paths = new Set<string>();
        for (const html of walk(outDir).filter((f) => f.endsWith('.html'))) {
          for (const m of readFileSync(html, 'utf8').matchAll(pattern)) paths.add(m[1]);
        }
        for (const path of paths) {
          const file = sourceOf(worksDir, path);
          if (!file || !existsSync(file)) throw new Error(`出力のHTMLが参照している ${prefix}${path} の元のファイルがない`);
          const dest = join(outDir, VIDEO_DIR, ...decodeURIComponent(path).split('/'));
          mkdirSync(dirname(dest), { recursive: true });
          copyFileSync(file, dest);
        }
        if (paths.size) logger.info(`作品の動画とポスター画像を ${paths.size}件コピーした（${VIDEO_DIR}/）`);
      },
    },
  };
}
