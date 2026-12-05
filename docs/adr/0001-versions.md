# ADR-0001: 使うバージョン

- **状態:** 決定（2026-11-27）
- **関連:** 実装計画のPhase 0（0-2）、コンセプト7.1・7.4

## 背景

コンセプト7.4のとおり、Node.jsと主要なパッケージのバージョンを実装の前に固定する。プロトタイプではAstro 7.4.11、Three.js r187、TypeScript 6.0で動作を確認済み。

2026-11-27時点で、npmとNode.jsの配布元から次を確認した。

| 対象 | 確認した内容 |
|---|---|
| Node.js | LTSは26（Lithium、最新は26.13.1）、24（Krypton、24.22.3）、22（Jod、22.23.5） |
| `astro` | 最新は7.4.13。`engines.node`は`>=22.23.4` |
| `@astrojs/mdx` | 最新は8.1.6。`astro ^7.2.10`が必要 |
| `@astrojs/check` | 最新は0.9.12。`typescript`は`^5.0.0 \|\| ^6.0.0`のみ対応 |
| `typescript` | 最新は7.0.2。6系の最新は6.0.3 |
| `three`、`@types/three` | 0.187.0 |
| `vitest` | 5.1.2。`engines.node`は`^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0` |
| `@playwright/test` | 1.65.1。`engines.node`は`>=20` |

## 決定

| 対象 | バージョン | 理由 |
|---|---|---|
| Node.js | **26 LTS** | 最新のActive LTS。Astro・Vitest・Playwrightの対応範囲に入る。静的サイトなのでサーバーのNode.jsには依存しない |
| Astro | **7.4系**（7.4.13から） | プロトタイプと同じメジャー・マイナー |
| `@astrojs/mdx` | 8.1系 | Astro 7.4に対応 |
| TypeScript | **6.0系**（6.0.3から） | `@astrojs/check`が7系に対応していないため |
| Three.js | **0.187** | プロトタイプと同じ。WebGLの挙動を実機で確認済み |
| Vitest | 5.1系 | |
| Playwright | 1.65系 | |

- Node.jsは`.nvmrc`（`26`）と`package.json#engines`（`>=26`）で固定し、CIも同じメジャーを使う。
- 依存関係はlockfile（`package-lock.json`）をコミットして固定する。
- `package.json`ではマイナーまでを固定する（`~`）。メジャー・マイナーを上げるときは、このADRを更新するか、新しいADRを書く。

## 見送ったもの

- **Node.js 24 LTS:** 実装計画の初版で候補にしていた。2026-10からMaintenance LTSになっており、これから作るなら26の方が長く使える。
- **TypeScript 7:** `@astrojs/check`が対応したら上げる。

## 手元の環境

手元のNode.jsは現在v23.9.0（LTSではない）。Phase 1の開始までに26 LTSへ切り替える（nvm、Volta、miseなど、普段使っているもので）。
