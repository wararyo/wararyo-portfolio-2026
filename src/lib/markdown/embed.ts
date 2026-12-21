// YouTube・SoundCloudの埋め込み。プレーヤー（iframe）を最初からHTMLに入れる（差分整理D43）。
// 自動では再生しない。音ありで自動再生してよいときだけ、作品のモーダルで再生を始める（src/scripts/embeds.ts）。

export type Embed = { type: 'youtube'; id: string; start?: number } | { type: 'soundcloud'; url: string };

/** 本文中のURLだけの行から、埋め込みを読み取る。対象でなければ null */
export function parseEmbedUrl(raw: string): Embed | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./, '').replace(/^m\./, '');
  const startParam = url.searchParams.get('t') ?? url.searchParams.get('start');
  const start = startParam ? Number.parseInt(startParam, 10) : undefined;
  const withStart = (id: string): Embed =>
    start && Number.isFinite(start) ? { type: 'youtube', id, start } : { type: 'youtube', id };

  if (host === 'youtube.com' && url.pathname === '/watch') {
    const id = url.searchParams.get('v');
    return id && /^[\w-]{6,}$/.test(id) ? withStart(id) : null;
  }
  if (host === 'youtu.be') {
    const id = url.pathname.slice(1);
    return /^[\w-]{6,}$/.test(id) ? withStart(id) : null;
  }
  if (host === 'soundcloud.com' || host === 'api.soundcloud.com') {
    return { type: 'soundcloud', url: url.toString() };
  }
  return null;
}

export type EmbedView = {
  type: Embed['type'];
  /** 最初に読み込むプレーヤーのURL（自動では再生しない） */
  playerUrl: string;
  /** 自動で再生を始めるときのプレーヤーのURL */
  autoplayUrl: string;
  /** iframe の title */
  title: string;
};

/** 埋め込みの表示に使う値。本文の変換（Markdownのプラグイン）と作品ページの両方で使う */
export function embedView(embed: Embed): EmbedView {
  if (embed.type === 'youtube') {
    const base = `https://www.youtube-nocookie.com/embed/${embed.id}`;
    // enablejsapi=1: 再生の状態をメッセージで受け取り、作品のモーダルで再生が始まったら BGM を止める（scripts/media-playback.ts）
    const params = `enablejsapi=1${embed.start ? `&start=${embed.start}` : ''}`;
    return {
      type: 'youtube',
      playerUrl: `${base}?${params}`,
      autoplayUrl: `${base}?autoplay=1&${params}`,
      title: 'YouTubeの動画',
    };
  }
  const base = `https://w.soundcloud.com/player/?url=${encodeURIComponent(embed.url)}`;
  return { type: 'soundcloud', playerUrl: base, autoplayUrl: `${base}&auto_play=true`, title: 'SoundCloudのプレーヤー' };
}

/** iframe の属性。.astro と hast で共通 */
export const EMBED_IFRAME_ALLOW = 'autoplay; encrypted-media; picture-in-picture; fullscreen';

/** 埋め込みのhastの要素（Markdownのプラグイン用） */
export function embedHast(embed: Embed) {
  const view = embedView(embed);
  return {
    type: 'element' as const,
    tagName: 'div',
    properties: { className: ['embed', `embed--${view.type}`], dataEmbed: view.type, dataEmbedAutoplaySrc: view.autoplayUrl },
    children: [
      {
        type: 'element' as const,
        tagName: 'iframe',
        properties: {
          src: view.playerUrl,
          title: view.title,
          allow: EMBED_IFRAME_ALLOW,
          allowFullScreen: true,
          referrerPolicy: 'strict-origin-when-cross-origin',
          loading: 'lazy',
        },
        children: [],
      },
    ],
  };
}
