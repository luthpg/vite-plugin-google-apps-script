import type { PluginOption } from 'vite';

export type ReplaceRule =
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

const GAS_SCRIPTLET_IN_DOUBLE_QUOTES_PATTERN =
  '"(<\\?!{0,1}={0,1}(?:\\\\.|[^"\\\\\\r\\n\\u2028\\u2029])+?\\?>)"';

const UNSAFE_SCRIPTLET_CHAR_RE = /['"\\]/;

const pluginName = 'vite:replace-particular-expression';

function createScriptletReplaceRule(
  onWarn?: (message: string) => void,
): ReplaceRule {
  return {
    from: new RegExp(GAS_SCRIPTLET_IN_DOUBLE_QUOTES_PATTERN, 'g'),
    replacer: (match, body) => {
      if (UNSAFE_SCRIPTLET_CHAR_RE.test(body)) {
        onWarn?.(
          `[plugin ${pluginName}] Skipped converting GAS scriptlet containing quotes or backslashes: ${match}. GAS HtmlTemplate.evaluate() evaluates scriptlets as server-side JS before browser parsing, so escaping quotes inside a scriptlet causes a SyntaxError. Move string literals or complex expressions into a server-side helper function.`,
        );
        return match;
      }
      return `'${body}'`;
    },
  };
}

export const presetReplaceRules: Array<ReplaceRule> = [
  // for scriptlet of apps script
  createScriptletReplaceRule(),
];

export type Options = {
  replaceRules?: Array<ReplaceRule>;
  useDefault?: boolean;
};

const defaultOptions: Required<Options> = {
  useDefault: true,
  replaceRules: [],
};

export const replaceParticularExpression = (
  options?: Options,
): PluginOption => {
  const mergedOptions: Options = { ...defaultOptions, ...options };
  const customRules = [...(mergedOptions.replaceRules ?? [])];
  const useDefault = mergedOptions.useDefault !== false;
  const hasRules = customRules.length > 0 || useDefault;
  let resolvedLogger: { warn: (msg: string) => void } | undefined;

  return {
    name: pluginName,
    apply: 'build',
    enforce: 'post',
    configResolved(config) {
      resolvedLogger = config.logger;
      if (!hasRules) return;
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
      if (!hasRules) return;
      const warn = (message: string) => {
        if (typeof this?.warn === 'function') {
          this.warn(message);
        } else {
          resolvedLogger?.warn(message);
        }
      };
      const configs: Array<ReplaceRule> = [
        ...customRules,
        ...(useDefault ? [createScriptletReplaceRule(warn)] : []),
      ];
      for (const output of Object.values(outputBundle)) {
        if (output.type !== 'chunk') continue;
        for (const rule of configs) {
          if (rule.from instanceof RegExp) {
            rule.from.lastIndex = 0;
          }
          if (rule.replacer != null) {
            output.code = output.code.replace(rule.from, rule.replacer);
          } else {
            output.code = output.code.replace(rule.from, rule.to);
          }
        }
      }
    },
  };
};
