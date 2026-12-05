// 押すと読み込む埋め込み（YouTube・SoundCloud）。
// JSがないときは、.embed__fallback は外部のページへのリンクとして働く。
// モーダルの中に後から入る埋め込みにも効くよう、document で受ける。

const TITLES: Record<string, string> = {
  youtube: 'YouTubeの動画',
  soundcloud: 'SoundCloudのプレーヤー',
};

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = (event.target as Element | null)?.closest<HTMLAnchorElement>('.embed__fallback');
  const embed = link?.closest<HTMLElement>('[data-embed-src]');
  if (!link || !embed) return;
  event.preventDefault();

  const iframe = document.createElement('iframe');
  iframe.src = embed.dataset.embedSrc!;
  iframe.title = TITLES[embed.dataset.embed ?? ''] ?? '埋め込み';
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.loading = 'lazy';
  embed.replaceChildren(iframe);
  iframe.focus();
});
