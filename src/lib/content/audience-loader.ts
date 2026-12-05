// コンテンツコレクションの読み込みの段階で、その公開先に載せない作品（下書き、ほかの公開先だけの作品）を取り除く。
//
// ページに出していなくても、コレクションに入っている作品の画像は Astro がビルドの出力に書き出す。
// そのため、ページ側で絞り込むだけでは、限定公開の作品の画像が Public の出力に入ってしまう（2026-12-05に検査で見つけた）。

import type { Loader } from 'astro/loaders';
import { isVisibleIn } from '../works.ts';

type Options = {
  audienceId: string;
  knownAudiences: readonly string[];
  includeDrafts: boolean;
};

export function filterByAudience(loader: Loader, options: Options): Loader {
  return {
    ...loader,
    name: `${loader.name}-filtered-by-audience`,
    async load(context) {
      await loader.load(context);
      for (const entry of [...context.store.values()]) {
        const data = entry.data as { audience?: string[]; draft?: boolean };
        const audience = data.audience ?? ['public'];
        // 綴りの間違いは、どの公開先にも載らないまま見落とされるので、ここで止める
        const unknown = audience.filter((id) => !options.knownAudiences.includes(id));
        if (unknown.length) {
          throw new Error(`works/${entry.id}: audience の「${unknown.join('、')}」は audiences/ に定義されていない`);
        }
        if (!isVisibleIn({ audience, draft: data.draft ?? false }, options.audienceId, options.includeDrafts)) {
          context.store.delete(entry.id);
        }
      }
    },
  };
}
