import type { PluginOption } from 'vite';

export type ReplaceRule =
  | {
      from: string | RegExp;
      to?: string;
      replacer?: (substring: string, ...args: string[]) => string;
    }
  | {
      from: string | RegExp;
      to: string;
      replacer?: never;
    }
  | {
      from: string | RegExp;
      to?: never;
      replacer: (substring: string, ...args: string[]) => string;
    };

export const presetReplaceRules: Array<ReplaceRule> = [
  // for scriptlet of apps script
  {
    from: /"(<\?!{0,1}={0,1}(?:\\.|[^"\\\r\n\u2028\u2029])+?\?>)"/g,
    replacer: (_match, body) =>
      `'${body.replace(/\\.|'/g, (token) => (token === "'" ? "\\'" : token))}'`,
  },
];

export type Options = {
  replaceRules?: Array<ReplaceRule>;
  useDefault?: boolean;
};

const defaultOptions: Required<Options> = {
  useDefault: true,
  replaceRules: [],
};

const pluginName = 'vite:replace-particular-expression';

export const replaceParticularExpression = (
  options?: Options,
): PluginOption => {
  const mergedOptions: Required<Options> = { ...defaultOptions, ...options };
  const configs = [...mergedOptions.replaceRules];
  if (mergedOptions.useDefault !== false) {
    configs.push(...presetReplaceRules);
  }

  return {
    name: pluginName,
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      if (configs.length === 0) return;
      const singlefileIndex = config.plugins.findIndex(
        (plugin) => plugin.name === 'vite:singlefile',
      );
      const selfIndex = config.plugins.findIndex(
        (plugin) => plugin.name === pluginName,
      );
      const singlefileHook =
        singlefileIndex === -1
          ? undefined
          : config.plugins[singlefileIndex].generateBundle;
      const singlefileRunsLast =
        typeof singlefileHook === 'object' &&
        singlefileHook != null &&
        singlefileHook.order === 'post';
      if (
        singlefileIndex !== -1 &&
        selfIndex !== -1 &&
        singlefileIndex < selfIndex &&
        !singlefileRunsLast
      ) {
        config.logger.warn(
          `[plugin ${pluginName}] "vite:singlefile" is registered before "${pluginName}". Place gas() before viteSingleFile() in Vite plugins so replacements run before HTML inlining.`,
        );
      }
    },
    generateBundle(_outputOptions, outputBundle) {
      if (configs.length === 0) return;
      for (const output of Object.values(outputBundle)) {
        if (output.type !== 'chunk') continue;
        for (const { from, to, replacer } of configs) {
          if (from instanceof RegExp) {
            from.lastIndex = 0;
          }
          if (replacer != null) {
            output.code = output.code.replace(from, replacer);
          } else if (to != null) {
            output.code = output.code.replace(from, to);
          }
        }
      }
    },
  };
};
