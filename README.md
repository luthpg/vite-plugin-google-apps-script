# vite-plugin-google-apps-script

[![npm version](https://badge.fury.io/js/vite-plugin-google-apps-script.svg)](https://www.npmjs.com/package/vite-plugin-google-apps-script)
[![License][license-src]][license-href]

A lightweight Vite plugin for Google Apps Script `HtmlService` (`HtmlTemplate.evaluate()`) with `@google/clasp`.
Supports **Vite 6 / 7 / 8 (Rollup & Rolldown)** with minimal dependencies (`terser` only).

- [Documentation (Japanese / CiderLabs)](https://ciderlabs.link/docs/vite-plugin-google-apps-script/)
- [日本語 README](./README-ja.md)

## What this plugin does

When serving Vite-bundled HTML through Google Apps Script's `HtmlService.createTemplateFromFile().evaluate()`, GAS evaluates scriptlets and re-processes the output in ways that can corrupt bundled JavaScript. This plugin resolves those issues non-destructively:

- **Safe Minification with Terser**: Enforces `terser` (instead of `esbuild` / `oxc`) and applies GAS-safe default format options:
  - `format.ascii_only: true` — escapes special Unicode characters (such as `U+2028` / `U+2029`) that cause `SyntaxError: Unexpected EOF` when passed through `HtmlTemplate.evaluate()`.
  - `format.comments: false` — strips JSDoc and license comments at the lexer level without fragile regexes.
  - Existing `build.terserOptions` in your Vite config are preserved and merged (`defaults -> build.terserOptions -> minify.terserOptions`).
- **Scriptlet Quote Protection & Custom Replacements**: Converts double-quoted GAS scriptlets (`"<?!= ... ?>"`, `"<?= ... ?>"`, `"<? ... ?>"`) to single quotes (`'<?!= ... ?>'`) in emitted JS chunks, and supports custom post-bundle replacement rules.
- **Plugin Order Check**: Warns if `vite-plugin-singlefile` (`vite:singlefile`) is registered before `gas()`, preventing missed replacements before HTML inlining.

> [!NOTE]
> If your GAS web app only serves static HTML via `HtmlService.createHtmlOutputFromFile()` and never uses `HtmlTemplate.evaluate()` or scriptlets, you do not need this plugin.

## Requirements

- **Vite**: `^6.0.0 || ^7.0.0 || ^8.0.0` (`peerDependencies`)
- **Node.js**: `^22.12.0 || >=24.0.0`

## Installation

Install the required packages:

```bash
npm install -D vite vite-plugin-singlefile vite-plugin-google-apps-script
```

> [!TIP]
> In package managers with strict non-hoisted `node_modules` (such as pnpm by default), Vite may fail to resolve `terser` from this plugin's dependencies. If that happens, install `terser` directly as a dev dependency (e.g. `pnpm add -D terser`).

## Usage

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { gas } from 'vite-plugin-google-apps-script';

export default defineConfig({
  plugins: [gas(), viteSingleFile()], // Place `gas()` before `viteSingleFile()`
  build: {
    outDir: 'dist',
  },
});
```

### Configuration Options

```ts
// vite.config.ts
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { gas } from 'vite-plugin-google-apps-script';

export default defineConfig({
  plugins: [
    gas({
      // Terser minification options
      minify: {
        useTerserMinify: true, // Default: true (set false to disable minification for debugging)
        terserOptions: {
          // Optional overrides merged over defaults ({ format: { ascii_only: true, comments: false } })
          format: {
            comments: 'some',
          },
        },
      },

      // Post-bundle replacement options
      replace: {
        useDefault: true, // Default: true (protects GAS scriptlets in double quotes)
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

### Notes & Limitations

- **Writing GAS scriptlets**: Wrap scriptlets in double quotes in your source code (e.g., `const data = "<?!= payload ?>";`) so the default replacement rule converts them safely to `'<?!= payload ?>'`. Scriptlets whose body contains quotes (`'`, `"`) or backslashes (`\`) (e.g., `"<?= getProp('key') ?>"`) are **not** converted and emit a build warning, because escaping quotes inside a scriptlet causes a server-side `SyntaxError` in `HtmlTemplate.evaluate()`. Move string literals or complex logic into a server-side GAS helper function (e.g., `"<?= getMyProp() ?>"`).
- **Minifier override behavior**: With `useTerserMinify: true` (default), `build.minify` is forced to `'terser'`. Overriding `'esbuild'` or `'oxc'` emits a warning, while other values (including `build.minify: false` or `true`) are overwritten without warning. To disable minification for debugging, set `minify: { useTerserMinify: false }` (note that `format.ascii_only: true` protection is also disabled).
- **`generateBundle` replacements, sourcemaps, and worker chunks**: Replacement rules mutate `output.code` directly in `generateBundle` without updating sourcemaps, so sourcemap mappings may drift if string lengths change. Replacements also target emitted JS chunks in the main bundle and do not transform separate Web Worker sub-bundles.
- **GAS `HtmlTemplate.evaluate()` & `IFRAME` sandbox constraints**:
  - While Terser escapes `</script>`, literal `<?` or `?>` sequences inside inline JS strings or regular expressions can still be misinterpreted by `createTemplateFromFile().evaluate()`'s scriptlet parser.
  - Blob URL-based Web Workers are restricted under GAS's `IFRAME` sandbox / null-origin policy, so avoid setups that rely on Worker chunks.
  - `localStorage`, `sessionStorage`, and `IndexedDB` are affected by third-party `IFRAME` and Storage Partitioning restrictions; persist application state on the server side (e.g. `PropertiesService`) via `google.script.run`.

## Migration Guide (v0.5 -> v1.0)

- **Removed `url` option (`stripUrlsInTemplates`) and `StripUrlsOptions`**: Live verification on current GAS `HtmlService` confirmed that template-literal slash patterns no longer trigger preprocessor breakage, while stripping URLs risked corrupting legitimate application URLs. Remove the `url` key from `gas({ ... })` if you previously configured it. If you still need custom string masking, use `replace.replaceRules`.
- **Removed regex JSDoc stripping from `replace` defaults**: Comment removal is now handled by Terser (`format.comments: false`) at the lexer level. `replace`'s default rule is now dedicated to GAS scriptlet quote protection.
- **Enabled `format.ascii_only: true` and `format.comments: false` by default**: Prevents `HtmlTemplate.evaluate()` Unicode breakage out of the box. Override via `minify.terserOptions` or Vite's `build.terserOptions` if needed.
- **Relaxed `replace.replaceRules` when `useDefault: false`**: `gas({ replace: { useDefault: false } })` is now valid without passing an empty `replaceRules: []`.
- **Node.js requirement updated**: Now requires Node.js `^22.12.0 || >=24.0.0` (dropped Node.js 20).

[license-src]: https://img.shields.io/github/license/luthpg/vite-plugin-google-apps-script?style=flat&logoColor=020420&color=00DC82
[license-href]: https://github.com/luthpg/vite-plugin-google-apps-script
