// WebGL の描画を止める条件の配線（実装計画3-5）。ヒーローと Featured で共通。three は読み込まない。
import type { PauseReason } from '../webgl/core/Stage.ts';

/**
 * - offscreen: target が画面の外にあるとき
 * - modal: 作品のモーダルを開いている間（work-modal.ts のイベント）
 * - hidden: タブが非表示のとき
 * @returns 配線を外す関数
 */
export function watchPauseReasons(target: Element, setPaused: (reason: PauseReason, paused: boolean) => void): () => void {
  const observer = new IntersectionObserver(([entry]) => setPaused('offscreen', !entry.isIntersecting));
  observer.observe(target);
  const openModal = () => setPaused('modal', true);
  const closeModal = () => setPaused('modal', false);
  const syncHidden = () => setPaused('hidden', document.hidden);
  document.addEventListener('work-modal:open', openModal);
  document.addEventListener('work-modal:close', closeModal);
  document.addEventListener('visibilitychange', syncHidden);
  syncHidden();
  return () => {
    observer.disconnect();
    document.removeEventListener('work-modal:open', openModal);
    document.removeEventListener('work-modal:close', closeModal);
    document.removeEventListener('visibilitychange', syncHidden);
  };
}
