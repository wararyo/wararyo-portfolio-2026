// ループの動画（data-video="loop"、差分整理D44）を、GIFのように見せる。
// HTMLでは操作ボタンを出しておき（JSが動かなくても自分で再生できるように）、ここで消して、画面に入っている間だけ再生する。
// 動きを減らす設定（prefers-reduced-motion）のときは自動再生せず、操作ボタンを残す。
// ループでない動画は、中央の再生ボタン（.video-play）を見せ、ブラウザの操作ボタンは再生を始めてから出す。
// 作品のモーダルは中身を差し替えるので、開くたびに探し直す。

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
const observed = new Set<HTMLVideoElement>();

const observer = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    const video = entry.target as HTMLVideoElement;
    if (entry.isIntersecting && !reducedMotion.matches) {
      video.play().catch(() => {
        // 自動再生を止められたら、自分で再生できるように操作ボタンを戻す
        video.controls = true;
      });
    } else {
      video.pause();
    }
  }
});

function setUp(video: HTMLVideoElement) {
  if (reducedMotion.matches) {
    video.controls = true;
    video.pause();
    return;
  }
  // muted 属性は初期値だけなので、再生の前に状態としても消音にする（消音でないと自動再生できない）
  video.muted = true;
  video.controls = false;
}

const playButtons = new WeakSet<HTMLVideoElement>();

/** ループでない動画に、中央の再生ボタンを付ける。JSが動かないときは、HTMLのとおり操作ボタンだけになる */
function setUpPlayButton(video: HTMLVideoElement) {
  const button = video.parentElement?.querySelector<HTMLButtonElement>(':scope > .video-play');
  if (!button) return;
  const started = () => {
    button.hidden = true;
    video.controls = true;
  };
  // 作品のモーダルで、先に自動再生が始まっていることがある（scripts/embeds.ts）
  if (!video.paused || video.currentTime > 0) return started();
  video.controls = false;
  button.hidden = false;
  video.addEventListener('play', started, { once: true });
  button.addEventListener('click', () => {
    started();
    // ボタンが消えるので、フォーカスを動画（の操作ボタン）へ移す
    video.focus();
    video.play().catch(() => {});
  });
}

function scan() {
  for (const video of document.querySelectorAll<HTMLVideoElement>('[data-video-frame="default"] > video')) {
    if (playButtons.has(video)) continue;
    playButtons.add(video);
    setUpPlayButton(video);
  }
  for (const video of document.querySelectorAll<HTMLVideoElement>('video[data-video="loop"]')) {
    if (observed.has(video)) continue;
    observed.add(video);
    setUp(video);
    observer.observe(video);
  }
}

function forgetRemoved() {
  for (const video of observed) {
    if (video.isConnected) continue;
    observer.unobserve(video);
    observed.delete(video);
  }
}

reducedMotion.addEventListener('change', () => {
  for (const video of observed) {
    setUp(video);
    // 観察し直して、画面に入っているものの再生を決め直す
    observer.unobserve(video);
    observer.observe(video);
  }
});

scan();
document.addEventListener('work-modal:open', scan);
document.addEventListener('work-modal:close', forgetRemoved);
