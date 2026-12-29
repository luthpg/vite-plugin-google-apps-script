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

### Notes

- **Writing GAS scriptlets**: Wrap scriptlets in double quotes in your source code (e.g., `const data = "<?!= payload ?>";`) so the default replacement rule converts them safely to `'<?!= payload ?>'`.
- **Disabling minification**: Setting `minify: { useTerserMinify: false }` sets `build.minify = false` and skips `terserOptions` injection. Keep in mind that `format.ascii_only: true` protection is also disabled while debugging.

## Migration Guide (v0.5 -> v1.0)

- **Removed `url` option (`stripUrlsInTemplates`) and `StripUrlsOptions`**: Live verification on current GAS `HtmlService` confirmed that template-literal slash patterns no longer trigger preprocessor breakage, while stripping URLs risked corrupting legitimate application URLs. Remove the `url` key from `gas({ ... })` if you previously configured it. If you still need custom string masking, use `replace.replaceRules`.
- **Removed regex JSDoc stripping from `replace` defaults**: Comment removal is now handled by Terser (`format.comments: false`) at the lexer level. `replace`'s default rule is now dedicated to GAS scriptlet quote protection.
- **Enabled `format.ascii_only: true` and `format.comments: false` by default**: Prevents `HtmlTemplate.evaluate()` Unicode breakage out of the box. Override via `minify.terserOptions` or Vite's `build.terserOptions` if needed.
- **Relaxed `replace.replaceRules` when `useDefault: false`**: `gas({ replace: { useDefault: false } })` is now valid without passing an empty `replaceRules: []`.
- **Node.js requirement updated**: Now requires Node.js `^22.12.0 || >=24.0.0` (dropped Node.js 20).

[license-src]: https://img.shields.io/github/license/luthpg/vite-plugin-google-apps-script?style=flat&logoColor=020420&color=00DC82
[license-href]: https://github.com/luthpg/vite-plugin-google-apps-script
