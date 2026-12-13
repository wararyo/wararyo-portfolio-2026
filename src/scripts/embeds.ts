// 作品のメインの埋め込み（data-embed-main）を、作品のモーダルで自動再生する（差分整理D43）。
// プレーヤー（iframe）はHTMLに最初から入っていて、自動では再生しない。
// 音ありで自動再生してよいときだけ、モーダルを開いたときに自動再生のURLへ差し替える。
// 自前で置く動画（<video>、差分整理D44）は、そのまま音ありで再生する。ループの動画は scripts/videos.ts が扱う。
// 本文の中の埋め込みと、直接開いた作品ページでは自動再生しない。

import { canAutoplayWithSound } from './sound-permission';

document.addEventListener('work-modal:open', () => {
  if (!canAutoplayWithSound()) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const main = document.querySelector<HTMLElement>('[data-work-modal] [data-embed-main]');
  if (main instanceof HTMLVideoElement) {
    if (main.dataset.video === 'loop') return;
    main.muted = false;
    main.play().catch(() => {});
    return;
  }
  const iframe = main?.querySelector('iframe');
  if (!main?.dataset.embedAutoplaySrc || !iframe) return;
  iframe.loading = 'eager';
  iframe.src = main.dataset.embedAutoplaySrc;
});
