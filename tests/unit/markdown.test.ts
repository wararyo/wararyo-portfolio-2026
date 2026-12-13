import { markdownToHtml } from 'satteri';
import { describe, expect, it } from 'vitest';
import { parseEmbedUrl } from '../../src/lib/markdown/embed.ts';
import { embedPlugin, makeBaseLinkPlugin, rawHtmlGuardPlugin } from '../../src/lib/markdown/plugins.ts';

async function render(md: string, base = '/') {
  const r = await markdownToHtml(md, { hastPlugins: [rawHtmlGuardPlugin, embedPlugin, makeBaseLinkPlugin(base)] });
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
    expect(html).toMatch(/<iframe[^>]*src="https:\/\/www\.youtube-nocookie\.com\/embed\/abcdefg\?start=30"/);
    expect(html).toContain('data-embed-autoplay-src="https://www.youtube-nocookie.com/embed/abcdefg?autoplay=1&amp;start=30"');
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
