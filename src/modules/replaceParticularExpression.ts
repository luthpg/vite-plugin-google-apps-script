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
  // for jsDoc comments
  {
    from: /\n*\/\*\*[\n\s\S]*?\*\/\n*/g,
    to: '',
  },
  // for scriptlet of apps script
  {
    from: /"(<\?!{0,1}={0,1}.+?\?>)"/g,
    to: "'$1'",
  },
];

export type Options =
  | {
      replaceRules?: Array<ReplaceRule>;
      useDefault?: true;
    }
  | {
      replaceRules: Array<ReplaceRule>;
      useDefault: false;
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
    generateBundle(_outputOptions, outputBundle) {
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
