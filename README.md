# vite-plugin-google-apps-script

[![npm version](https://badge.fury.io/js/vite-plugin-google-apps-script.svg)](https://www.npmjs.com/package/vite-plugin-google-apps-script)
[![License][license-src]][license-href]

A Vite plugin for HtmlService on GoogleAppsScript via @google/clasp.
Supports **Vite 6 / 7 / 8 (Rollup & Rolldown)** with zero Babel dependencies.

## What this plugin does

This plugin performs the following operations during the build process:

- **Minification with Terser**: Replaces the default minifier (`esbuild` / `oxc`) with `terser` to preserve newlines in template literals.
- **URL Stripping in Templates**: Removes URLs from template literals using Rollup/Rolldown's built-in AST parser (`this.parse`) and `magic-string` to prevent issues with GoogleAppsScript deployment.
  - By default (when `includes` and `excludes` are omitted), runs at the chunk level in two `renderChunk` stages while chaining sourcemaps: first before Terser (after tree-shaking) so static templates and custom `urlPattern` rules are handled before minification converts quotes, and then as a post-Terser `renderChunk` (`order: 'post'`) safety pass to strip matching template URLs introduced by Terser constant folding. In the post-Terser pass, `RegExp` patterns are re-applied to remaining templates, while function `urlPattern` rules skip literal values already produced in the first pass (idempotent patterns are recommended; if strict single-pass application is required—without post-Terser folding coverage—specify `includes` or `excludes` to use `transform` mode). This avoids per-module parsing overhead on `node_modules` while stripping template-literal URLs matching the configured `urlPattern` (or default pattern) in emitted chunks; it does not guarantee removal of every URL form (for example, the default pattern does not match a leading `//`).
  - When `includes` or `excludes` is specified, switches to module-level `transform` with native Rolldown hook filtering so you can keep URLs in specific files or exclude paths explicitly.
- **Code Pattern Replacement**: Removes or modifies code patterns that may cause issues when deploying to GoogleAppsScript:
  - Removes JSDoc comments
  - Escapes scriptlets in strings by converting double quotes to single quotes
- **Configurable Options**: All operations can be customized or disabled via plugin options.

## Requirements

- **Vite**: `^6.0.0 || ^7.0.0 || ^8.0.0` (`peerDependencies`)
- **Node.js**: `^20.19.0 || >=22.12.0`

## Installation

First, install the required packages:

```bash
npm i vite vite-plugin-singlefile @google/clasp @types/google-apps-script --save-dev
```

Then, install `vite-plugin-google-apps-script`:

```bash
npm install vite-plugin-google-apps-script --save-dev
```

## Usage

```ts: vite.config.ts
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { gas } from 'vite-plugin-google-apps-script';

export default defineConfig({
  plugins: [gas(), viteSingleFile()], // Make sure to add `gas()` before `viteSingleFile()`
  build: {
    outDir: 'dist',
  },
});
```

### Configuration Options

The plugin accepts the following options:

```ts: vite.config.ts
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { gas } from 'vite-plugin-google-apps-script';

export default defineConfig({
  plugins: [
    gas({
      // Terser minification options
      minify: {
        useTerserMinify: true, // Default: true
      },

      // URL stripping options
      url: {
        // Omit `includes` & `excludes` to process tree-shaken chunks in two `renderChunk` stages (recommended).
        // Specifying `includes` or `excludes` switches to per-module `transform` filtering.
        // includes: [/\.([cm]?js|[cm]?ts|jsx|tsx)$/],
        // excludes: [/src\/keep-url\.ts$/],
        // Custom `urlPattern` rules should be idempotent in the default two-stage chunk mode.
        urlPattern: /\b(?:https?:\/\/|ftp:\/\/|blob:|data:[^'")\s]+|\/\/)[\w/:%#$&?()~.=+\-{}]+/gi, // Default URL regex
      },

      // Code replacement options
      replace: {
        useDefault: true, // Use default replacement rules
        replaceRules: [ // Custom replacement rules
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

### Default Replacement Rules

The plugin includes default replacement rules that handle common GoogleAppsScript deployment issues:

- **JSDoc Comments**: Removes JSDoc comments (`/** ... */`)
- **Scriptlet Escaping**: Escapes scriptlets in strings by converting double quotes to single quotes

You can disable these defaults by setting `replace.useDefault: false` and providing your own `replaceRules`.

## Migration Notes (v0.4 -> v0.5)

- **Vite 8 (Rolldown) Support**: Fixed `generateBundle` bundle mutation to comply with Rolldown, added `oxc` minifier warning support, and declared `vite` in `peerDependencies` (`^6.0.0 || ^7.0.0 || ^8.0.0`).
- **Removed Babel Dependencies & `url.parserPlugins`**: AST parsing now uses Vite/Rollup/Rolldown's built-in `this.parse` and `magic-string`. The `url.parserPlugins` option has been removed—remove it from your `gas({ url: { ... } })` config if you previously specified it.
- **Chunk-level Default for `url`**: When `url.includes` and `url.excludes` are omitted, URL stripping now runs on tree-shaken chunks in two `renderChunk` stages (before and after Terser) for significantly faster builds while still stripping URLs matching `urlPattern` (or the default pattern) from `node_modules` and constant-folded templates (note: it does not guarantee removal of every URL form, e.g., the default pattern does not match a leading `//`). If another `transform` plugin converts template literals into plain strings before `renderChunk` and you still need URLs stripped beforehand, specify `url.includes` or `url.excludes` to use per-module `transform` mode.
- **Node.js Requirement**: Requires Node.js `^20.19.0 || >=22.12.0`.

[license-src]: https://img.shields.io/github/license/luthpg/vite-plugin-google-apps-script?style=flat&logoColor=020420&color=00DC82
[license-href]: https://github.com/luthpg/vite-plugin-google-apps-script
