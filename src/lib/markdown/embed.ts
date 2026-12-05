// YouTube・SoundCloudの埋め込み。外部のプレーヤーは押すまで読み込まない（コンセプト6.5、12.7）。
// JSがないときは、外部のページへのリンクとして働く。押して読み込む動きはPhase 2で足す。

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
  /** 押したときに読み込むプレーヤーのURL */
  playerUrl: string;
  /** JSがないときのリンク先 */
  pageUrl: string;
  label: string;
};

/** 埋め込みの表示に使う値。本文の変換（Markdownのプラグイン）と作品ページの両方で使う */
export function embedView(embed: Embed): EmbedView {
  if (embed.type === 'youtube') {
    const start = embed.start ? `&start=${embed.start}` : '';
    return {
      type: 'youtube',
      playerUrl: `https://www.youtube-nocookie.com/embed/${embed.id}?autoplay=1${start}`,
      pageUrl: `https://www.youtube.com/watch?v=${embed.id}${embed.start ? `&t=${embed.start}s` : ''}`,
      label: 'YouTubeで動画を見る',
    };
  }
  const player = `https://w.soundcloud.com/player/?url=${encodeURIComponent(embed.url)}&auto_play=true`;
  return { type: 'soundcloud', playerUrl: player, pageUrl: player, label: 'SoundCloudで聴く' };
}

/** 埋め込みのhastの要素（Markdownのプラグイン用） */
export function embedHast(embed: Embed) {
  const view = embedView(embed);
  return {
    type: 'element' as const,
    tagName: 'div',
    properties: { className: ['embed', `embed--${view.type}`], dataEmbed: view.type, dataEmbedSrc: view.playerUrl },
    children: [
      {
        type: 'element' as const,
        tagName: 'a',
        properties: { className: ['embed__fallback'], href: view.pageUrl, target: '_blank', rel: ['noopener'] },
        children: [{ type: 'text' as const, value: view.label }],
      },
    ],
  };
}
