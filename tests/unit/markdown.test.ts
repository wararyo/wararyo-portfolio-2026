import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { markdownToHtml } from 'satteri';
import { describe, expect, it } from 'vitest';
import { parseEmbedUrl } from '../../src/lib/markdown/embed.ts';
import {
  embedPlugin,
  imageSizePlugin,
  makeBaseLinkPlugin,
  makeDirectivePlugin,
  MARKDOWN_FEATURES,
  rawHtmlGuardPlugin,
} from '../../src/lib/markdown/plugins.ts';
import { readMp4Size } from '../../src/lib/video.ts';

const worksDir = join(process.cwd(), 'fixtures', 'content', 'works');
// 本文の動画の場所は、作品のファイルの場所から決まる
const gadgetFile = pathToFileURL(join(worksDir, 'sample-gadget', 'index.md'));

async function render(md: string, base = '/', fileURL: URL | undefined = gadgetFile) {
  const r = await markdownToHtml(md, {
    features: MARKDOWN_FEATURES,
    fileURL,
    mdastPlugins: [makeDirectivePlugin(base), imageSizePlugin],
    hastPlugins: [rawHtmlGuardPlugin, embedPlugin, makeBaseLinkPlugin(base)],
  });
  return typeof r === 'string' ? r : r.html;
}

describe('埋め込みのURLの読み取り', () => {
  it('YouTube', () => {
    expect(parseEmbedUrl('https://www.youtube.com/watch?v=abcdefg')).toEqual({ type: 'youtube', id: 'abcdefg' });
    expect(parseEmbedUrl('https://www.youtube.com/watch?v=abcdefg&t=195')).toEqual({ type: 'youtube', id: 'abcdefg', start: 195 });
    expect(parseEmbedUrl('https://youtu.be/abcdefg')).toEqual({ type: 'youtube', id: 'abcdefg' });
  });
  it('SoundCloud', () => {
    expect(parseEmbedUrl('https://soundcloud.com/a/b')).toEqual({ type: 'soundcloud', url: 'https://soundcloud.com/a/b' });
  });
  it('対象外', () => {
    expect(parseEmbedUrl('https://example.com/')).toBeNull();
    expect(parseEmbedUrl('not a url')).toBeNull();
  });
});

describe('本文の変換', () => {
  it('URLだけの行は、自動では再生しないプレーヤーになる', async () => {
    const html = await render('https://www.youtube.com/watch?v=abcdefg&t=30');
    expect(html).toContain('data-embed="youtube"');
    expect(html).toMatch(/<iframe[^>]*src="https:\/\/www\.youtube-nocookie\.com\/embed\/abcdefg\?enablejsapi=1&amp;start=30"/);
    expect(html).toContain('data-embed-autoplay-src="https://www.youtube-nocookie.com/embed/abcdefg?autoplay=1&amp;enablejsapi=1&amp;start=30"');
    expect(html).toContain('allow="autoplay; encrypted-media; picture-in-picture; fullscreen"');
  });

  it('文の中のURLや、リンクの文字がURLでないものは埋め込みにしない', async () => {
    expect(await render('動画は https://www.youtube.com/watch?v=abcdefg です')).not.toContain('data-embed');
    expect(await render('[動画](https://www.youtube.com/watch?v=abcdefg)')).not.toContain('data-embed');
  });

  it('本文に直接書いたHTMLはエラーにする', async () => {
    await expect(render('<iframe src="https://example.com"></iframe>')).rejects.toThrow(/直接HTMLを書かない/);
  });

  it('サイト内のリンクに base を付ける（外部のリンクとPublicはそのまま）', async () => {
    expect(await render('[a](/music/x/)', '/p/abc/')).toContain('href="/p/abc/music/x/"');
    expect(await render('[a](https://example.com/)', '/p/abc/')).toContain('href="https://example.com/"');
    expect(await render('[a](/music/x/)', '/')).toContain('href="/music/x/"');
  });
});

describe('本文の画像', () => {
  it('作品のフォルダーの画像には、最大の幅・高さを決めるための幅と縦横比を渡す', async () => {
    const html = await render('![説明](./demo-poster.png)');
    expect(html).toContain('class="content-image"');
    expect(html).toContain('style="--image-width: 320px; --image-ratio: 320 / 180"');
  });

  it('外部の画像と、見つからない画像には付けない', async () => {
    expect(await render('![説明](https://example.com/a.png)')).not.toContain('content-image');
    expect(await render('![説明](./none.png)')).not.toContain('content-image');
  });
});

describe('本文の動画（::video）', () => {
  it('操作ボタンあり・自動では再生しない <video> になり、作品のフォルダーの動画を _videos/<slug>/ で指す', async () => {
    const html = await render('::video[動画の説明]{src=./demo.mp4 poster=./demo-poster.png}');
    // 縦横比を渡す枠に包む（最大の幅・高さをCSSで決める）
    expect(html).toMatch(/^<div class="video-frame" style="--video-ratio: 320 \/ 180" data-video-frame="default">/);
    expect(html).toMatch(/<video class="video video--default" src="\/_videos\/sample-gadget\/demo\.mp4\?v=[0-9a-f]{8}"/);
    expect(html).toContain('width="320" height="180"');
    expect(html).toContain('aria-label="動画の説明"');
    expect(html).toMatch(/poster="\/_videos\/sample-gadget\/demo-poster\.png\?v=[0-9a-f]{8}"/);
    expect(html).toContain('controls');
    expect(html).toContain('preload="metadata"');
    expect(html).not.toMatch(/\s(muted|loop|autoplay)[\s=>]/);
    expect(html).toContain('>動画の説明</video>');
    // 中央の再生ボタンは、JSが見せるまで隠しておく
    expect(html).toMatch(/<button type="button" class="video-play" aria-label="動画の説明を再生" hidden>/);
  });

  it('loop はミュート・ループ（自動再生は scripts/videos.ts が行う）', async () => {
    const html = await render('::video[ループ]{src=./clip.mp4 loop}');
    expect(html).toContain('data-video="loop"');
    expect(html).toMatch(/\smuted[\s>]/);
    expect(html).toMatch(/\sloop[\s>]/);
    expect(html).toContain('preload="none"');
    expect(html).not.toContain('autoplay');
    expect(html).toContain('data-video-frame="loop"');
    expect(html).not.toContain('video-play');
  });

  it('Private の公開先では base が付く', async () => {
    expect(await render('::video[a]{src=./clip.mp4}', '/p/abc/')).toMatch(/src="\/p\/abc\/_videos\/sample-gadget\/clip\.mp4\?v=/);
  });

  it('書き方の間違いはビルドを止める', async () => {
    await expect(render('::video[a]{src=./none.mp4}')).rejects.toThrow(/見つからない/);
    await expect(render('::video[a]{src=../sample-private/private-clip.mp4}')).rejects.toThrow(/フォルダーの外/);
    await expect(render('::video[a]{src=./eyecatch.png}')).rejects.toThrow(/\.mp4/);
    await expect(render('::video[a]{src=https://example.com/a.mp4}')).rejects.toThrow(/相対パス/);
    await expect(render('::video{src=./clip.mp4}')).rejects.toThrow(/説明/);
    await expect(render('::video[a]{src=./clip.mp4 autoplay}')).rejects.toThrow(/autoplay/);
    await expect(render('::vidoe[a]{src=./clip.mp4}')).rejects.toThrow(/::vidoe/);
    await expect(render(':::note\nx\n:::')).rejects.toThrow(/:::note/);
  });

  it('文の中の「:」は、記法として読まずに元の文字のまま残す', async () => {
    expect(await render('時刻は10:30、注意:これは**文**。比:a[1]{x}')).toBe('<p>時刻は10:30、注意:これは<strong>文</strong>。比:a[1]{x}</p>\n');
  });
});

describe('MP4の大きさの読み取り', () => {
  it('映像のトラックの幅と高さを読む', () => {
    expect(readMp4Size(join(worksDir, 'sample-gadget', 'demo.mp4'))).toEqual({ width: 320, height: 180 });
    expect(readMp4Size(join(worksDir, 'sample-gadget', 'clip.mp4'))).toEqual({ width: 240, height: 240 });
  });
  it('回転して見せる動画（スマートフォンで縦に撮ったものなど）は、縦横を入れ替える', () => {
    expect(readMp4Size(join(process.cwd(), 'tests', 'unit', 'fixtures', 'rotated.mp4'))).toEqual({ width: 96, height: 160 });
  });
  it('MP4でなければエラー', () => {
    expect(() => readMp4Size(join(worksDir, 'sample-gadget', 'eyecatch.png'))).toThrow(/大きさを読めない/);
  });
});
