// Contact のモーダル（実装計画2-9、差分整理D13）。
//
// - Homeで Contact へのリンク（data-contact-open）を押すと、ページ内の <dialog> を開き、history.pushState でURLを /contact/ に変える。
//   再読み込みすると単体のページ（pages/contact.astro）が表示される
// - ブラウザの戻る、「× 戻る」、Esc、背景を押すと閉じる。閉じたらURL・タイトル・フォーカスを元に戻す
// - JSがないときは、リンクのとおり単体のページへ移動する
// - 閉じたら、背後のページのスクロール位置を開く前に戻す

import { saveScrollPosition } from './scroll-position';

type ContactState = { contactModal: true };

const isContactState = (s: unknown): s is ContactState => !!s && (s as ContactState).contactModal === true;

export function setupContactModal(): void {
  const dialog = document.querySelector<HTMLDialogElement>('[data-contact-dialog]');
  const closeButton = dialog?.querySelector<HTMLButtonElement>('[data-dialog-close]');
  if (!dialog || !closeButton) return;

  const homeTitle = document.title;
  const contactTitle = dialog.dataset.title ?? homeTitle;
  /** モーダルのために履歴を積んでいるか */
  let pushed = false;
  let opener: HTMLElement | null = null;
  let restoreScroll: (() => void) | null = null;

  const open = () => {
    if (dialog.open) return;
    restoreScroll = saveScrollPosition();
    document.title = contactTitle;
    document.documentElement.classList.add('is-modal-open');
    dialog.showModal();
    closeButton.focus();
  };

  const finishClose = () => {
    if (dialog.open) dialog.close();
    pushed = false;
    document.documentElement.classList.remove('is-modal-open');
    document.title = homeTitle;
    restoreScroll?.();
    restoreScroll = null;
    const returnTo = opener;
    opener = null;
    // ダイアログを閉じたときにブラウザが動かすフォーカスの後で、開く前のリンクへ戻す
    requestAnimationFrame(() => returnTo?.focus({ preventScroll: true }));
  };

  /** 積んだ履歴を戻ってから閉じる（URLをHomeへ戻すため） */
  const close = () => {
    if (pushed) history.back();
    else finishClose();
  };

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const link = (event.target as Element).closest<HTMLAnchorElement>('a[data-contact-open]');
    if (!link || link.origin !== location.origin || dialog.open) return;
    event.preventDefault();
    opener = link;
    history.pushState({ contactModal: true } satisfies ContactState, '', link.href);
    pushed = true;
    open();
  });

  closeButton.addEventListener('click', close);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault(); // Esc。ブラウザに閉じさせず、履歴を戻して閉じる
    close();
  });
  // パネルの外（背景）を押したら閉じる
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    const outside = event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom;
    if (outside) close();
  });

  window.addEventListener('popstate', (event) => {
    if (isContactState(event.state)) {
      // 進むで、もう一度開く
      pushed = true;
      open();
    } else if (dialog.open) {
      finishClose();
    }
  });
}
