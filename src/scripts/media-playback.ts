// 作品のモーダルの中で、音の出る動画・音声の再生が始まったことを知らせる（差分整理D48、実装計画 5-5）。
// BGM はこれを受けて止める。
//
// - 自前の動画（<video>、差分整理D44）: play のイベント。消音の動画（ループの動画）は数えない。
// - YouTube: プレーヤーの URL に enablejsapi=1 を付けておき（lib/markdown/embed.ts）、プレーヤーに「聞いている」と送ると、
//   再生の状態をメッセージで送ってくる（YouTube IFrame API と同じ仕組み。API のスクリプトは読み込まない）。
// - SoundCloud: プレーヤーに play のイベントを送ってもらうよう頼むと、再生を始めたときにメッセージを送ってくる。
// プレーヤーは読み込み直されることがある（自動再生の URL に差し替えたときなど）ので、読み込むたびに頼み直す。

const YOUTUBE_ORIGINS = new Set(['https://www.youtube-nocookie.com', 'https://www.youtube.com']);
const SOUNDCLOUD_ORIGIN = 'https://w.soundcloud.com';
/** YouTube の再生中の状態 */
const YOUTUBE_PLAYING = 1;
/** プレーヤーが返事をするまで、「聞いている」を送り直す回数と間隔 */
const LISTEN_RETRIES = 20;
const LISTEN_INTERVAL_MS = 250;

/** メッセージの中身を読む（JSON の文字列か、オブジェクト） */
function parse(data: unknown): Record<string, unknown> | null {
  if (typeof data === 'string') {
    try {
      const parsed: unknown = JSON.parse(data);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
}

/** YouTube・SoundCloud のメッセージが、再生が始まったことを表すか */
export function isPlayingMessage(origin: string, data: unknown): boolean {
  const message = parse(data);
  if (!message) return false;
  if (YOUTUBE_ORIGINS.has(origin)) {
    if (message.event === 'onStateChange') return message.info === YOUTUBE_PLAYING;
    if (message.event === 'infoDelivery') {
      const info = message.info as { playerState?: unknown } | null | undefined;
      return info?.playerState === YOUTUBE_PLAYING;
    }
    return false;
  }
  if (origin === SOUNDCLOUD_ORIGIN) return message.method === 'play';
  return false;
}

/** プレーヤーに、再生の状態を送ってもらうよう頼む */
function requestEvents(iframe: HTMLIFrameElement) {
  const target = iframe.contentWindow;
  if (!target) return;
  let origin: string;
  try {
    origin = new URL(iframe.src).origin;
  } catch {
    return;
  }
  if (YOUTUBE_ORIGINS.has(origin)) {
    target.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), origin);
  } else if (origin === SOUNDCLOUD_ORIGIN) {
    target.postMessage(JSON.stringify({ method: 'addEventListener', value: 'play' }), origin);
  }
}

/**
 * root の中のプレーヤーと動画の再生が始まったら onPlay を呼ぶ。
 * @returns 見張るのをやめる関数
 */
export function watchMediaPlayback(root: HTMLElement, onPlay: () => void): () => void {
  const cleanups: Array<() => void> = [];
  const answered = new WeakSet<Window>();

  const onVideoPlay = (event: Event) => {
    const video = event.target;
    if (video instanceof HTMLVideoElement && !video.muted) onPlay();
  };
  // play は泡立たないので、捕捉の段階で受け取る
  root.addEventListener('play', onVideoPlay, true);
  cleanups.push(() => root.removeEventListener('play', onVideoPlay, true));

  const onMessage = (event: MessageEvent) => {
    const frames = [...root.querySelectorAll('iframe')];
    const frame = frames.find((iframe) => iframe.contentWindow === event.source);
    if (!frame) return;
    if (event.source) answered.add(event.source as Window);
    if (isPlayingMessage(event.origin, event.data)) onPlay();
  };
  window.addEventListener('message', onMessage);
  cleanups.push(() => window.removeEventListener('message', onMessage));

  const watchFrame = (iframe: HTMLIFrameElement) => {
    let timer = 0;
    const listen = () => {
      window.clearInterval(timer);
      let count = 0;
      requestEvents(iframe);
      timer = window.setInterval(() => {
        count += 1;
        const target = iframe.contentWindow;
        if (count >= LISTEN_RETRIES || (target && answered.has(target))) window.clearInterval(timer);
        else requestEvents(iframe);
      }, LISTEN_INTERVAL_MS);
    };
    iframe.addEventListener('load', listen);
    cleanups.push(() => {
      iframe.removeEventListener('load', listen);
      window.clearInterval(timer);
    });
    listen();
  };
  for (const iframe of root.querySelectorAll('iframe')) watchFrame(iframe);

  return () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
  };
}
