# 実装計画

> **状態:** 第2版（2026-11-27。コンテンツを最初からMarkdown / MDXにし、リポジトリを公開・非公開の2つに分ける構成に改めた）。2026-12-06にPhase 3のヒーローの実装を、2026-12-09にFeaturedのCapsuleChordの3Dモデルを、2026-12-11にPhase 4のレスポンシブの実装を反映
> **前提とする文書:**
> - [実装コンセプト](concept.md)（以下「コンセプト」）
> - [Figmaデザイン案との差分整理](figma-alignment.md)（以下「差分整理」。決定事項D1〜D36、未決事項U1〜U9）

---

## 1. 進め方

- **順番:** コンテンツが先、WebGLは後（コンセプト17章）。PCが先、モバイルは後（D11）。音声は公開の直前（D30）。
- **各フェーズは「動く状態」で終える。** フェーズの終わりにプレビューでデスクトップの見た目を確認し、wararyoさんの確認を得てからコミットする（コンセプト17章の8）。
- **コンテンツの作業は並行して進める。** 本文、ひとことの説明、3Dモデルなどはwararyoさんの作業になる。どのフェーズまでに何が要るかを7章にまとめる。
- **プロトタイプはコピーしない。** 検証済みの知見とコードを、モジュールの境界とテストを設計し直して移す（コンセプト17章の7）。

フェーズの全体像:

| フェーズ | 内容 | 終わったときの状態 |
|---|---|---|
| 0 | 準備 | `.htaccess`の動作、バージョン、2つのリポジトリが揃い、Contentfulの34件がMarkdownになっている |
| 1 | 静的サイトの骨格 | WebGLもデザインもない状態で、すべての公開先のサイトがビルドできる |
| 2 | PCのデザイン | Figmaどおりの見た目。Archiveの絞り込み、作品のモーダル、Contactが動く。ヒーローとFeaturedは静止画 |
| 3 | WebGL | ヒーローとFeaturedの3Dモデルが動く |
| 4 | モバイル | モバイルのデザインが入る |
| 5 | 音声 | イントロ画面、BGM、SEが入る |
| 6 | 公開 | `work.wararyo.com`が新しいサイトになり、Privateも配布できる。最初の公開はFTPで手動で行う |
| 7 | 自動公開 | コンテンツのリポジトリへのpushで、ビルドから公開までが自動で行われる |

---

## 2. 技術構成

| 項目 | 採用 | 備考 |
|---|---|---|
| Node.js | 26 LTS | [ADR-0001](adr/0001-versions.md)。`.nvmrc`と`package.json#engines`で固定。Astro 7は22.23.4以上が必要。手元は現在v23.9.0なので切り替える |
| Astro | 7.4系（2026-11-27時点の最新は7.4.13） | Phase 0のADRで確定 |
| TypeScript | 6.0系 | 最新は7.0.2だが、`@astrojs/check`（0.9.12）が対応しているかを確認してから上げる |
| Three.js | r187（0.187） | プロトタイプと同じ |
| コンテンツ | Astroのコンテンツコレクション（`glob`ローダー）+ `@astrojs/mdx` | 場所は環境変数`CONTENT_DIR`で受け取る。frontmatterをスキーマ（`astro/zod`）で検証する |
| 本文の部品 | YouTube・SoundCloudの埋め込み（プレーヤーを最初から読み込む形。差分整理D43）、自前で置く動画（`::video`。差分整理D44）、画像、ギャラリーなど | `.md`では記法から、`.mdx`では部品として使う |
| Markdownの処理 | Astro 7の既定のSätteri（`@astrojs/markdown-satteri`）と、そのmdast・hastプラグイン | `src/lib/markdown/plugins.ts`。`::video`を`<video>`に置き換える（directiveの記法はSätteriの機能を使い、`remark-directive`は入れない）、URLだけの行を埋め込みに置き換える、本文に直接書いたHTMLでビルドを止める、サイト内のリンクにbaseを付ける。Astro 7ではremark・rehypeではなくSätteriが既定になったため、`rehype-sanitize`は使わず、HTMLを書かせない方式にした（2026-12-05） |
| 画像 | `astro:assets` | コンテンツのリポジトリの画像を、ビルド時に最適化して自分のサーバーから配信する |
| 単体テスト | Vitest | データの変換、絞り込みのロジック、公開先の振り分け |
| E2Eテスト | Playwright | JSなし、モーダル、Archive、reduced-motion、WebGLのフォールバック |
| CI | GitHub Actions | サイトのリポジトリはテストだけ。ビルドと公開はコンテンツのリポジトリで行う |
| クライアントのJS | Vanilla TypeScript | フレームワークは入れない（コンセプト15章） |

---

## 3. リポジトリの構成

リポジトリは2つに分ける（コンセプト12.9、差分整理D32）。**サイトのリポジトリは、コンテンツのリポジトリを一切参照しない。**

### 3.1 サイトのリポジトリ（公開。このリポジトリ）

```text
.
├─ docs/                          設計文書（この文書など）、docs/adr/
├─ fixtures/content/              テスト用のダミーの作品と公開先の設定（コンテンツのリポジトリと同じ形）
├─ public/
│  └─ images/                     静的フォールバックの画像、godray
├─ scripts/
│  ├─ build-all.ts                すべての公開先のビルド
│  ├─ verify-build.ts             ビルド後の検査（4.3）
│  └─ htaccess.ts                 .htaccessの生成
├─ src/
│  ├─ featured/<slug>/            PublicのFeaturedの紹介文と3Dモデルの設定（featured.yaml）、3Dモデル（.glb）
│  ├─ content.config.ts           コンテンツコレクションの定義（CONTENT_DIRから読む）
│  ├─ lib/
│  │  ├─ content/                 スキーマ、参照の検証、エラーの報告
│  │  ├─ markdown/                remark・rehypeのプラグイン、本文の部品
│  │  ├─ audience.ts              公開先の判定と、作品の振り分け
│  │  └─ works.ts                 主カテゴリー、関連作品、並び順
│  ├─ data/
│  │  ├─ capabilities.ts          スキルの6項目（Used inは公開先の設定から読む）
│  │  └─ categories.ts            カテゴリーの名前、色、表示順
│  ├─ components/
│  │  ├─ home/                    Hero、Featured、Capabilities、Archive
│  │  ├─ featured/                汎用のFeaturedのカードと、PublicのFeaturedの作品ごとの設定
│  │  ├─ work/                    作品ページの部品（WorkDetail、RelatedWorks、WorkMeta）
│  │  ├─ mdx/                     本文の部品（YouTube、SoundCloud、Gallery）
│  │  └─ common/                  WorkCard、Dialog、Button、SectionHeading
│  ├─ layouts/BaseLayout.astro    メタデータ、OGP、アナリティクス
│  ├─ pages/
│  │  ├─ index.astro
│  │  ├─ [category]/[work].astro
│  │  └─ 404.astro
│  ├─ scripts/                    クライアントのJS（archive.ts、work-modal.ts、webgl-boot.ts、hero-intro.ts、audio.ts など）
│  ├─ webgl/                      WebGL（6章）。core/（Stage、品質）、hero/、debug/（開発サーバーだけ）
│  └─ styles/                     tokens.css、global.css
├─ tests/
│  ├─ unit/
│  └─ e2e/
└─ .github/workflows/test.yml     astro check、単体テスト、E2E、fixturesでのビルド
```

### 3.2 コンテンツのリポジトリ（非公開）

名前はwararyoが決める。サイトのリポジトリからは参照しないので、このリポジトリの文書にも書かない。

```text
.
├─ works/
│  └─ <slug>/
│     ├─ index.md または index.mdx   frontmatter（コンセプト6.2）と本文
│     └─ *.jpg / *.png / *.webp       その作品の画像
├─ audiences/
│  ├─ public.yaml                 Featuredの作品の並び、CapabilitiesのUsed in
│  └─ <id>.yaml                  限定公開の公開先ごとに1つ（数と名前はサイトのリポジトリには書かない）
├─ private-featured/
│  └─ <slug>/                     PrivateのFeaturedのデータ（紹介文、ボタン、モデルのパス、カメラや動きのパラメーター）と3Dモデル
├─ tools/
│  └─ export-contentful.ts        Contentfulからの移行のスクリプト（Phase 0で一度だけ使う）
└─ .github/workflows/deploy.yml   サイトのリポジトリを取り込んでビルド・検査・公開する
```

- **公開先の設定（`audiences/`）をコンテンツのリポジトリに置く理由:** PrivateのFeaturedやUsed inには、Publicに載せない作品のslugが入り、Privateの場所（`base`）も秘密のため。サイトのリポジトリには、`fixtures/`にダミーの設定だけを置く。
- **PublicのFeatured（CapsuleChord、MameJog）の作品ごとの設定と3Dモデルは、サイトのリポジトリに置く。** 公開して困るものではなく、WebGLのコードと一緒に開発するため。PrivateのFeaturedは同じ汎用のカードで描く。

---

## 4. 公開先とビルド

### 4.1 環境変数

| 名前 | 内容 | 置き場所 |
|---|---|---|
| `CONTENT_DIR` | コンテンツのリポジトリの場所。未指定なら`fixtures/content/` | ローカル、コンテンツのリポジトリのCI |
| `SITE_AUDIENCE` | `public`、または`audiences/`に定義した限定公開のid | ビルドのスクリプトが設定する |
| `HTPASSWD_PATH` | サーバー上の`.htpasswd`の絶対パス | 同上 |
| `SITE_BASE`、`SITE_NOINDEX`、`SITE_OUT_DIR` | base、検索エンジンに載せないか、出力のフォルダ（4.2） | ビルドのスクリプトが設定する |
| `CONTENT_LENIENT` | `1`なら、コンテンツの不足（空の`summary`・`eyecatchAlt`、まだない作品への参照）をエラーではなく警告にする。公開までの作業中に使う | ローカル、コンテンツのリポジトリのCI |
| `DEPLOY_HOST`、`DEPLOY_USER`、`DEPLOY_PATH`、SSHの秘密鍵 | サーバーへの送信（Phase 7から） | コンテンツのリポジトリのCIのsecretだけ |

サイトのリポジトリには秘密の値を一切置かない。`.env.example`に名前だけを書く。

### 4.2 ビルド

- サイトのリポジトリの`npm run build:all`で、`audiences/`に定義したすべての公開先をビルドし、`dist/<id>/`へ出力する。公開先ごとに`npm run build -- --audience <id>`でも実行できる。
- Privateのビルドでは、Astroの`base`を`audiences/<id>.yaml`の`base`にし、すべてのリンクをその中に収める。全ページに`<meta name="robots" content="noindex, nofollow">`を入れ、sitemapを出さない。
- Privateの`.htaccess`（Basic認証、`X-Robots-Tag`）は、ビルド時に`dist/<id>/`へ書き出す。
- 下書き（`draft: true`）の作品は、開発サーバーでは表示し、ビルドの出力には含めない。
- 1つの公開先をビルドするときは、`--base <path>`で公開先の設定と違うbaseに、`--noindex`で検索エンジンに載せない形（全ページに`noindex`、sitemapと`robots.txt`を出さない、`.htaccess`に`X-Robots-Tag`）に、`--out <name>`で出力を`dist/<name>/`にできる。`--verify`を付けると、同じ条件でビルド後の検査を行う。Basic認証は、Privateのときだけ`.htaccess`に書く。baseがルート以外の出力の`.htaccess`には、404のページと`RewriteEngine On`（上の階層の書き換えの規則を受け継がない）を書く。
- **テスト公開（決定）:** 公開の前に本物のサーバーで表示を確かめるため、`npm run build:preview`で、Publicの内容を、いまのサイトの下の`/preview/`に置く形でビルドする（`--base /preview/ --noindex --out preview --verify`）。認証はかけない。Privateだけの画像の検査には`dist/<Privateのid>/`が要るので、先に`build:all`を実行しておく。

### 4.3 ビルド後の検査（`scripts/verify-build.ts`）

ビルドのたびに実行し、1つでも失敗したら公開しない。

- **Privateの内容の漏れ:** `dist/public/`のHTML・JS・CSS・ファイル名に、Publicに載らない作品のslug・作品名、`private-featured/`の内容、PrivateのFeaturedのモデルのファイル名が含まれない。比べる対象は、コンテンツのリポジトリから組み立てる。
- **下書きの漏れ:** どの公開先の出力にも、下書きの作品が含まれない。
- **動画の漏れ:** 自前で置く動画（`_videos/<slug>/`、差分整理D44）は、上の2つで確かめる。載せない作品のslugを含むパスと、載せない作品のファイルと中身が同じファイルがあれば失敗する。
- **内部リンク:** すべての`href`・`src`・`srcset`・`poster`が、出力の中の実在するファイルを指す。Privateのビルドでは、Privateの場所の外を指さない。
- **メタデータ:** すべてのページに、一意の`<title>`、`description`、canonical、OGP（title / description / image）がある。OGPの画像が実在する。
- **sitemapとrobots:** Publicにはあり、Privateと`--noindex`のビルドにはない。`--noindex`のビルドには、Privateと同じく`noindex`と`X-Robots-Tag`がある。

### 4.4 CI

| リポジトリ | きっかけ | 内容 |
|---|---|---|
| サイト（公開） | push、Pull Request | `astro check`、単体テスト、E2E、`fixtures/`での`build:all`と検査 |
| コンテンツ（非公開） | `main`へのpush、手動実行 | 1. 自分をチェックアウト 2. サイトのリポジトリをチェックアウト（手動実行では取り込むコミットやタグを指定できる。指定がなければ`master`の最新） 3. `build:all` 4. 検査 5. サーバーへ送る（Phase 7から。それまではビルドと検査だけ） 6. 使った2つのリポジトリのコミットを、実行の記録に残す |

サイトのリポジトリから、コンテンツのリポジトリのCIを自動で起動することはしない（起動用のトークンと非公開のリポジトリの名前を、公開側に置くことになるため）。サイトのコードを公開したいときは、コンテンツのリポジトリのCIを手動で実行する。

---

## 5. フェーズの詳細

### Phase 0: 準備

**完了（2026-12-05）:** 0-1〜0-6をすべて終えた。移した34件の中身とカテゴリーはwararyoが確認し、カテゴリーは案のとおりで決定した（U2）。

0-1の結果: FTPでテスト用のフォルダに置いた`.htaccess`で、Basic認証、`Header set`（`mod_headers`）、`mod_expires`、`mod_rewrite`、`ErrorDocument`がすべて動いた。`.htpasswd`はドキュメントルートの外に置ける。サーバーは`.ht`で始まる名前のファイルへのアクセスを、ファイルの有無にかかわらず`403`で拒否する。

| # | 作業 | 担当 | 備考 |
|---|---|---|---|
| 0-1 | `.htaccess`の動作確認（FTPで）: テスト用のフォルダに、Basic認証と`Header set`を書いた`.htaccess`と`index.html`を置き、パスワードを聞かれるか、ヘッダーが付くかを確かめる。`.htpasswd`に書くサーバー上の絶対パスは、`<?php echo __DIR__;`だけのPHPファイルを一時的に置いて調べ、すぐに消す。終わったらテスト用のフォルダごと消す。あわせて、ドキュメントルートと、その外に`.htpasswd`を置ける場所があるかを確かめる | wararyo（Claudeが`.htaccess`と手順書を用意） | Basic認証や404、ヘッダーの前提になるので、最初に確かめる。SSHとGitHub Actionsからの送信はPhase 7で確かめる |
| 0-2 | ADR-0001: Node.js、Astro、TypeScript、Three.jsのバージョンを決めて記録する | Claude | `docs/adr/` |
| 0-3 | サイトのリポジトリをGitHubに**公開**で作る。公開の前に、`docs/`に公開したくない内容がないかを確認する | wararyo（作成と確認）、Claude（`.gitignore`、`.env.example`、`.nvmrc`） | |
| 0-4 | コンテンツのリポジトリをGitHubに**非公開**で作る。名前を決める | wararyo | |
| 0-5 | Contentfulからの移行: `tools/export-contentful.ts`で34件を`works/<slug>/index.md`と画像に書き出す。本文中の`<iframe>`はYouTubeのURLだけの行に、`<img>`とContentfulの画像はダウンロードした画像への相対パスに、`<a>`はMarkdownのリンクに置き換える。見えない文字（ゼロ幅スペース）を取り除く。本文中のHTMLを記法や部品に置き換え、`pick-up`を除き、カテゴリーをコンセプト6.2の一覧に合わせる | Claude（スクリプト）、wararyo（実行と内容の確認） | 項目の対応表は作品の棚卸し（非公開）。移した後はContentfulで編集しない |
| 0-6 | `fixtures/content/`: テスト用のダミーの作品（Public・Private・下書き・複数カテゴリー・埋め込みありなど、条件ごとに数件）と公開先の設定 | Claude | |

**完了条件:** サーバーで`.htaccess`によるBasic認証とヘッダーの設定が使えると分かっている。バージョンが記録されている。2つのリポジトリがあり、コンテンツのリポジトリに34件のMarkdownと画像が入っている。

### Phase 1: 静的サイトの骨格

WebGLもデザインもない状態で、サイトの構造とデータの流れを完成させる。

| # | 作業 |
|---|---|
| 1-1 | Astroのプロジェクトを作る。`astro check`、Vitest、Playwright、サイトのリポジトリのCIを用意する |
| 1-2 | コンテンツコレクション: `CONTENT_DIR`の`works/`を読み、frontmatterをスキーマで検証する。違反があればファイル名を示してビルドを失敗させる |
| 1-3 | 公開先の振り分け: `audiences/<公開先>.yaml`を読み、`audience`で作品を絞る。Featured・Used inに書いたslugが、その公開先に存在しなければビルドを失敗させる |
| 1-4 | 作品の扱い: 主カテゴリー（`categories`の先頭）、URL（`/:category/:work/`）、関連作品（主カテゴリーが同じ作品、Featuredを含む、新しい順）、下書きの除外 |
| 1-5 | 本文: MDXの部品（YouTube・SoundCloudのプレーヤー、画像、ギャラリー）、Markdownで許可する要素 |
| 1-6 | 画像: `astro:assets`で最適化し、`srcset`を出す。代替テキストが空ならビルド時に警告する |
| 1-7 | ページ: Home（ヒーローの文字、Featured、Capabilities、Archiveの一覧）、作品ページ、404。見た目は最小限 |
| 1-8 | メタデータ: title、description、canonical、OGP、Twitter Card、JSON-LD（Home: ProfilePage、作品: CreativeWork）、sitemap、robots.txt、favicon |
| 1-9 | すべての公開先のビルド、ビルド後の検査（4章） |
| 1-10 | コンテンツのリポジトリのCI（ビルドと検査まで。サーバーへの送信はPhase 7） |

**移したコンテンツについて対応すること:**

- 本文のMarkdownに直接書かれていたHTML（`<iframe>`、`<img>`、`<a>`）は、移行のスクリプトでMarkdownの記法や部品に置き換える（YouTubeの`<iframe>`は5件の作品で使われていた）。置き換えられないものは、許可する要素として扱う（コンセプト6.5）。
- 作品の`embed`（YouTube 17件、SoundCloud 1件）を作品ページでどう見せるか（メイン画像の場所に置くか、画像の下に置くか）。~~外部の埋め込みはCookieを発生させるので、押すまで読み込まない（サムネイルを表示し、押すと再生）形にする（コンセプト6.5、12.7）。~~ → プレーヤーを最初から読み込む形に変えた（差分整理D43）。押すまでサムネイルすら出ないと、動画があることに気づかれにくいため。
- 画像の比率: 現在の`eyecatch`はすべて16:9。Archiveのカードの画像（約4:3）と、作品ページのメイン画像（約2.25:1）では切り抜かれる。切り抜く位置を作品ごとに指定するか、中央で切るかを決める。

**テスト:**

- 単体: スキーマの検証、主カテゴリーとURL、関連作品、公開先の振り分け、下書きの除外、本文の部品の置き換え
- E2E（JSなし）: Homeから全作品のページへリンクで移動できる。作品ページを直接開ける。404が返る
- 検査: `fixtures/`のPrivateのダミーの作品が、Publicの出力に入っていない

**完了条件:** `fixtures/`と本物のコンテンツの両方で`build:all`と検査が通る。JSを切ったブラウザで、全作品を閲覧できる。

**進み具合（2026-12-05）:** 1-1〜1-10を実装した。`fixtures/`では`build:all`・検査・単体テスト（32件）・E2E（JSなし、10件）・`astro check`が通る。本物のコンテンツでは、`CONTENT_LENIENT=1`で`build:all`と検査が通る（警告は、空の`summary`・`eyecatchAlt`と、まだない作品への参照）。

実装の中で決めたこと:

- Publicに載る作品は、すべての公開先に載る（コンセプト12.8）。
- 本文の中のサイト内へのリンクに、公開先の場所（base）を付ける（コンセプト6.2）。
- 404ページは正規のURLを持たないので、canonicalを出さない。
- faviconは現行サイトのものを当面使う。Homeと404のOGPの画像（`public/ogp.png`）は仮のもので、Phase 2で作り直す。
- 自前で置く動画（差分整理D44）の仕組み:
  - 動画は`astro:assets`で扱えないので、出力の`_videos/<slug>/<ファイル>`へそのままコピーする（`src/lib/video-integration.ts`）。コピーするのは、ビルドの出力のHTMLが参照しているファイルだけ。載せない作品は読み込みの段階で取り除いてあるので、その動画は参照されず、出力に入らない。開発サーバーでは、同じURLで作品のフォルダーから返す。
  - URLには、ファイルの中身から作る短いハッシュをクエリ（`?v=`）で付ける。同じ名前のまま動画を差し替えても、ブラウザのキャッシュの古い動画が出ないようにするため。
  - 読み込みでレイアウトがずれないよう、MP4から映像の幅と高さを読み、`<video>`の`width`・`height`に入れる（`src/lib/video.ts`。回転して見せる動画は縦横を入れ替える）。読めないファイルはビルドを止める。
  - 動画は枠（`.video-frame`）に包み、縦横比をCSSの変数（`--video-ratio`）で渡す。枠の幅を`min(100%, 800px, 640px × 縦横比)`にして、最大の幅と高さに収める。再生ボタン（動画の全体を覆い、中央に丸い印を描く）は、HTMLでは`hidden`で出しておき、`src/scripts/videos.ts`が見せる。本文の`::video`とfrontmatterの`embed`は、同じ形のHTMLにする。
  - ポスター画像（再生前に出す静止画）は、frontmatterでは`astro:assets`で最適化する。本文の`::video`の`poster`は、動画と同じくそのままコピーする。
  - 文の中の`:名前`（「注意:これ」「10:30」など）もdirectiveの記法として読まれ、そのままでは消えてしまう。そのため、元の文字に戻す。`::`・`:::`で`video`以外の名前を書くと、ビルドを止める。

- 作品ページの本文の幅は、画面の幅が1281px以上のときだけ800pxにして、右に目次を置く（差分整理D45）。1280px以下では上限を設けない（画面の幅に合わせて伸びる）。YouTube・SoundCloudの埋め込み（frontmatterの`embed`と本文の両方）は、最大で幅800pxにして中央に置く。YouTubeは16:9で固定なので、高さは最大450pxになる。SoundCloudは高さが決まっているので、幅だけを決める。
- 本文の画像も、動画と同じく最大で幅800px・高さ640pxに収め、中央に置く（縦横比は保ち、元の幅より大きくはしない）。CSSは画像の縦横比を読めないので、ビルドのときに作品のフォルダーの画像から幅と高さを読み、`style`の変数（`--image-width`・`--image-ratio`）で渡す（`src/lib/markdown/plugins.ts`の`imageSizePlugin`）。Astroは画像に印を付ける段階（hast）の属性で最適化した`<img>`を書き出すので、その前の段階（mdast）で付ける。

### Phase 2: PCのデザイン

| # | 作業 | 備考 |
|---|---|---|
| 2-1 | デザインのトークン: 色、文字の大きさ、余白、角丸。Figmaの正確な値を使う | 差分整理4章の値は近似 |
| 2-2 | 共通の部品: ボタン、セクションの見出し（英字ラベル + 日本語）、WorkCard、Dialog | |
| 2-3 | Hero（静止画）: 文字の配置、静的フォールバックの画像（Orbは左）、godrayをCSSで重ねる、「SCROLL」、左上の「戻る」でロゴだけの場面に切り替える | D6、D22。WebGLなしでも動く |
| 2-4 | Featured（静止画）: 汎用のカード（作品名、ひとことの説明、紹介文、ボタン、レンダリング画像がカードからはみ出す配置）と、PublicのFeaturedの作品ごとの設定 | D10、D28。PrivateのFeaturedも同じカードで描けることを`fixtures/`で確かめる |
| 2-5 | Capabilities | D9 |
| 2-6 | Archive: カードの一覧、絞り込み（カテゴリー・発表時期とも一つだけ選ぶ）、検索、並び替え、URLのクエリとの同期、該当なしの表示、`aria-live` | D4、D26 |
| 2-7 | 作品ページ: 単体のページのデザイン | D8 |
| 2-8 | 作品のモーダル: `fetch`して本文を取り出し、`<dialog>`で開く。`pushState`、戻るボタン、Esc、フォーカスの移動、背景のスクロールの固定、先読み、モーダルの中での作品の移動、「もっと見る」 | 差分整理2.3、D14 |
| 2-9 | Contactのモーダル | D13 |
| 2-10 | フッター（U6の結論しだい）、404のデザイン | |

**テスト（E2E）:**

- Archive: 絞り込み・検索・並び替えの結果、URLのクエリから状態を復元できる、戻るボタン
- 作品のモーダル: 開く、閉じる（3通り）、URLとタイトルが変わって戻る、履歴を戻して閉じるとスクロール位置は開く前のまま、閉じた後にフォーカスがリンクへ戻る、モーダルを開いたまま再読み込みすると単体のページになる、「もっと見る」でArchiveが絞り込まれる
- Contact: 開閉、フォーカス、URLとタイトルが変わって戻る、履歴を戻して閉じるとスクロール位置は開く前のまま、開いたまま再読み込みすると単体のページになる
- キーボードだけで、すべての操作ができる

**完了条件:** デスクトップでFigmaのデザインと見比べて確認が取れている。

**進み具合（2026-12-05）:** 2-1〜2-10を実装した。`fixtures/`では、ビルド後の検査・単体テスト（36件）・E2E（JSなし11件、JSあり18件）・`astro check`が通る。本物のコンテンツでも、`CONTENT_LENIENT=1`でビルドと検査が通る。

実装の中で決めたこと:

- **画像は `src/assets/` に置き、`astro:assets`で最適化する。** `public/`に置いたファイルは最適化されず、そのまま出力される。ヒーローの静止画とgodrayは、元のPNGを`src/assets/hero/`に置いた。
- **Contactは単体のページ`/contact/`を持つ（2026-12-07に変更）。** Homeでは`<dialog>`のモーダルで開き、`pushState`でURLを`/contact/`に変える。再読み込みや直接のアクセス、JSがないときは単体のページを表示する。中身は`ContactContent.astro`にまとめ、両方で使う。そのため、フッターは設けない（U6、Figmaのデザイン案どおり）。当初は`#contact`へのリンクと`:target`で見せていたが、URLで直接開けるように改めた。古いURL`/#contact`との互換は持たない。
- **Featuredの紹介文とボタンは、作品ごとのYAMLに書く。** Publicは`src/featured/<slug>/featured.yaml`、Privateはコンテンツのリポジトリの`private-featured/<slug>/featured.yaml`（同じ形）。背景を透過したレンダリング画像（`image`）は、カードからはみ出す箱（`.featured-card__visual`）に置く。~~まだない作品は、作品の`eyecatch`をカードの中に置く~~ → 2026-12-10に廃止。レンダリング画像も3Dモデルもない作品では、箱は空になる。
- **公開先に載せない作品は、コンテンツの読み込みの段階で取り除く**（`src/lib/content/audience-loader.ts`）。ページに出していなくても、コレクションに入っている作品の画像はAstroが出力に書き出すため。Phase 1の時点では、限定公開と下書きの作品の元画像がPublicの出力に入っていた（公開前に、強化した検査で見つけて直した）。
- **ビルド後の検査に、画像の漏れの確認を足した。** 載せない作品・PrivateのFeaturedのファイルと中身が同じファイルがないか、Privateだけの内容が使う画像（元の画像が同じもの）がPublicにないか。
- Archiveの発表時期の区切りは、Figmaのデザイン案のとおり固定（〜2015年、2016〜2019年、2020年〜）。検索は、全角・半角、大文字・小文字、カタカナ・ひらがなを区別しない。
- 作品ページの中身の見た目（`src/styles/work-detail.css`）は、Homeのモーダルにも同じ中身を入れるので、部品に閉じた（scoped）スタイルにせず共通にした。
- **長さの単位:** 文字に関わる長さ（文字の大きさ、字間、段落の間隔など）だけを`rem`・`em`にし、それ以外は8の倍数の`px`にした。Figmaの角丸を実測し、モーダルは48px、作品ページの画像とFeaturedのカードは32px、Archiveとスキルのカードは20px（8の倍数ではないが実測値）にした（2026-12-05）。
- **Homeの背景（2026-12-05の調整）:** グラデーションとOrbは画面に固定した背景（`HomeBackdrop.astro`）にし、スクロールしても付いてくる。ヒーローが半分より上へ出たら、背景をぼかす（2026-12-11に、スクロール量に合わせて次第にぼかす形へ変更。Phase 4）。Orbの静止画は大きさを固定する（Orbの直径が約384px）。Phase 3のWebGLのcanvasもこの背景に置く。
- **godray:** ヒーローの見出しより上に重ね、20%の明るさで加算合成する（`mix-blend-mode: plus-lighter`、`opacity: 0.2`）。画面の上辺の中央から(-120px, -56px)ずらした位置に、画像の上辺の中央を合わせる。
- **セクションの英字ラベル:** 本文の箱の幅にかかわらず、画面の左端から`--page-inline`（80px）の位置に置く。FEATUREDは、Featuredの間はstickyで左上に付いてくる（カードより後ろに描く）。
- **並び順:** 一つのスイッチにし、どこを押しても新しい順と古い順が入れ替わる。
- **Contactのアイコン:** デザインの素材のSVG（mail、github、x）の形をそのまま使う。見た目の大きさがそろうように、長辺をmail 32px、GitHub 36px、X 30pxにする（2026-12-07）。
- **Contactのロゴ:** 「wararyo」の文字ではなく、ロゴ（`Logo.astro`）を幅320px（Figmaの実測）で置く（2026-12-07）。
- E2Eは4322番、プレビューは4323番のポートを使う（開発サーバーの4321番と分ける）。Astro 7は、同じプロジェクトでプレビューのサーバーを同時に2つ立てられない。

残っていること:

- Featuredのレンダリング画像（背景透過）。CapsuleChordとMameJogの分（wararyo）
- CapsuleChordの「公式サイトへ移動」のURL（wararyo）
- Homeと404のOGPの画像（`public/ogp.png`は仮）
- 「もっと見る」のカードが出る場合はE2Eで確かめていない（`fixtures/`に同じカテゴリの作品が9件以上ないため）。出ない場合のE2E、件数の単体テスト、URLのクエリからArchiveを復元するE2Eで代えている

### Phase 3: WebGL

順番は、ヒーロー（3-1、3-3、3-5、3-6、3-7のデスクトップ）→ Featured（3-4）→ rendererの共有（3-2）→ 両方を同時に描いたときの計測（3-7）とする（2026-12-06、差分整理D36）。

| # | 作業 | 備考 |
|---|---|---|
| 3-1 | プロトタイプのモジュールを`src/webgl/`へ移す（6章） | 済み（ヒーローは2026-12-06、開発用のGPUの時間計測は2026-12-11） |
| 3-3 | ヒーロー: Orbを左へ、群れの横断の導入、ロゴだけの場面から文字の場面への切り替え、ロゴと群れの前後関係 | D5、D6、D33〜D35。済み（ロゴが現れるアニメーションは2026-12-07） |
| 3-5 | 止める条件: ヒーローが画面外、作品のモーダルを開いている、タブが非表示、reduced-motion（途中で変わった場合も）。Phase 4で、背景のぼかしが最大の間（80lvhより下までスクロールしたとき）も足した（2026-12-12） | 済み |
| 3-6 | フォールバック: WebGL2なし、読み込みの失敗、シェーダーの失敗、context lost、品質の最低の段でも20fpsに届かない（プロトタイプで未実装だった動作を実装する） | コンセプト8.7。済み |
| 3-4 | Featuredの3Dモデル: GLTFLoader + Meshopt（またはDraco）+ KTX2、近づいてから読み込む、画像からの切り替え、動き（D39）。PrivateのFeaturedのモデルは`CONTENT_DIR`から読み込む | D10、D39、D40。CapsuleChordは済み（2026-12-09）。MameJogも済み（2026-12-11）。PrivateのFeaturedには3Dモデルを置かない（画像だけ。2026-12-11、wararyo）ので、対応しない |
| 3-2 | ~~rendererを共有する仕組み: 1つのcanvasに、ヒーローとFeaturedの各モデルを`setViewport`/`setScissor`で描く~~ | **作らない**（2026-12-11、wararyoの判断。D36）。カードごとのcanvasのままでも、デスクトップではどの場面も60fpsで、同時に描くのは最大2つ（ヒーローとFeatured、またはFeatured 2枚）のため |
| 3-7 | 性能の計測: ヒーローとFeaturedを同時に描いたときを含め、デスクトップ、Android、iPad、iPhone（U8）で測る | コンセプト8.10の採用ゲート。デスクトップの分は済み（2026-12-11。コンセプト8.9）。画素の比が2の画面とモバイルは、Phase 4で測る |

**テスト:**

- E2E（SwiftShader。正しさの確認だけに使う）: WebGLが準備できたらcanvasに切り替わる、reduced-motionでは始まらない、WebGLを無効にすると静止画のまま、`webglcontextlost`で静止画へ戻る、ページを離れるときに解放される
- 実機: 屈折の見え方（前景の群れが球の中に映り込まない）、フレームレート、Long Task

**完了条件:** コンセプト8.10の採用ゲートを満たす。満たせない部分は、静止画で公開できる状態にしておく。

**進み具合（2026-12-06）:** ヒーローを実装した。`fixtures/`では、型チェック・単体テスト（86件）・ビルド後の検査・E2E（JSなし11件、JSあり18件、WebGL 17件）（2026-12-07の時点）が通る。デスクトップ（1440×900、画素の比1）で60fps（60Hzの画面）。計測の結果はコンセプト8.9。

実装の中で決めたこと:

- **層を3つに分けた。** 起動（`scripts/webgl-boot.ts`）、Stage（`webgl/core/Stage.ts`）、シーン（`webgl/hero/HeroScene.ts`）。rendererの共有（3-2）は、Stageに複数のView（`StageView`）を足す形で行う。
- **構図は静止画と同じにした。** 984pxの静止画と同じ写り方になるよう画角を決め、Orbを左へ寄せるのは投影の窓をずらして行う（コンセプト8.13）。
- **godrayはWebGLで描かない**（D33）。Phase 2のCSSの画像を、canvasの上に加算で重ねる。
- **導入は「ロゴだけの場面 → 群れの横断 → 文字」**（D34）。状態は`<html data-intro>`（`pending` / `crossing` / `clearing`（ロゴを消し、何も出さない間）/ `done`）に出し、遷移は`scripts/hero-intro-state.ts`の純粋な関数で単体テストする。導入の間のロゴの場面は、群れのいない静止画（`Concept-Before-Intro-Transparent.png`）を出す。
- **ロゴは素材のSVGにした**（`components/common/Logo.astro`）。ヒーローの小さいロゴと、ロゴだけの場面の大きなロゴ（Figmaの実測で幅490px、左端を画面の中央に、上下を43%に置く）の両方で使う。
- **群れが横切る間は、ロゴをWebGLの中に描く**（D35、`webgl/hero/logo-plane.ts`）。SVGを`data:`のURLで画像にするので、Phase 6でContent-Security-Policyを決めるときは、`img-src`に`data:`を含める。
- **ロゴの場面の画面下部のグラデーション**（2026-12-07、差分整理D37、`webgl/hero/intro-glow.ts`）。WebGLのときは、Constellationの後に画面全体の板（`intro-glow-plane.ts`）として描き、本番のパスの深度でOrbと群れの画素を避ける（Orbと群れは手前、Constellationは奥に見える。2026-12-07）。WebGLがないときやロゴをDOMで見せるときは、`HomeBackdrop.astro`のDOMの層で描く。形の値は`intro-glow.ts`の1か所に置き、DOMの層にはインラインのスタイルで渡す。見え方は大きなロゴに従う（導入ではWebGLのロゴの現れ具合、それ以外はロゴの入れ物とSVGの不透明度）。「戻る」の場面は`<html data-hero-scene="logo-only">`で背景に知らせる。
- **ロゴが現れるアニメーションは、ロゴの板のシェーダーで描く**（2026-12-07、`webgl/hero/logo-reveal.ts`）。導入は、ロゴが現れ終わったという節目（`hero-intro:logo-revealed`）を待ってから群れを横切らせる。そのため、WebGLの準備から群れが横切り始めるまでが約2.4秒になった（以前は1.2秒）。
- **品質の判定は、群れが横切り始めてから測る**（いちばん重い場面を含めるため）。lowでも20fps未満なら静止画に戻す。
- **E2EにWebGLのプロジェクトを足した**（`chromium-webgl`、SwiftShader）。SwiftShaderは数fpsしか出ないので、WebGLのテストでは`requestAnimationFrame`に渡る時刻を一定の間隔に見せかけ、品質の判定の結果を決まったものにする。同時に動かすと時間で結果が変わるので、WebGLのテストは1つずつ順番に流す。Playwrightのロールの検索は`inert`を考えないので、導入の間のロゴの読み上げは、ロゴの場面の中で数える。JSありの既存のテスト（`chromium`）はWebGLを切り、静止画で動かす。

**進み具合（2026-12-09）:** FeaturedのCapsuleChordの3Dモデルを実装した（3-4の最初の1件）。`fixtures/`では、型チェック・単体テスト（102件）・ビルド後の検査・E2E（57件。うちFeaturedのWebGL 6件）が通る。ヒーローとFeaturedを同時に描いても、デスクトップで60fps（コンセプト8.9）。

**進み具合（2026-12-11）:** FeaturedのMameJogの3Dモデルを足した。`fixtures/`では、型チェック・単体テスト（110件）・ビルド後の検査・E2E（58件）が通る。

3-4で決めたこと:

- **CapsuleChordのWebサイトの3D表示を移した。** モデル（Dracoで圧縮した`.glb`、288KB）はそのまま使う。ライティング（`RoomEnvironment`の環境、平行光源2つと半球光、影、ACESのトーンマッピング）、カメラ（画角30°、モデルの大きさから距離を決める）、ボタンの光、画面（画面の画像、和音名「C」、拍に合わせて光る枠）も同じにした。ボタンを押す操作と音は移さない。
- **canvasの中でのモデルの位置は、カメラの首振り（`pan`・`tilt`）で動かす**（2026-12-09、wararyoの要望）。カメラの位置はそのままで向きだけを変えるので、モデルが中心から外れるほど、わずかに写り方が変わる。
- **画像とcanvasの箱は`.featured-card__visual`そのものにする**（2026-12-10、wararyoの判断）。箱はカードの幅に対する割合で絶対配置し（左端-22%、幅64%、縦はカードの中央。1440pxの画面で約684px）、正方形に固定する（2026-12-10。箱の縦横比の設定`aspectRatio`は廃止した。レンダリング画像も1:1で用意する）、画面の幅に合わせて伸び縮みさせる。画像とcanvasは箱を埋めて重ねるだけにする。本文はグリッドの右の列に置き、左の列は箱のための空きにする。幅832px以下の1列の画面では、箱を本文の上の流れに戻す（モバイルのデザインはPhase 4）。モデルの写り方は、この箱に対する`fov`・`zoom`・`pan`・`tilt`だけで決まる。モデルが収まらないときは`zoom`を大きくする。
  - これに合わせて、箱を広げる倍率（`canvasScale`）と、画角を広げて補う仕組みは廃止した（2026-12-09に足し、2026-12-10に廃止）。CapsuleChordの値は、見え方がほぼ変わらないよう換算した（`zoom` 0.8 → 0.96、`fov` 40 → 47。カメラの見下ろす角度がわずかに変わる）。
- **スキーマ（`src/lib/content/schema.ts`）を変えたときは、開発サーバーを起動し直す。** 起動したままでは、新しい項目がYAMLから読み込まれない。また、`npm run build`と`astro check`は開発サーバーと`.astro/`のキャッシュを共有するので、開発サーバーと違う`CONTENT_DIR`で動かすと、開発サーバーの画像の読み込みが壊れる（`LocalImageUsedWrongly`）。そのときは開発サーバーを止め、`.astro/`を消して起動し直す。
- **パースの強さは画角（`fov`）で変える。** 画角を広げると、見る向きと写る大きさを保ったままカメラが近づく。30°で元の実装と同じ構図になる。CapsuleChordは50°にした（2026-12-09、wararyoの要望）。
- **動きはマウスに合わせて傾けるだけ**（D39）。追従はフレームレートに依存しない形（`followFactor`）にした。傾きは、静止の向き（`rotation`）にワールド座標の軸（X・Z）の回りで掛ける（2026-12-10、wararyoの要望。モデルのローカルの軸で回すと、静止の向きによってはマウスを動かした方向と傾く方向がずれるため。`webgl/featured/world-tilt.ts`）。
- **canvasはカードごとに持つ**（D40。3-2までの暫定）。canvasはカードからはみ出す箱（`.featured-card__visual`）に入れ、初回の描画が済んだら画像から切り替える。起動は`scripts/featured-webgl-boot.ts`、入口は`webgl/featured/start-featured.ts`、描画は`webgl/featured/ModelView.ts`（`StageView`）。止める条件の配線は、ヒーローと共通の`scripts/webgl-pause.ts`にまとめた。
- **読み込みの時期:** ヒーローの導入が終わり、カードが画面の下端から200px以内に近づいてから。ヒーローが静止画に戻っていれば（遅い端末、WebGLが使えない）、Featuredも始めない。品質の自動切り替えは、Featuredでも描き始めてから測る。
- **作品ごとの値は`featured.yaml`の`model`に書く**（`src`、`preset`、`rotation`（度）、`pointerTilt`（度）、`zoom`、`fov`（画角。度）、`pan`・`tilt`（カメラの首振り。度））。CapsuleChord固有の材質と画面は、`preset: capsulechord`で選ぶコードの部品（`webgl/featured/presets/capsulechord/`）にした。角度の調整は、YAMLを書き換えて保存すると開発サーバーが再読み込みするので、専用の調整ツールは作らない（2026-12-09、wararyoの判断）。導入を飛ばすには`/?intro=0#featured`を開く。
- **モデルの置き場所:** 3.1の構成の`public/models/`ではなく、YAMLと同じ`src/featured/<slug>/`に置き、`import.meta.glob`の`?url`でハッシュ付きの`/_astro/`のURLにする（長くキャッシュできる）。見つからなければビルドを止める。
- **Dracoのデコーダー**は、threeに入っているglTF用のもの（`examples/jsm/libs/draco/gltf/`）を`?url`で配信する。threeの`DRACOLoader`が既定で参照する別のデコーダー（約1MB）も出力に書き出されるが、読み込まれることはない。
- **PrivateのFeaturedのモデルは、まだ扱わない。** Privateのカードに`model`があれば、ビルドを止める。載せるときに、`CONTENT_DIR`からの読み込みとビルド後の検査の強化を合わせて計画する。
- ビルド後の検査で、`data-featured-model`のモデルのURLが実在することも確かめる。
- **MameJogの作り込みは`preset: mamejog`**（`webgl/featured/presets/mamejog/`。2026-12-11）。CapsuleChordのボタンを写して手を入れ、**CapsuleChordのpresetとはコードを共有しない**（光の色と印字があり、違いが大きいため。wararyoの判断）。
  - ボタン（材質`Silicone`のメッシュすべて）: 光の色をノードの名前の先頭で決める（`Sync`は青、`Cue`はオレンジ、`Play`は緑、`HotCue`などは白。値は仮で、`buttons.ts`の定数）。元の材質の`emissiveTexture`（2つ目のUV）を印字のマスクにし、白の部分は黒いマットな素材にして光らせない。黒の部分は今までのボタンの見た目のまま。
  - ジョグの円盤（材質`Disc`）: 同じマスクで、黒の部分を金属（`disc.ts`の定数）、白の部分をモデルの`PLA_White`の色・粗さ・金属感にする。
    - 金属の上面に、スピン仕上げのような異方性の反射と、レコードのような同心円の溝を付ける（2026-12-11）。円盤の中心と回転軸は形の大きさから求め（いちばん薄い向きが回転軸）、threeの`anisotropy`の伸ばす向きを、シェーダーで中心から外へ向かう向きに上書きする。溝は中心からの距離で法線を波打たせ、1画素に溝が収まらない所では薄めてちらつきを防ぐ。強さと溝の間隔は仮の値（`ANISOTROPY`、`GROOVE`）。
  - 右のジョグ（ノード`DiscR`）を、上から見て時計回りに90rpmで回す（2026-12-11、`presets/mamejog/spin.ts`）。`DiscR`は原点が円盤の中心にあり、ノードのY軸が回転軸。回転はStageの時刻で進めるので、止めている間は止まる。左のジョグは回さない。
  - ボタンの光のシェーダーは、threeの`worldPosition`に頼らず、自分で位置を求める（環境マップも影もないときに、threeが`worldPosition`を作らずコンパイルに失敗するため。CapsuleChordのボタンも同じ。2026-12-11）。
  - モデルの`emissiveFactor`は0のままなので、`emissiveTexture`はマスクとしてだけ使い、光らせない。
  - 角度などは、いったんCapsuleChordと同じ値にした。
- **レンダリング画像は、WebGLで描いた絵から書き出す**（2026-12-11、wararyoの判断）。開発サーバーを動かした状態で`npm run render:featured`を実行すると、`src/featured/<slug>/render.png`（1382×1382px、背景透過）を書き出す（`scripts/render-featured.ts`。Playwrightのブラウザーから、開発サーバーでだけ使える書き出しの関数`window.__featuredCapture`を呼ぶ）。マウスの傾きはなし、時刻は右のジョグが元の向きで、CapsuleChordの画面の枠が光っていない所。`featured.yaml`の`image`に指定し、canvasと同じ影（`drop-shadow`）を付ける。角度などを変えたら、書き出し直す。
- **AOの効き方を0〜1に収める**（2026-12-11、`webgl/featured/ao-clamp.ts`）。threeのAOは`(テクスチャの値 − 1) × 強さ + 1`なので、強さ3ではテクスチャが0.67より暗い所でマイナスになる。マイナスの光はACESのトーンマッピングで明るい色になり、MameJogのノブの根本（AOが0.13）が白く見えていた。threeの`aomap_fragment`を写して`clamp`を足し、`ModelView`でaoMapを持つすべての材質に掛ける（presetに関わらず）。threeを上げて`aomap_fragment`の形が変わったら、単体テストで気づける。
- E2Eでは、`fixtures/`の`sample-product`のカードに、presetなしでCapsuleChordのモデルを借りて付けている。`sample-web`のカードには、MameJogのモデルを`preset: mamejog`で付け、シェーダーがSwiftShaderでもコンパイルできることを確かめる。画像との切り替えを確かめるため、テスト用の図形のレンダリング画像（`src/featured/sample-product/render.png`）も付けている。

**Phase 3の完了（2026-12-11）:** 3-2を作らないと決め、残りの作業を片付けた。`fixtures/`では、型チェック・単体テスト（118件）・ビルド後の検査・E2E（59件）が通る。デスクトップでは採用ゲート（コンセプト8.10）を満たす。

Phase 3の最後に決めたこと・片付けたこと（2026-12-11）:

- **rendererは共有しない**（3-2、D36、D40）。
- **調整中だった値を、今の値で決定とする**（wararyoの判断）。画面下部のグラデーションの形（`INTRO_GLOW`）、導入の曲線、ロゴの現れ方（`LOGO_REVEAL`）、横切るまでの間、Featuredの角度など（各作品の`featured.yaml`）、MameJogのボタンの光の色・円盤の金属・異方性の反射・溝の値。変えるときは、開発サーバーの`?introDebug=1`、`?logoRevealMs=`、`featured.yaml`の保存による再読み込みで見ながら調整する。
- **画面のフォント（MNoto Sans alpha）のライセンス:** SIL Open Font License 1.1（元のNoto Sansのライセンス。MNoto Sans alphaのREADMEにもOFLと書かれている）。著作権表示とライセンスの本文を`src/assets/webgl/capsulechord/OFL.txt`に置き、配信するフォントのファイル（woff2）のnameテーブルにも、ライセンスの記述とURLを書き込んだ。
- **開発用のGPUの時間計測を移した**（`webgl/debug/gpu-timing.ts`）。開発サーバーで`?gpuTiming=1`を付けると、Stageごと（`hero`、`featured:<slug>`）の1フレームの描画のGPUの時間を測る（consoleで`__gpuTiming.report()`）。プロトタイプはパスごとに測っていたが、本番ではViewの描画全体を1つにまとめて測る。本番のビルドには入らない。デスクトップでは、ヒーローが約1.2ms、CapsuleChordが約1.9ms（中央値）。
- **読み込みの直後のLong Task（ヒーロー、約120〜150ms）は減らさない。** 1回だけで、LCPの後に起きるため（コンセプト8.10の1を満たす）。
- **E2E:** ページを離れたときにFeaturedのWebGLを解放するテストを足した。ヒーローとFeaturedのWebGLのテストを同時に流すと、SwiftShaderの処理を取り合って準備が15秒に間に合わないことがあったので、Featuredのテストはヒーローのテストの後に流す（Playwrightの`chromium-webgl-featured`、`dependencies`）。

Phase 4へ持ち越すこと:

- 画素の比が2の画面での計測、モバイル（Android、iPad、iPhone）での計測（3-7、U8）

### Phase 4: モバイル

| # | 作業 | 担当 |
|---|---|---|
| 4-1 | モバイルのデザイン | ~~wararyo（Figma）~~ → Claude（コードの上でデザインし、プレビューで確認する。2026-12-11、差分整理D11・D41） |
| 4-2 | レスポンシブの実装。WebGLの構図（Orbの位置）、Featuredのモデルの配置、モーダル、Archiveの絞り込み | Claude |
| 4-3 | 320×568の縦画面、568×320の横画面、タッチ操作、実機での確認 | 両方 |
| 4-4 | 画素の比が2の画面とモバイル（Android、iPad、iPhone）での性能の計測（3-7の残り、U8） | wararyo（実機）、Claude（記録） |

**進み具合（2026-12-11）:** 4-1・4-2を実装した。`fixtures/`では、型チェック・単体テスト（121件）・ビルド後の検査・E2E（スマートフォンとタブレットのテストを足した）が通る。プレビューで、375×812、320×568、568×320、768×1024、1024×768、1440×900を確認した。実機での確認と計測（4-3・4-4）は残っている。

実装の中で決めたこと:

- **ブレークポイント**は3段（スマートフォン〜560px、タブレット561〜1024px、デスクトップ1025px〜。`src/lib/breakpoints.ts`）。CSSの`@media`には変数を使えないので同じ値を直接書く。値を変えるときは`max-width: 560px`・`max-width: 1024px`を検索してそろえる。デザインの内容は差分整理D41。
- **Orbの位置と大きさはCSSだけで決め、WebGLはそれを測る**（2026-12-12）。背景の静止画（`HomeBackdrop.astro`の`.backdrop__still`）の位置と大きさを、デスクトップ・縦長の狭い画面・横長の狭い画面ごとにCSSで決める（背景をコンテナにした`cqw`・`cqh`も使う）。WebGLは、canvasの大きさが変わるたびに静止画を`getBoundingClientRect()`で測り（`HeroScene.ts`の`measureStill`）、Orbを同じ中心・同じ大きさで描く。導入のロゴをDOMのロゴから測るのと同じ考え方で、数字をCSSとTSの2か所に持たないため（以前は`layout.ts`に同じ式を書いていたが、CSSで`svh`などを混ぜて調整するとTSで再現しにくくなった）。そのため、静止画は`display: none`にせず、`transform`のアニメーションも付けない。測れないときは、デスクトップの構図（`desktopStillRect`）にする。Orbを縮めるときは、画角を広げて写る範囲を広げる（群れやConstellationも一緒に縮む）。
- **背景の高さを`100lvh`に固定した**（URLバーを隠したときの画面の高さ）。モバイルでURLバーが出入りしても背景とcanvasの大きさが変わらず、WebGLの`resize`（Constellationの作り直しなど）が走らない。
- **背景のぼかしは、スクロール量に合わせて次第に強める**（2026-12-11、wararyoの要望。`scripts/backdrop-blur.ts`）。スクロール量0ではぼかさず、80lvh（背景の高さの80%）で、CSSで指定した最も強いぼかし（`HomeBackdrop.astro`の`--backdrop-blur`、12px）になる。強さはスクロールに直接は合わせず、目標へ滑らかに追従させる（`followFactor`、速さ`BLUR_FOLLOW_RATE`）。reduced-motionでは追従させない。ぼかしは背景の上に重ねた層（`.backdrop::after`）の`backdrop-filter`で掛け、ぼかさない間は外す。背景そのものに`filter: blur`を掛けると、要素の外を透明として混ぜるので端が透け、ぼかしの強さによって画面の端が暗くなったりちらついたりした（後ろを同じグラデーションにしても直らなかった）。`backdrop-filter`は端の外を内側の画素で埋めるので、端が透けない（2026-12-11、wararyoの案）。以前の「ヒーローが半分より上へ出たら、0.6秒で切り替える」形は、狭い画面でヒーローが画面より高くなると最初からぼけていたので、いったん「ヒーローの下端が画面の中ほどより上へ出たら」に直したうえで、この形に置き換えた。
- **ページの背景は、どのページでもHomeの背景と同じグラデーション（`--gradient-hero`）を画面に固定して敷く**（2026-12-11、wararyoの要望。`global.css`の`body::before`、高さ100lvh）。Homeの背景をぼかすと端がぼけて後ろが透けるので、後ろを同じグラデーションにして、端が暗く見えたり、ぼかしの強さが変わるときに端がちらついたりしないようにする。以前のbodyの背景（`--gradient-page`、ページと一緒にスクロール）と、404・Contactのページの背景は外した。`html`の背景も同じグラデーション（`fixed`）にし、引っ張ったときに見える色をそろえる
- **縦長の画面のヒーローの余白は、ヒーローの側に持たせる。** 文字の箱に持たせると、文字の後ろのぼかし（`.hero__content::before`）がOrbまで覆う。
- **デスクトップより狭い画面のヒーローの本文は、`<br>`を外し、マークアップに入れた`<wbr>`の位置（文節の切れ目）でだけ折り返す。** `word-break: keep-all`で文字の間では折り返さないようにする（`word-break: auto-phrase`はSafariとFirefoxが対応していないため）。句読点の後ろでは折り返してしまうので、句読点を含めてひとまとまりにしたいところは`.hero__phrase`（`nowrap`）で包む。1つの文節が1行に入らないときだけ、`overflow-wrap: anywhere`で文字の間でも折り返す。見出しは縦では改行を残し、1行に収まるよう縮める（横長のスマートフォンでだけ`auto-phrase`にする）。
- **Featuredのsummaryとdescriptionは、データに書いた区切りで折り返す**（差分整理D42）。`|`が文節の切れ目、改行がデスクトップでの改行。解析は`lib/line-break.ts`、表示は`components/common/PhraseText.astro`。文節を`<span>`にし、画面の幅によらずそれを`inline-block`にする（デスクトップの改行は1440pxの幅で収まるように書いているので、幅の狭いデスクトップでは改行の前の行が折り返す。そのときも文節の途中で折れないようにする。wararyoの要望）。inline-blockの前後は折り返せるので、ヒーローと違って`<wbr>`も`keep-all`も要らず、句読点の後ろでも文節の途中では折れない（ひとまとまりを包む記号を、データに増やさずに済む）。1つの文節が1行に入らないときは、その中で折り返す。デスクトップの改行（`<br class="phrase-br">`）は狭い画面では消す。区切りを書いていない文字列は、今までどおり普通に折り返す。summaryはWorkCard・作品ページ・metaのdescriptionでも使うので、スキーマで区切りを取り除いた文字列にし、区切り付きの元の文字列は`summaryMarked`に残す（Featuredのカードだけが使う）。E2Eで、区切りがほかの場所へ漏れないこと、幅の狭いデスクトップとスマートフォンで文節の途中で折り返さないことを確かめる。
- **ビルドでは、コンテンツの読み込みのキャッシュを使わない**（`scripts/build.ts`が`astro build --force`を呼ぶ）。Astroは読み込んだ結果を`data-store.json`に保存し、`content.config.ts`のファイルの中身が変わったときにしか捨てない。そこから読み込むスキーマ（`lib/content/schema.ts`）だけを変えると、内容の変わっていない作品は古いスキーマで読んだデータのままになる（`summaryMarked`を足したとき、Featuredのsummaryが出なくなった）。開発サーバーでスキーマを変えたときは、`npm run dev -- --force`で起動し直す。
- **Contactの単体のページ（`/contact/`）も、狭い画面ではモーダルと同じシートの形**にする。シートの余白と角丸は`global.css`の`--sheet-top`・`--sheet-inline`・`--sheet-radius`にまとめた。
- **ホバーで背景の色を変える指定は`@media (hover: hover)`の中に入れた。** タッチ端末で押した後に色が残らないようにするため。文字ボタン（`.text-button`）の高さは44px以上にした。
- **Featuredの3Dモデルを、タッチのドラッグでも傾ける**（2026-12-11、差分整理D39を改めた）。canvasの中央の円（直径は幅・高さの60%）の中で触れたときだけ、`touchstart`で`preventDefault`してスクロールを止める（`touch-action`は要素全体にしか指定できないため、Pointer EventsではなくTouch Eventsを使う）。canvasは準備ができてからだけタッチを受ける（`pointer-events: auto`）。傾く量は、ドラッグの差を「画面の幅・高さの半分で1」にして、マウスの位置と同じ形で`ModelView.setPointer`に渡すので、平滑と戻り方はマウスと同じ。角度の倍率は2倍にする（`TOUCH_TILT_SCALE`。マウスと同じでは分かりにくかったため。wararyoの要望）。複数の指では最初の指だけに従い、傾けている間に増えた指でもスクロールと拡大を止める。E2Eでは、CDPでタッチを送り、円の中だけで止めることを確かめる
- E2Eに`chromium-mobile`（Pixel 7）と`chromium-tablet`（768×1024）のプロジェクトを足した（`tests/e2e/mobile.spec.ts`。WebGLは切る）。WebGLのテストにも、スマートフォンの画面で準備できることを足した。

残っていること:

- 実機での確認（iPhone、Android、iPad）: 見た目、タッチ、モーダルを開いたときに背後がスクロールしないこと（iOSで`overflow: hidden`が効くか）
- 性能の計測（4-4）。結果はコンセプト8.9に書く。iPhoneで採用ゲート（コンセプト8.10）を満たさなければ、Featuredを静止画にするか、品質の段を足すかを相談する

### Phase 5: 音声

| # | 作業 | 備考 |
|---|---|---|
| 5-1 | BGMとSEの素材 | wararyo（制作）。済み（2026-12-21。下の「素材」） |
| 5-2 | 素材の変換と配置: WAVからOpusへの変換、ループのつなぎ目に無音が入らないことの確認 | Claude。下の「素材」 |
| 5-3 | イントロ画面: 「音ありで続行」「音なしで続行」「スキップ」、出す条件（JSとWebGLが使えるとき）、イントロを最後まで見たかの記録（`localStorage`） | D7、D23。下の「イントロ」 |
| 5-4 | 音楽の再生の仕組み: 拍の時計（トランスポート）、状態遷移、音源の再生 | Claude。下の「仕組み」「状態遷移」 |
| 5-5 | 音のオン／オフのボタン、タブが非表示のときの扱い、作品の動画との連携（`canAutoplayWithSound()`） | 差分整理2.1、D43。下の「周りとの関係」 |
| 5-6 | 群れの横断と音楽のずれの調整 | wararyo（定数を調整する） |
| 5-7 | 「もっと見る」からHomeへ来たときの扱い | U7 |

以下は、2026-12-21にwararyoと決めたこと（差分整理D46〜D49）。差分整理2.1の「音声フェーズで決めること」の答えにあたる。

**素材**

- 曲は5つ。BPM（1分間の拍の数）はすべて102、4/4拍子で、1小節は240/102 ≒ 2.353秒。
  - Intro（2.5小節）: 群れが画面を横切るときに鳴る。BGMというより効果音で、ループしない。
  - Hero（4小節）・Main（16小節）・Outro（4小節）: ループするBGM。
  - SuspendedCymbal（4小節）: 状態遷移のときに鳴る。ファイルの頭から1小節後が遷移の位置で、残りは余韻。
- 元のWAV（48kHz・24bit、合計約20MB）はリポジトリに入れない。Opus（128kbps程度、合計約1MB）に変換したものだけを入れる。変換の手順（ffmpegのコマンド）は、元のファイルの場所を引数で受け取る形で残す。Safariで再生できるかを確かめ、できなければAACも用意する。
- **ループの境目に無音を入れない。** MP3などでは、エンコーダーが頭や末尾に無音を足すので、ファイルの長さでループすると境目に隙間ができる。これを避けるため、ループの位置（`loopStart`・`loopEnd`）と次の曲の予約の時刻は、ファイルの長さではなく**BPMから計算した位置**で決める。デコードした後に頭がずれていないか（最初の音の位置）を、テストで確かめる。
- Introは「音ありで続行」を押す前に読み込んでおく。ほかの曲は、その後に読み込む。
- リバーブや長いリリースはほとんどない音源なので、ループの頭に前の周の余韻を重ねる処理はしない。気になったら改めて考える。

**イントロ**

- イントロ画面は、JSとWebGLが使え、reduced-motionでないときだけ出す（差分整理2.1）。WebGLが使えないときとreduced-motionのときは、イントロ画面も音楽も出さない。音のオン／オフのボタンも出さない。
- **「音ありで続行」:** Introを鳴らし始め、群れの横断を音楽に合わせて起こす（映像を音楽に合わせる）。Introの頭から決まった時間の後に群れを横切らせる。押した後は、キーやスクロールなどの操作で導入を飛ばさない（今の`hero-intro.ts`は操作で文字の場面へ飛ぶが、音ありのときはそれを止める）。
- **Heroは`hero__content`を見せ始めるのと同じときに鳴らし始める。** Introとは拍がつながっていないので、Introが鳴っている途中から重ねて鳴らす。ここから先の拍は、Heroの頭を基準にする。
- **ずれの調整:** まず実装し、その後でwararyoが聞きながら、映像か音楽のどちらかに固定の遅延を足して合わせる。そのための定数を用意する（Introの頭から群れを横切らせるまでの時間、映像の遅延、音楽の遅延）。
- **「音なしで続行」:** 今と同じく、映像だけで進む。操作で文字の場面へ飛ぶ動きも今のまま。
- **「スキップ」は「音なし」と同じ扱いにする。** 差分整理2.1の推奨（前回の音の設定を引き継いで音を鳴らす）は採らない。そのため、`localStorage`には「イントロを最後まで見た（または選んだ）」ことだけを記録し、音の設定は記録しない。スキップの後でも、音のボタンでオンにすれば鳴らせる。

**仕組み**

将来、MameJogのジョグ（回す部品）でBGMを止めたり早送りしたりできるように、3つの層に分ける。

1. **状態遷移（`scripts/music/`の純粋な関数）:** 入力は、表示している位置・モーダルが開いているか・動画が再生されたか・音のオン／オフと、拍の位置。出力は「どの拍に、どの曲を、曲のどこから鳴らすか（止めるか）」の予定。時間は秒ではなく**拍**で扱い、Web Audioに触れない。規則はVitestですべて確かめる。
2. **トランスポート（拍の時計）:** 今の拍の位置と再生の速さを持ち、拍を`AudioContext`の時刻へ変える。音源はすべてここを通して予約する。予約は少し先（1小節強）までにとどめ、速さが変わったら予約し直せる形にする。
3. **音源の再生:** デコードした音を`AudioBufferSourceNode`で鳴らし、音量（`GainNode`）でフェードする。

ジョグでの操作は今は作らない。入れるときは、トランスポートに止める（`pause()`）・速さを変える（`setRate()`）を足し、音源の`playbackRate`を変える（テープやDJの機材のように、音の高さも一緒に変わる）。逆回しは、反転した音を別に用意する必要があるので、そのときに考える。

**状態遷移**

- **表示している位置:** 画面の中央の線にかかっているセクションで決める。境目では少し余裕を持たせ、行ったり来たりしても切り替わり続けないようにする。
  - ヒーロー → Hero
  - Featured・スキル（Capabilities） → Main
  - Archive → Outro
- **作品のモーダルを開いている間はOutro。** モーダルの中のOutroは1ループで終わり、無音になる。開いたときに既にOutroが鳴っていたら（Archiveから開いたとき）、今のループの終わりで止める。
- **モーダルを閉じたら、そのときの位置の曲に戻る。** 無音から戻るときは、少し待ってから鳴らし始める。待つ長さは定数にする（初めは1秒）。
- **無音から直接Mainへは移らない。** Mainへ戻るときは、必ずHeroを1ループ鳴らしてからMainへ移る。
- **遷移のタイミング:**
  - HeroとOutroからは、ループの境目で移る。
  - Mainからは、4小節ごとの小節頭で移る。そのため、Mainの最中にモーダルを開くと、Outroに変わるまで最大4小節（約9.4秒）待つ。これでよい（wararyo）。
- **遷移のつなぎ方:**
  - **Mainから移るときは、1小節のクロスフェードにする。** 境目の1小節前から、行き先の曲（HeroかOutro）を**その最後の1小節から**鳴らし始め、Mainと入れ替える。行き先の曲は、境目でループの頭へ戻る。
  - Main以外からは、境目でそのまま切り替える（フェードも入れない）。
- **SuspendedCymbalは、曲から曲への遷移で鳴らす。** 境目がファイルの頭から1小節後に来るよう、1小節前から鳴らす。無音から曲へ、曲から無音へ移るときは鳴らさない。
- **予約の扱い:**
  - シンバルは境目の1小節前に鳴り始めるので、その時点で行き先を決める。その後でスクロールして戻っても取り消さず、遷移した後にもう一度遷移を予約する。
  - 境目まで1小節を切ってから遷移が決まったときは、次の境目に回す。

**周りとの関係**

- **作品の動画（D43）:** モーダルの中で動画の再生が始まったら（音ありでの自動再生を含む）、BGMを0.3秒でフェードアウトして止める。そのモーダルを閉じるまでは、動画が止まっても終わっても無音のままにする。閉じたら、上の「無音から戻るとき」と同じく、少し待ってから位置の曲に戻る。メインの動画がある作品を音ありで開くと、自動再生が始まるので、Outroはほとんど鳴らない（2026-12-21、wararyoの確認）。再生の始まりは、YouTubeはIFrame APIのイベント、自前の動画（D44）は`<video>`の`play`のイベントで受け取る。
- **`canAutoplayWithSound()`:** 「音ありで続行」を選び、今も音がオンのときに`true`を返す。
- **音のオン／オフのボタン:** オフにしたら、すべての音を止める。オンにしたら、無音から始めるときと同じ規則で鳴らし直す。ヒーロー・Featured・スキルの位置ではHeroから、Archiveの位置とモーダルの中ではOutroから始める（モーダルの中では1ループで終わる）。
- **タブが非表示のとき:** `AudioContext`ごと止め（`suspend()`）、表示に戻ったら続きから鳴らす。拍の時計も一緒に止まる。
- **直接開いた作品ページ:** イントロ画面がなく、音を鳴らす操作を受け取れないので、BGMを鳴らさない（差分整理2.1）。

**テスト**

- 単体テスト: 状態遷移の規則（上の「状態遷移」の各項目）、拍と時刻の変換、BPMからのループの位置の計算。
- E2E: イントロ画面のボタンとキーボードでの操作、`localStorage`の記録とスキップ、音ありのときに操作で導入を飛ばさないこと、WebGLが使えないときにイントロ画面と音のボタンが出ないこと。音そのものは、状態と予約を読む開発用の口から確かめる。
- 群れの横断と音楽のずれ、ループの境目に隙間がないことは、wararyoが耳で確かめる。

### Phase 6: 公開

最初の公開は、ローカルでビルドと検査をしてから、FTPで手動で送る。

| # | 作業 | 担当 |
|---|---|---|
| 6-1 | アナリティクス（U5の結論しだい）。公開先を区別して記録する。プライバシーについての記載 | Claude |
| 6-2 | `.htaccess`: キャッシュ（コンセプト12.5）、セキュリティヘッダー（12.7）、404 | Claude |
| 6-3 | 公開の手順書: 送る前の確認、送る先（`dist/public/`をドキュメントルートへ、Privateの出力をそれぞれの場所へ）、`.htpasswd`の置き場所、戻す手順 | Claude |
| 6-4 | Privateの準備: `.htpasswd`を作り、見せる相手ごとのID・パスワードを用意する。`.htpasswd`は公開ディレクトリの外に置く。ハッシュはbcrypt（`$2y$`）にし、ASCII・LFで書き出す（作るスクリプトをClaudeが用意する） | wararyo |
| 6-5 | ローカルで`build:all`とビルド後の検査を実行し、通ったものだけを送る。CIがない間は、これがPrivateの内容の漏れを防ぐ唯一の確認になる | wararyo（Claudeが実行を手伝う） |
| 6-6 | 現行サイトのファイル（`index.php`、`ogp.php`など）をダウンロードしてバックアップを取ってから、FTPで置き換える。FTPクライアントの同期で、サーバーにしかないファイルを消す設定にするときは、Privateの場所や`.htpasswd`を巻き込まないよう対象を確認する | wararyo |
| 6-7 | Contentfulの古いトークンを無効にし、古いトークンで読めないことを確かめる。Contentfulのスペースは、控えとして残すか消すかを決める | wararyo |
| 6-8 | 公開後の確認: Home、主要な作品、Archive、404、sitemap、robots、OGPの画像、Privateの認証 | 両方 |

**完了条件:** `work.wararyo.com`が新しいサイトになっている。Privateが認証付きで開ける。古いトークンが無効になっている。

### Phase 7: 自動公開

公開の後、コンテンツのリポジトリへのpushで公開まで自動で行われるようにする。

| # | 作業 | 担当 |
|---|---|---|
| 7-1 | サーバーの確認: SSHで入れるか、GitHub Actionsから鍵で入れるか、rsyncが使えるか（U3） | wararyo（Claudeが確認手順を用意） |
| 7-2 | 送り方を決める（rsync over SSH、使えなければSFTPやFTPS）。SSHの鍵を作り、サーバーとコンテンツのリポジトリのsecretに登録する | wararyo（Claudeが手順を用意） |
| 7-3 | コンテンツのリポジトリのCIに、サーバーへの送信を足す。送る前にサーバーの中身をバックアップし、前の版へ戻す手順も用意する。Privateの場所と`.htpasswd`を消さないよう、送る対象を限定する | Claude |
| 7-4 | 試しに一度CIから公開し、6-8と同じ確認をする | 両方 |

**完了条件:** コンテンツのリポジトリへのpushと手動実行で、ビルド・検査・公開が行われる。

---

## 6. プロトタイプからの移植

プロトタイプ（`wararyo-work-2026-prototype`の`src/scripts/`）のモジュールと、移す先。

| プロトタイプ | 移した先（2026-12-06） | 変えたこと |
|---|---|---|
| `orbital.ts`（全体の制御、860行） | `webgl/core/Stage.ts`、`webgl/hero/HeroScene.ts`、`webgl/hero/start-hero.ts` | rendererとループ（Stage）と、シーンの中身（HeroScene）を分けた。Orbを左へ寄せる構図は`webgl/hero/layout.ts`。生成音（`AmbientChord`）と使われていないライトは移さなかった |
| `orb.ts` | `webgl/hero/orb/`（`Orb.ts`、`orb-glsl.ts`、`RefractionPass.ts`） | 屈折の2つのRenderTargetとscissorを`RefractionPass`に分けた。matcapは描き始める前に読み込む |
| `flock.ts`（1612行） | `webgl/hero/flock/`（`params.ts`、`Flock.ts`、`intro-path.ts`、`Ribbons.ts`、`ribbon-glsl.ts`） | 導入の始点と終点は、固定の座標と画面に対する位置を半分ずつ混ぜて決める（2026-12-11。画面に対する位置だけだと縦長の画面でほぼ縦に横切って乱れ、固定の座標だけだと横向きになりすぎた）。`startIntro()`まで始点で待つ。CPUのRibbon（見比べ用）と、流れる光の色の作り方の切り替えは移さなかった |
| `dust.ts`、`bloom.ts`、`constellation.ts` | `webgl/hero/` | 乱数を`webgl/core/random.ts`にまとめた。Constellationの配置を、投影の窓をずらす構図に合わせた |
| `concept.ts`（背景の色など） | `webgl/hero/background.ts` | 背景の色はtokens.cssのCSS変数から読む。godrayは足さない（D33） |
| `quality.ts` | `webgl/core/quality.ts` | 最低の段でも届かないときの静止画への切り替えを実装した。Featuredと合わせた負荷での判定は3-2で行う |
| `intro-debug.ts` | `webgl/debug/intro-debug.ts` | 開発サーバーでだけ読み込む |
| `gpu-timing.ts` | `webgl/debug/gpu-timing.ts`（2026-12-11） | パスごとではなく、Stage（ヒーロー、Featuredの各カード）ごとに1フレームの描画を測る。`?gpuTiming=1`のときだけ動的に読み込み、本番のビルドには入らない |
| `pages/index.astro`の能力判定とフォールバック | `scripts/webgl-boot.ts`、`layouts/BaseLayout.astro`（導入の判定） | 判定に作ったコンテキストを、そのまま描画に使う |
| — | `scripts/hero-intro.ts`、`webgl/hero/logo-plane.ts` | 新規。導入の流れ（D34）と、ロゴをWebGLの中に描く板（D35） |
| — | `webgl/featured/`（`ModelView.ts`、`start-featured.ts`、`presets/capsulechord/`）、`scripts/featured-webgl-boot.ts` | 新規（3-4、2026-12-09）。CapsuleChordのWebサイトの3D表示（プロトタイプではない）から、ライティング、ボタンの光、画面を移した |

コンセプト8.5の原則（ジオメトリを作り直さない、大きな定数配列を頂点シェーダーで可変の添字で読まない、フレームレートに依存しない更新、確実な解放）はそのまま守る。

---

## 7. コンテンツの作業（wararyoさん）

作品のファイルは、すべてコンテンツのリポジトリに書く。フェーズに合わせて、次のものが要る。

| いつまでに | 内容 |
|---|---|
| Phase 0の終わり | 移行したMarkdown（34件）の確認、カテゴリーの結論（U2） |
| Phase 2の開始 | CapsuleChordの本文（作品ページのデザインの確認に使う）、Featuredの紹介文（CapsuleChord、MameJog）、Featuredのレンダリング画像 |
| Phase 2の途中 | 追加する15件のファイル（画像を含む）、全作品の`summary` |
| Phase 3の開始 | CapsuleChordとMameJogの3Dモデル（`.glb`） |
| Phase 5の前 | BGMとSE |
| Phase 6の前 | MameJogの本文、Privateに載せる内容（非公開の文書）、リンク切れ・ゼロ幅スペース・小さい画像の修正、全作品の代替テキスト、MameJogのリポジトリの公開 |

BGMとSEの制作は、公開の時期を左右する。Phase 3のころから並行して進めておくとよい。

---

## 8. 決めること

着手の前、またはフェーズの中で決める。

| # | 内容 | 決める時期 |
|---|---|---|
| 1 | `.htaccess`で何ができるか | Phase 0 |
| 2 | コンテンツのリポジトリの名前 | Phase 0 |
| 3 | ~~カテゴリーの案（U2）~~ → 決定（2026-12-05） | 決定済み |
| 4 | ~~フッターを設けるか（U6）~~ → 設けない（2026-12-05） | 決定済み |
| 5 | ~~Featuredの3Dモデルの動き（U4）~~ → マウスに合わせて傾ける（2026-12-09、D39） | 決定済み |
| 6 | 「もっと見る」からHomeへ来たときのイントロ画面（U7） | Phase 5 |
| 7 | アナリティクスのツール（U5） | Phase 6の前 |
| 8 | Privateに載せる内容（U1。非公開の文書） | Phase 6の前 |
| 9 | 自動公開の送り方（U3） | Phase 7 |
| 10 | ~~rendererの共有の仕組みと、canvasの重ね方（D36）~~ → 共有しない。カードごとにcanvasを持つ（2026-12-11） | 決定済み |

決定済み: 音声は公開の前に入れる（D30）。コンテンツは最初からMarkdown / MDX（D31）。リポジトリは公開・非公開の2つに分ける（D32）。

---

## 9. リスクと対策

| リスク | 対策 |
|---|---|
| Privateだけの内容がPublicに漏れる | Privateに関わるものはすべてコンテンツのリポジトリ（非公開）に置く。公開先ごとに別々にビルドし、ビルド後に検査する（4.3）。画像は自分のサーバーから配信する |
| サイトのリポジトリ（公開）に、公開したくない情報が入る | 秘密の値はコンテンツのリポジトリのCIのsecretにだけ置く。サイトのリポジトリを公開する前と、`docs/`を更新したときに中身を確認する |
| 2つのリポジトリの組み合わせが合わなくなる（frontmatterの項目を変えたときなど） | 項目を変えるときは、サイトのリポジトリで`fixtures/`と一緒に変え、コンテンツのリポジトリを直してから、CIで取り込むサイトのコードを進める。項目を増やすときは、しばらく省略できる形にする |
| 古いContentfulのトークンが公開されたまま | Privateの作品はContentfulに入れないので漏れる心配はない。Phase 6で現行サイトを止めたら無効にする |
| ヒーローとFeaturedのWebGLを同時に動かすと重い | 見えている間だけ描き、品質の自動切り替えをcanvasごとに行う。デスクトップでは同時に描いても60fps（2026-12-11）。モバイルはPhase 4で測り、採用ゲートを満たせなければFeaturedは静止画で公開する |
| 3Dモデルや画像でリポジトリが大きくなる | 圧縮し、1モデルあたりの上限を決める。増えてきたらGit LFSを検討する |
| サーバーで`.htaccess`が使えない | 解消済み。Phase 0で、必要な機能がすべて使えることを確かめた（2026-11-28） |
| サーバーにSSHで入れず、自動公開ができない | Phase 7で確認する。使えなければSFTPやFTPSで送るか、手動の公開を続ける |
| 公開の作業で現行サイトを壊す | 送る前に必ずバックアップを取り、戻す手順を用意してから置き換える。手動の公開では、ローカルでの検査を省かない |
| コンテンツの作業が実装を待たせる | 7章の時期を目安に進め、間に合わない部分は仮の内容で実装を進める |
