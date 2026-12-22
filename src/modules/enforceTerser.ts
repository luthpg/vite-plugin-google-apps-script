import type { PluginOption } from 'vite';

export type Options = {
  useTerserMinify?: boolean;
};

export function enforceTerser({
  useTerserMinify = true,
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
      config.build.minify = useTerserMinify ? 'terser' : false;
    },
  };
}
