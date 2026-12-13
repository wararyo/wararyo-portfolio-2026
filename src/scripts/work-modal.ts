// 作品のモーダル（実装計画2-8、差分整理2.3）。
//
// - Homeで作品へのリンク（data-work-link）を押すと、作品ページのHTMLを取得し、data-work-detail の部分を <dialog> に入れて開く
// - URLは history.pushState で作品のURLに変える。再読み込みすると単体のページが表示される
// - ブラウザの戻る、「× 戻る」、Esc、背景を押すと閉じる。閉じたらURL・タイトル・フォーカスを元に戻す
// - モーダルの中で別の作品を開いたら、中身を差し替えて履歴に積む（戻るで一つ前の作品へ）
// - 「もっと見る」（data-archive-more）は、モーダルを閉じて Archive を絞り込む
// - 閉じたら、背後のページのスクロール位置を開く前に戻す（「もっと見る」のときを除く）

import { saveScrollPosition } from './scroll-position';

type Loaded = { title: string; node: Element };
type ModalState = { workModal: string; depth: number };

const isModalState = (s: unknown): s is ModalState => !!s && typeof (s as ModalState).workModal === 'string';

export function setupWorkModal(): void {
  const dialog = document.querySelector<HTMLDialogElement>('[data-work-modal]');
  const content = dialog?.querySelector<HTMLElement>('[data-work-modal-content]');
  const closeButton = dialog?.querySelector<HTMLButtonElement>('[data-work-modal-close]');
  if (!dialog || !content || !closeButton) return;

  const homeTitle = document.title;
  const cache = new Map<string, Promise<Loaded>>();
  /** モーダルのために積んだ履歴の数 */
  let depth = 0;
  let opener: HTMLElement | null = null;
  let afterClose: (() => void) | null = null;
  let restoreScroll: (() => void) | null = null;
  let requestId = 0;

  const load = (url: string): Promise<Loaded> => {
    let entry = cache.get(url);
    if (!entry) {
      entry = fetch(url, { credentials: 'same-origin' })
        .then((res) => {
          if (!res.ok) throw new Error(`${res.status}`);
          return res.text();
        })
        .then((html) => {
          const doc = new DOMParser().parseFromString(html, 'text/html');
          const node = doc.querySelector('[data-work-detail]');
          if (!node) throw new Error('作品の中身が見つからない');
          return { title: doc.title, node };
        });
      entry.catch(() => cache.delete(url));
      cache.set(url, entry);
    }
    return entry;
  };

  const show = async (url: string, push: boolean) => {
    const id = ++requestId;
    let loaded: Loaded;
    try {
      loaded = await load(url);
    } catch {
      // 取得できなければ、単体のページへ移動する
      location.href = url;
      return;
    }
    if (id !== requestId) return; // 先に別の作品が押された
    content.replaceChildren(document.importNode(loaded.node, true));
    document.title = loaded.title;
    if (!dialog.open) {
      restoreScroll = saveScrollPosition();
      document.documentElement.classList.add('is-modal-open');
      dialog.showModal();
    }
    dialog.scrollTop = 0;
    closeButton.focus();
    if (push) {
      depth += 1;
      history.pushState({ workModal: url, depth } satisfies ModalState, '', url);
    }
    // 背後の WebGL の描画を止める（webgl-boot.ts が受ける）
    document.dispatchEvent(new CustomEvent('work-modal:open'));
  };

  const finishClose = () => {
    if (dialog.open) dialog.close();
    depth = 0;
    content.replaceChildren();
    document.documentElement.classList.remove('is-modal-open');
    document.title = homeTitle;
    document.dispatchEvent(new CustomEvent('work-modal:close'));
    const next = afterClose;
    const returnTo = opener;
    afterClose = null;
    opener = null;
    // 「もっと見る」は Archive へ移るので、元の位置には戻さない
    if (!next) restoreScroll?.();
    restoreScroll = null;
    // ダイアログを閉じたときにブラウザが動かすフォーカスの後で、開く前のリンクへ戻す
    requestAnimationFrame(() => {
      if (next) next();
      else returnTo?.focus({ preventScroll: true });
    });
  };

  /** 積んだ履歴を戻ってから閉じる（URLをHomeへ戻すため） */
  const close = () => {
    if (depth > 0) history.go(-depth);
    else finishClose();
  };

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target as Element;

    const more = target.closest<HTMLAnchorElement>('a[data-archive-more]');
    if (more && dialog.open) {
      event.preventDefault();
      afterClose = () => {
        history.replaceState(history.state, '', more.href);
        window.dispatchEvent(new CustomEvent('archive:sync'));
        document.getElementById('archive')?.scrollIntoView();
        document.getElementById('archive-title')?.focus({ preventScroll: true });
      };
      close();
      return;
    }

    // モーダルの中のページ内リンク（目次など、差分整理D45）。URLの # を変えると履歴が積まれ、
    // 戻るでモーダルが閉じてしまうので、URLは変えずに見出しへ移動する
    const inPage = target.closest<HTMLAnchorElement>('a[href^="#"]');
    if (inPage && dialog.open && dialog.contains(inPage)) {
      const id = decodeURIComponent(inPage.hash.slice(1));
      const heading = id ? dialog.querySelector<HTMLElement>(`#${CSS.escape(id)}`) : null;
      if (heading) {
        event.preventDefault();
        const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
        heading.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
        // ページ内リンクと同じく、次の Tab がその見出しから進むようにする
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        heading.focus({ preventScroll: true });
      }
      return;
    }

    const link = target.closest<HTMLAnchorElement>('a[data-work-link]');
    if (!link || link.origin !== location.origin) return;
    event.preventDefault();
    if (!dialog.open) opener = link;
    void show(link.href, true);
  });

  // 先読み: リンクにポインターが乗ったとき、フォーカスしたとき
  const prefetch = (event: Event) => {
    const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>('a[data-work-link]');
    if (link && link.origin === location.origin) load(link.href).catch(() => {});
  };
  document.addEventListener('pointerover', prefetch);
  document.addEventListener('focusin', prefetch);

  closeButton.addEventListener('click', close);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault(); // Esc。ブラウザに閉じさせず、履歴を戻して閉じる
    close();
  });
  // <dialog> は画面全体を覆い、その中にパネルを置いている。パネルの外（<dialog> そのもの）を押すと閉じる。
  // スクロールバーを押したときは閉じない
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    if (event.clientX >= dialog.clientWidth || event.clientY >= dialog.clientHeight) return;
    close();
  });

  window.addEventListener('popstate', (event) => {
    if (isModalState(event.state)) {
      // 進む、またはモーダルの中で一つ前の作品へ戻る
      depth = event.state.depth;
      void show(event.state.workModal, false);
    } else if (dialog.open) {
      finishClose();
    }
  });
}
