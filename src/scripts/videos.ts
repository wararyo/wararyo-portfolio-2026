// ループの動画（data-video="loop"、差分整理D44）を、GIFのように見せる。
// HTMLでは操作ボタンを出しておき（JSが動かなくても自分で再生できるように）、ここで消して、画面に入っている間だけ再生する。
// 動きを減らす設定（prefers-reduced-motion）のときは自動再生せず、操作ボタンを残す。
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

function scan() {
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
