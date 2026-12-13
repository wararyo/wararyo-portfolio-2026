// 作品のメインの埋め込み（data-embed-main）を、作品のモーダルで自動再生する（差分整理D43）。
// プレーヤー（iframe）はHTMLに最初から入っていて、自動では再生しない。
// 音ありで自動再生してよいときだけ、モーダルを開いたときに自動再生のURLへ差し替える。
// 本文の中の埋め込みと、直接開いた作品ページでは自動再生しない。

import { canAutoplayWithSound } from './sound-permission';

document.addEventListener('work-modal:open', () => {
  if (!canAutoplayWithSound()) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const embed = document.querySelector<HTMLElement>('[data-work-modal] [data-embed-main][data-embed-autoplay-src]');
  const iframe = embed?.querySelector('iframe');
  if (!embed || !iframe) return;
  iframe.loading = 'eager';
  iframe.src = embed.dataset.embedAutoplaySrc!;
});
