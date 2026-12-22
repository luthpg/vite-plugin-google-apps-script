# vite-plugin-google-apps-script

[![npm version](https://badge.fury.io/js/vite-plugin-google-apps-script.svg)](https://www.npmjs.com/package/vite-plugin-google-apps-script)
[![License][license-src]][license-href]

GoogleAppsScript の `HtmlService` 向け Vite プラグイン（`@google/clasp` 構成用）。
**Vite 6 / 7 / 8（Rollup / Rolldown）** 対応・Babel 依存ゼロで軽量かつ高速に動作します。

## このプラグインができること

本プラグインは、ビルド時に以下の処理を行います:

- **Terser による圧縮設定**: テンプレートリテラル内の改行を維持するため、デフォルトのミニファイア（`esbuild` / `oxc`）ではなく `terser` を使って圧縮
- **テンプレートリテラル内の URL 削除**: Rollup / Rolldown 組み込みの AST パーサー（`this.parse`）と `magic-string` により、GoogleAppsScript へのデプロイ時に問題を引き起こす可能性のあるテンプレート内 URL を削除
  - デフォルト（`includes`・`excludes` 未指定時）ではソースマップを自動合成しながらチャンク単位の 2 段 `renderChunk` 処理を行います。まず Terser 前（Tree-shaking 後）で静的テンプレートやカスタム `urlPattern` を含めて除去し、続けて Terser 後の `renderChunk`（`order: 'post'`）で Terser の定数畳み込みにより新たに生成された、パターン一致のテンプレート内 URL を除去します。後段では `RegExp` パターンは残存テンプレート全体へ再適用され、関数型 `urlPattern` は前段で出力済みの値に対する再適用を抑止します（いずれも冪等なパターンを推奨します。厳密な 1 回適用が必要な場合は `includes` または `excludes` を指定して `transform` モードを利用してください※圧縮後の定数畳み込みは対象外）。`transform` で `node_modules` を全件パースするコストを削減しつつ、`urlPattern`（または既定パターン）に一致する出力チャンクのテンプレートリテラル内 URL を除去します（既定パターンは先頭の `//` など一部の形式には一致しないため、すべての URL 形式の除去を保証するものではありません）。
  - `includes` または `excludes` を明示指定した場合は、Rolldown Hook Filter 付きのモジュール単位 `transform` モードに自動切替され、特定ファイルの URL 保護や明示除外が行えます。
- **コードパターンの置換**: GoogleAppsScript へのデプロイ時に影響する可能性のある表現を削除・修正:
  - JSDoc コメントの削除
  - 文字列内スクリプトレットのエスケープ（ダブルクォート→シングルクォート）
- **柔軟なオプション設定**: すべての処理はプラグインオプションでカスタマイズ・無効化可能

## 動作環境

- **Vite**: `^6.0.0 || ^7.0.0 || ^8.0.0`（`peerDependencies`）
- **Node.js**: `^20.19.0 || >=22.12.0`

## インストール

まず、以下の関連パッケージをインストールしてください:

```bash
npm i vite vite-plugin-singlefile @google/clasp @types/google-apps-script --save-dev
```

次に、本プラグインを追加します:

```bash
npm install vite-plugin-google-apps-script --save-dev
```

## 使い方

```ts: vite.config.ts
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { gas } from 'vite-plugin-google-apps-script';

export default defineConfig({
  plugins: [gas(), viteSingleFile()], // `gas()` を `viteSingleFile()` より先に追加すること
  build: {
    outDir: 'dist',
  },
});
```

### 設定オプション

プラグインは以下のオプションを受け付けます:

```ts: vite.config.ts
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { gas } from 'vite-plugin-google-apps-script';

export default defineConfig({
  plugins: [
    gas({
      // Terser圧縮オプション
      minify: {
        useTerserMinify: true, // デフォルト: true
      },

      // URL削除オプション
      url: {
        // `includes` / `excludes` 未指定時は Tree-shaking 後のチャンクに対して 2 段の `renderChunk` で処理（推奨）
        // いずれかを指定するとモジュール単位の `transform` 処理に切り替わります
        // includes: [/\.([cm]?js|[cm]?ts|jsx|tsx)$/],
        // excludes: [/src\/keep-url\.ts$/],
        // カスタム `urlPattern`（正規表現・関数）はデフォルトの 2 段階チャンクモードでは冪等（同じ結果に対して再適用しても不変）であることを推奨します
        urlPattern: /\b(?:https?:\/\/|ftp:\/\/|blob:|data:[^'")\s]+|\/\/)[\w/:%#$&?()~.=+\-{}]+/gi, // デフォルトのURL正規表現
      },

      // コード置換オプション
      replace: {
        useDefault: true, // デフォルトの置換ルールを使用
        replaceRules: [ // カスタム置換ルール
          {
            from: 'https://test.example.com',
            to: '--masked-url--',
          },
          {
            from: /\/\*\*([\s\S]*)\*\//g,
            replacer(match, innerContent) {
              const newInnerContent = innerContent.replace(/\n/g, ' ');
              return `/**${newInnerContent}*/`;
            },
          },
        ],
      },
    }),
    viteSingleFile(),
  ],
  build: {
    outDir: 'dist',
  },
});
```

### デフォルトの置換ルール

プラグインには、GoogleAppsScript デプロイ時の一般的な問題を処理するデフォルトの置換ルールが含まれています:

- **JSDoc コメント**: JSDoc コメント（`/** ... */`）を削除
- **スクリプトレットのエスケープ**: 文字列内のスクリプトレットをダブルクォートからシングルクォートに変換

これらのデフォルトは `replace.useDefault: false` を設定し、独自の `replaceRules` を提供することで無効化できます。

## v0.4 → v0.5 移行時の注意点

- **Vite 8 (Rolldown) 正式対応**: `generateBundle` での `bundle` オブジェクトへの再代入を廃止し、`oxc` ミニファイアの警告にも対応しました。また `peerDependencies` に `vite: "^6.0.0 || ^7.0.0 || ^8.0.0"` を明示しました。
- **Babel 依存の完全撤廃と `url.parserPlugins` の削除**: AST 解析を Vite / Rollup / Rolldown 組み込みの `this.parse` と `magic-string` へ移行しました。これに伴い `url.parserPlugins` オプションは削除されたため、設定していた場合は削除してください。
- **`url` のデフォルト処理フェーズ変更**: `url.includes` / `url.excludes` 未指定時は、Tree-shaking 後のチャンクに対する 2 段の `renderChunk`（Terser 前後）で処理する方式へ変更しました（`node_modules` 由来や定数畳み込み後のテンプレート内にある、`urlPattern` または既定パターン一致の URL も除去しつつ大幅に高速化。既定パターンは先頭の `//` など一部の形式には一致せず、すべての URL 形式の除去を保証するものではありません）。他の `transform` プラグインが `renderChunk` より前にテンプレートリテラルを通常文字列へ変換する構成で変換前の除去が必要な場合は、`url.includes` または `url.excludes` を明示指定してモジュール単位の `transform` モードを利用してください。
- **Node.js 動作要件**: Node.js `^20.19.0 || >=22.12.0` が必要です。

[license-src]: https://img.shields.io/github/license/luthpg/vite-plugin-google-apps-script?style=flat&logoColor=020420&color=00DC82
[license-href]: https://github.com/luthpg/vite-plugin-google-apps-script
