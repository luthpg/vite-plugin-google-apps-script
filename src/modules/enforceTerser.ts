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

function normalizeTerserOptions(opts?: TerserOptions): {
  rest: Omit<TerserOptions, 'output' | 'format'>;
  format: Record<string, unknown>;
} {
  if (opts == null) {
    return { rest: {}, format: {} };
  }
  const { output, format, ...rest } = opts;
  const normalizedOutput =
    typeof output === 'object' && output != null ? output : {};
  const normalizedFormat =
    typeof format === 'object' && format != null ? format : {};
  return {
    rest,
    format: {
      ...normalizedOutput,
      ...normalizedFormat,
    },
  };
}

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

      const existingNormalized = normalizeTerserOptions(
        config.build.terserOptions,
      );
      const pluginNormalized = normalizeTerserOptions(terserOptions);

      config.build.terserOptions = {
        ...existingNormalized.rest,
        ...pluginNormalized.rest,
        format: {
          ...DEFAULT_TERSER_FORMAT_OPTIONS,
          ...existingNormalized.format,
          ...pluginNormalized.format,
        },
      };
    },
  };
}
