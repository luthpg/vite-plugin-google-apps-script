import type { BuildOptions, PluginOption } from 'vite';

export type TerserOptions = NonNullable<BuildOptions['terserOptions']>;

export type Options = {
  useTerserMinify?: boolean;
  terserOptions?: TerserOptions;
};

const DEFAULT_TERSER_FORMAT_OPTIONS = {
  ascii_only: true,
  comments: false,
} as const;

export function enforceTerser({
  useTerserMinify = true,
  terserOptions,
}: Options = {}): PluginOption {
  return {
    name: 'vite:enforce-terser',
    apply: 'build',
    config(config) {
      if (config.build == null) config.build = {};
      if (config.build.minify === 'esbuild' || config.build.minify === 'oxc') {
        this.warn(
          `[plugin vite:enforce-terser] The plugin will override the "${config.build.minify}" minify option to use "terser" or disable minification.`,
        );
      }
      if (!useTerserMinify) {
        config.build.minify = false;
        return;
      }

      config.build.minify = 'terser';

      const existing = config.build.terserOptions ?? {};
      const existingFormat =
        typeof existing.format === 'object' && existing.format != null
          ? existing.format
          : {};
      const pluginFormat =
        typeof terserOptions?.format === 'object' &&
        terserOptions.format != null
          ? terserOptions.format
          : {};

      config.build.terserOptions = {
        ...existing,
        ...terserOptions,
        format: {
          ...DEFAULT_TERSER_FORMAT_OPTIONS,
          ...existingFormat,
          ...pluginFormat,
        },
      };
    },
  };
}
