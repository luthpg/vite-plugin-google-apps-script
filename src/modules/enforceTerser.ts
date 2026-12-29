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

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value == null) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function mergePlainObjects(
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue;
    const prev = merged[key];
    if (isPlainObject(prev) && isPlainObject(value)) {
      merged[key] = mergePlainObjects(prev, value);
    } else {
      merged[key] = value;
    }
  }
  return merged;
}

function normalizeTerserOptions(opts?: TerserOptions): {
  rest: Record<string, unknown>;
  format: Record<string, unknown>;
} {
  if (opts == null) {
    return { rest: {}, format: {} };
  }
  const { output, format, ...rest } = opts;
  const normalizedOutput = isPlainObject(output) ? output : {};
  const normalizedFormat = isPlainObject(format) ? format : {};
  return {
    rest,
    format: mergePlainObjects(
      mergePlainObjects({}, normalizedOutput),
      normalizedFormat,
    ),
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
        ...(mergePlainObjects(
          existingNormalized.rest,
          pluginNormalized.rest,
        ) as Omit<TerserOptions, 'output' | 'format'>),
        format: mergePlainObjects(
          mergePlainObjects(
            DEFAULT_TERSER_FORMAT_OPTIONS,
            existingNormalized.format,
          ),
          pluginNormalized.format,
        ),
      };
    },
  };
}
