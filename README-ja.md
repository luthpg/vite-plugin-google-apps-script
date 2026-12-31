# vite-plugin-google-apps-script

[![npm version](https://badge.fury.io/js/vite-plugin-google-apps-script.svg)](https://www.npmjs.com/package/vite-plugin-google-apps-script)
[![License][license-src]][license-href]

Google Apps Script の `HtmlService`（`HtmlTemplate.evaluate()`）向け軽量 Vite プラグイン（`@google/clasp` 構成用）。
**Vite 6 / 7 / 8（Rollup / Rolldown）** 対応・ランタイム依存は `terser` のみで動作します。

- [公式リファレンス（CiderLabs）](https://ciderlabs.link/docs/vite-plugin-google-apps-script/)
- [English README](./README.md)

## このプラグインができること

Google Apps Script で `HtmlService.createTemplateFromFile().evaluate()` を通じて Vite バンドル済み HTML を配信するとき、GAS 側のテンプレート評価や前処理によって JavaScript が破損することがあります。本プラグインはコードを破壊せずに次の対策を行います。

- **Terser による安全な圧縮**: ミニファイアを `terser` に統一し（`esbuild` / `oxc` 指定時は警告のうえ上書き）、GAS 向けの既定フォーマット設定を自動適用します。
  - `format.ascii_only: true` — `HtmlTemplate.evaluate()` で `SyntaxError: Unexpected EOF` を引き起こす特殊 Unicode 文字（`U+2028` / `U+2029` 等）を ASCII エスケープします。
  - `format.comments: false` — JSDoc やライセンスコメントを正規表現ではなく字句解析レベルで除去します。
  - Vite 設定側の `build.terserOptions` は維持されたままマージされます（優先順位: 既定値 → `build.terserOptions` → `minify.terserOptions`）。
- **スクリプトレットのクォート保護とカスタム置換**: 出力 JS チャンク内のダブルクォート囲みスクリプトレット（`"<?!= ... ?>"` / `"<?= ... ?>"` / `"<? ... ?>"`）をシングルクォート（`'<?!= ... ?>'`）へ変換します。任意のカスタム置換ルールも追加できます。
- **プラグイン配置順のチェック**: `vite-plugin-singlefile`（`vite:singlefile`）が `gas()` より前に登録されている場合、インライン化前に置換が走らないミスを防ぐため警告を出力します。

> [!NOTE]
> GAS 側で `HtmlService.createHtmlOutputFromFile()` のみを使い、スクリプトレットや `HtmlTemplate.evaluate()` を一切利用しない静的 HTML 構成では本プラグインは不要です。

## 動作環境

- **Vite**: `^6.0.0 || ^7.0.0 || ^8.0.0`（`peerDependencies`）
- **Node.js**: `^22.12.0 || >=24.0.0`

## インストール

```bash
npm install -D vite vite-plugin-singlefile vite-plugin-google-apps-script
```

> [!TIP]
> pnpm の既定設定など hoist が無効な環境では、Vite が本プラグイン配下の `terser` を解決できない場合があります。その場合はプロジェクト側へ `terser` を直接 devDependencies としてインストールしてください（例: `pnpm add -D terser`）。

## 使い方

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { gas } from 'vite-plugin-google-apps-script';

export default defineConfig({
  plugins: [gas(), viteSingleFile()], // `gas()` を `viteSingleFile()` より前に配置
  build: {
    outDir: 'dist',
  },
});
```

### 設定オプション

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { gas } from 'vite-plugin-google-apps-script';

export default defineConfig({
  plugins: [
    gas({
      // Terser 圧縮オプション
      minify: {
        useTerserMinify: true, // 既定: true（デバッグ時に圧縮を切る場合は false）
        terserOptions: {
          // 既定値（{ format: { ascii_only: true, comments: false } }）を上書き可能
          format: {
            comments: 'some',
          },
        },
      },

      // バンドル後の置換オプション
      replace: {
        useDefault: true, // 既定: true（スクリプトレットのクォート保護を有効化）
        replaceRules: [
          {
            from: '__APP_ENV__',
            to: 'production',
          },
          {
            from: /DEBUG_(\d+)/g,
            replacer(_match, id) {
              return `ID_${id}`;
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

### 注意点・制約

- **スクリプトレットの記述方法**: ソースコード内ではダブルクォートで囲んで記述してください（例: `const data = "<?!= payload ?>";`）。既定の置換ルールにより安全なシングルクォート形式（`'<?!= payload ?>'`）へ変換されます。なお、スクリプトレット本体にクォート（`'` / `"`）やバックスラッシュ（`\`）を含む場合（例: `"<?= getProp('key') ?>"`）は、`HtmlTemplate.evaluate()` がブラウザの JS 解釈より先にサーバー側 JS として評価して構文エラーになるのを防ぐため変換せずビルド警告を出します。文字列引数や複雑な式は GAS サーバー側のヘルパー関数へ切り出してください（例: `"<?= getMyProp() ?>"`）。
- **ミニファイアの上書き挙動と無効化**: `useTerserMinify: true`（既定）では `build.minify` を `'terser'` に上書きします。`'esbuild'` / `'oxc'` 指定時は警告を出しますが、`build.minify: false` や `true` などの指定は警告なしで `'terser'` に上書きされます。デバッグ時に圧縮を無効化する場合は `minify: { useTerserMinify: false }` を指定してください（このとき `terserOptions` の注入と `format.ascii_only: true` 保護も無効になります）。
- **`generateBundle` 置換時の `sourcemap` と Worker チャンク**: 置換ルールは `generateBundle` で `output.code` を直接書き換えるため、文字列長が変わる置換では `sourcemap` の位置対応がずれる場合があります。また、置換対象はメインバンドルの出力 JS チャンクのみであり、個別の Web Worker サブバンドルには適用されません。
- **GAS `HtmlTemplate.evaluate()` と `IFRAME` サンドボックス制約**:
  - `</script>` は Terser 側でエスケープされますが、インライン JS の文字列リテラルや正規表現内に `<?` / `?>` が含まれると、`createTemplateFromFile().evaluate()` のスクリプトレットパーサーが誤認する可能性があります。
  - Blob URL 経由の Web Worker は GAS の `IFRAME` サンドボックス / null オリジン制約により制限されるため、Worker チャンク生成を伴う構成は避けてください。
  - `localStorage` / `sessionStorage` / `IndexedDB` はサードパーティ `IFRAME` および Storage Partitioning 制限の影響を受けるため、データ永続化は `google.script.run` 経由でサーバー側（`PropertiesService` 等）で行う構成を前提にしてください。

## 移行ガイド（v0.5 → v1.0）

- **`url` オプション（`stripUrlsInTemplates`）と `StripUrlsOptions` の廃止**: 現行の GAS `HtmlService` 実機検証でテンプレートリテラル内のスラッシュ起因エラーが再現せず、URL の破壊的削除による副作用リスクの方が大きいため廃止しました。`gas({ url: ... })` を指定していた場合は削除してください。任意の文字列マスクが必要な場合は `replace.replaceRules` を利用してください。
- **`replace` 既定ルールから正規表現による JSDoc 除去を削除**: コメント除去は Terser の `format.comments: false` に一本化しました。`replace` の既定ルールはスクリプトレットのクォート保護のみになります。
- **`format.ascii_only: true` / `format.comments: false` を既定適用**: `HtmlTemplate.evaluate()` での特殊 Unicode 破損を標準で防止します。必要に応じて `minify.terserOptions` または Vite の `build.terserOptions` で上書きできます。
- **`useDefault: false` 単体指定に対応**: `gas({ replace: { useDefault: false } })` のように `replaceRules` を省略してデフォルト置換を無効化できるようになりました。
- **Node.js 動作要件の更新**: Node.js `^22.12.0 || >=24.0.0` が必要です（Node.js 20 系サポートを終了）。

[license-src]: https://img.shields.io/github/license/luthpg/vite-plugin-google-apps-script?style=flat&logoColor=020420&color=00DC82
[license-href]: https://github.com/luthpg/vite-plugin-google-apps-script
