# Changelog

All notable changes to this project will be documented in this file.

## [1.0.1] - 2026-12-31

### Fixed

- Avoid corrupting GAS scriptlets containing quotes (`'`, `"`) or backslashes (`\`) in `replaceParticularExpression` by skipping conversion and emitting a build warning instead.
- Tightened `ReplaceRule` into a strict discriminated union requiring either `to` or `replacer` (mutually exclusive).

### Changed

- Expanded CI test matrix to Node.js 22 / 24 / 26 and Vite 6 / 7 compatibility jobs.
- Hardened `publish.yml` with `dry_run: true` default on `workflow_dispatch`, a `refs/heads/main` guard for non-dry-run manual publishes, and required-file validation in npm tarball hygiene checks.
- Updated `playgrounds/react` and `playgrounds/vue3` to `rolldown-plugin-remove-export` `^1.0.0` (options object API).
- Documented non-hoisted pnpm `terser` installation, scriptlet quote constraints, `enforceTerser` override behavior, `generateBundle` sourcemap/Worker notes, and GAS `HtmlTemplate.evaluate()` / `IFRAME` sandbox limitations in `README.md` and `README-ja.md`.

## [1.0.0] - 2026-12-29

### Breaking Changes

- Removed the `url` option (`stripUrlsInTemplates`) and `StripUrlsOptions` type, along with the `magic-string` dependency.
- Removed the regex-based JSDoc stripping rule from `replace` default rules (comment stripping is now handled by Terser's `format.comments: false`).
- Updated Node.js engine requirement to `^22.12.0 || >=24.0.0` (dropped Node.js 20).

### Added

- Default Terser format options (`format.ascii_only: true`, `format.comments: false`) in `enforceTerser` to prevent `HtmlTemplate.evaluate()` Unicode breakage and safely strip comments.
- `minify.terserOptions` option with non-destructive merging over Vite's `build.terserOptions`.
- Plugin ordering check in `configResolved` that warns when `vite:singlefile` is registered before `gas()`.

### Changed

- Made `replace.replaceRules` optional even when `replace.useDefault` is `false`.
- Updated `package.json` `homepage` to CiderLabs documentation URL and normalized `repository.url` to HTTPS.
- Updated `playgrounds/react` and `playgrounds/vue3` to Vite 8, TypeScript 5.8 (workspace root remains on TypeScript 7.1), and latest `rolldown` / `rolldown-plugin-remove-export`.

## [0.5.1] - 2026-12-23

- Standardized CI/CD, Biome, Vitest, TypeScript, and OIDC Trusted Publishing setup.

## [0.5.0] - 2026-12-23

- Added Vite 8 (Rolldown) support and declared `vite` in `peerDependencies` (`^6.0.0 || ^7.0.0 || ^8.0.0`).
- Removed Babel dependencies and `url.parserPlugins`, migrating to `this.parse` and `magic-string`.
- Migrated build tooling to `tsdown`.

## [0.4.1] - 2026-01-24

- Fixed undefined traverse import handling in `stripUrlsInTemplates`.

## [0.4.0] - 2025-08-14

- Initial modernized plugin architecture with `enforceTerser`, `stripUrlsInTemplates`, and `replaceParticularExpression`.
