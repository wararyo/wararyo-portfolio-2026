import { FrameClock, followFactor } from '../webgl/core/frame-clock.ts';

/*
 * Home の背景（HomeBackdrop.astro）のぼかし（2026-12-11、wararyoの要望）。
 * スクロール量が 0 ではぼかさず、80lvh（背景の高さの80%）までスクロールするにつれて、CSS で指定した強さ（--backdrop-blur）まで次第に強める。
 * 強さはスクロールに直接は合わせず、目標へ滑らかに追従させる（フレームレートに依存しない followFactor）。
 * reduced-motion では追従させず、すぐに目標の強さにする。
 */

/** いちばん強くぼかすスクロール量（背景の高さ（100lvh）に対する割合） */
export const BLUR_FULL_AT = 0.8;

/** 追従の速さ（1秒あたり。差が exp(-rate) 倍に縮む） */
export const BLUR_FOLLOW_RATE = 8;

/**
 * ぼかしが最大になったとき・最大でなくなったときに、背景の要素に出すイベント（detail は最大かどうか）。
 * 最大の間は背景がほとんど見えないので、ヒーローの WebGL を止める（webgl-boot.ts）
 */
export const BACKDROP_BLUR_FULL_EVENT = 'backdrop-blur:full';

/** 背景のぼかしが最大か。data-blur="full" で表す */
export function isBackdropBlurFull(backdrop: HTMLElement): boolean {
  return backdrop.dataset.blur === 'full';
}

/** これより目標に近づいたら、目標に合わせて止める */
const SETTLE = 0.001;

/** スクロール量から、ぼかしの強さの目標（0〜1）を求める */
export function blurTarget(scrollY: number, viewportHeight: number): number {
  if (viewportHeight <= 0) return 0;
  return Math.min(Math.max(scrollY / (viewportHeight * BLUR_FULL_AT), 0), 1);
}

/** 1回の更新。目標に十分近づいたら、目標そのものを返す */
export function stepBlur(progress: number, target: number, delta: number): number {
  const next = progress + (target - progress) * followFactor(BLUR_FOLLOW_RATE, delta);
  return Math.abs(target - next) < SETTLE ? target : next;
}

/** 背景にぼかしを付ける。強さは CSS の変数 --backdrop-blur-progress（0〜1）で渡す */
export function startBackdropBlur(backdrop: HTMLElement) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clock = new FrameClock();
  let progress = 0;
  let frame: number | null = null;

  // 背景の高さは 100lvh（URL バーの出入りで変わらない）
  const target = () => blurTarget(window.scrollY, backdrop.clientHeight || window.innerHeight);

  const apply = () => {
    const wasFull = isBackdropBlurFull(backdrop);
    // 0 のときは backdrop-filter を外す（ぼかさない間に、余分な合成の層を作らない）
    if (progress > 0) {
      backdrop.style.setProperty('--backdrop-blur-progress', progress.toFixed(4));
      // 目標に追いつくと progress はちょうど目標になる（stepBlur）ので、1 と比べてよい
      backdrop.dataset.blur = progress >= 1 ? 'full' : '';
    } else {
      backdrop.style.removeProperty('--backdrop-blur-progress');
      delete backdrop.dataset.blur;
    }
    const full = isBackdropBlurFull(backdrop);
    if (full !== wasFull) backdrop.dispatchEvent(new CustomEvent(BACKDROP_BLUR_FULL_EVENT, { detail: full }));
  };

  const tick = (now: number) => {
    frame = null;
    const goal = target();
    progress = reducedMotion.matches ? goal : stepBlur(progress, goal, clock.tick(now));
    apply();
    if (progress !== goal) frame = requestAnimationFrame(tick);
    else clock.reset();
  };

  const request = () => {
    if (frame === null) frame = requestAnimationFrame(tick);
  };

  // 読み込んだときにスクロールしていれば（再読み込みや戻るで位置が戻ったとき）、追従させずにその強さから始める
  progress = target();
  apply();
  window.addEventListener('scroll', request, { passive: true });
  window.addEventListener('resize', request, { passive: true });
}
