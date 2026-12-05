// Capabilities（スキル）の6項目（差分整理D9）。
// 「Used in」に挙げる作品は、公開先ごとに audiences/<id>.yaml の usedIn で決める。

export const CAPABILITIES = [
  {
    id: 'product-planning',
    title: '製品企画',
    description: '「こんなものがあったら面白そう」を見つけ出し、最初のアイデアを考えます。',
    color: '#f07f27',
  },
  {
    id: 'hardware',
    title: 'ハードウェア設計',
    description: '筐体と回路を設計し、一つの製品として組み上げます。',
    color: '#f5a23a',
  },
  {
    id: 'embedded',
    title: '組み込みソフトウェア',
    description: 'メモリ安全性やスレッド安全性を保ちながら、要求事項に基づいた設計を行います。',
    color: '#d9cf1f',
  },
  {
    id: 'web-android',
    title: 'Web・Androidアプリ開発',
    description: 'リッチな表現と使い勝手・アクセシビリティを両立したアプリケーションを開発します。',
    color: '#a8c43a',
  },
  {
    id: 'ui-design',
    title: 'UIデザイン',
    description: '理想とするユーザー体験を起点に、既存の発想に縛られないインターフェースを設計します。',
    color: '#6fae4a',
  },
  {
    id: 'music',
    title: '作曲・編曲',
    description: '歌モノ、ゲーム内BGM、劇伴などの制作を10年間続けています。',
    color: '#3f9a5c',
  },
] as const;

export type CapabilityId = (typeof CAPABILITIES)[number]['id'];
export const CAPABILITY_IDS: readonly string[] = CAPABILITIES.map((c) => c.id);
