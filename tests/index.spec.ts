import type { Plugin, PluginOption, ResolvedConfig, UserConfig } from 'vite';
import { gas, type Options, type ReplaceRule } from '../src/index';
import { enforceTerser } from '../src/modules/enforceTerser';
import {
  presetReplaceRules,
  replaceParticularExpression,
} from '../src/modules/replaceParticularExpression';

type HookObject<F> = {
  filter?: unknown;
  handler: F;
};

function getHookHandler<F extends (...args: never[]) => unknown>(
  hook: F | HookObject<F> | undefined,
): F {
  if (hook == null) {
    throw new Error('Expected hook to be defined');
  }
  return typeof hook === 'function' ? hook : hook.handler;
}

describe('gas plugin', () => {
  it('デフォルトオプションで2つのプラグイン配列が生成されること', () => {
    const plugins = gas() as PluginOption[];
    expect(Array.isArray(plugins)).toBe(true);
    expect(plugins).toHaveLength(2);

    expect(plugins[0]).toHaveProperty('name', 'vite:enforce-terser');
    expect(plugins[0]).toHaveProperty('apply', 'build');

    expect(plugins[1]).toHaveProperty(
      'name',
      'vite:replace-particular-expression',
    );
    expect(plugins[1]).toHaveProperty('apply', 'build');
    expect(plugins[1]).toHaveProperty('enforce', 'post');
  });

  it('カスタムオプションでプラグインが生成されること', () => {
    const options: Options = {
      minify: {
        useTerserMinify: true,
        terserOptions: { format: { comments: 'some' } },
      },
      replace: { useDefault: false, replaceRules: [] },
    };

    const plugins = gas(options) as PluginOption[];
    expect(Array.isArray(plugins)).toBe(true);
    expect(plugins).toHaveLength(2);
  });
});

describe('enforceTerser plugin', () => {
  it('デフォルトおよび空オブジェクトで terser と format.ascii_only/comments が適用されること', () => {
    for (const plugin of [
      enforceTerser() as Plugin,
      enforceTerser({}) as Plugin,
    ]) {
      expect(plugin.name).toBe('vite:enforce-terser');
      expect(plugin.apply).toBe('build');
      const configHook = getHookHandler(plugin.config);
      const userConfig: UserConfig = {};
      const warn = vi.fn();
      configHook.call({ warn } as never, userConfig, {
        command: 'build',
        mode: 'production',
      } as never);
      expect(userConfig.build?.minify).toBe('terser');
      expect(userConfig.build?.terserOptions).toEqual({
        format: {
          ascii_only: true,
          comments: false,
        },
      });
      expect(warn).not.toHaveBeenCalled();
    }
  });

  it('useTerserMinify: false の場合は minify が無効化され terserOptions は注入されないこと', () => {
    const plugin = enforceTerser({
      useTerserMinify: false,
      terserOptions: { format: { ascii_only: false } },
    }) as Plugin;
    const configHook = getHookHandler(plugin.config);
    const userConfig: UserConfig = {};
    const warn = vi.fn();
    configHook.call({ warn } as never, userConfig, {
      command: 'build',
      mode: 'production',
    } as never);
    expect(userConfig.build?.minify).toBe(false);
    expect(userConfig.build?.terserOptions).toBeUndefined();
  });

  it.each(['esbuild', 'oxc'] as const)(
    'minify が "%s" の場合に警告を出力して上書きすること',
    (minifier) => {
      const plugin = enforceTerser() as Plugin;
      const configHook = getHookHandler(plugin.config);
      const userConfig: UserConfig = { build: { minify: minifier } };
      const warn = vi.fn();
      configHook.call({ warn } as never, userConfig, {
        command: 'build',
        mode: 'production',
      } as never);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain(`"${minifier}"`);
      expect(userConfig.build?.minify).toBe('terser');
      expect(userConfig.build?.terserOptions?.format).toEqual({
        ascii_only: true,
        comments: false,
      });
    },
  );

  it('ユーザー既存の build.terserOptions を保持しつつ、明示設定がデフォルトより優先されること', () => {
    const plugin = enforceTerser() as Plugin;
    const configHook = getHookHandler(plugin.config);
    const userConfig: UserConfig = {
      build: {
        terserOptions: {
          compress: { drop_console: true },
          format: { comments: 'some', semicolons: false },
        },
      },
    };
    const warn = vi.fn();
    configHook.call({ warn } as never, userConfig, {
      command: 'build',
      mode: 'production',
    } as never);

    expect(userConfig.build?.terserOptions).toEqual({
      compress: { drop_console: true },
      format: {
        ascii_only: true,
        comments: 'some',
        semicolons: false,
      },
    });
  });

  it('minify.terserOptions がデフォルトおよび既存 build.terserOptions より優先されること', () => {
    const plugin = enforceTerser({
      terserOptions: {
        mangle: false,
        format: { ascii_only: false },
      },
    }) as Plugin;
    const configHook = getHookHandler(plugin.config);
    const userConfig: UserConfig = {
      build: {
        terserOptions: {
          compress: { drop_console: true },
          format: { ascii_only: true, comments: 'some' },
        },
      },
    };
    const warn = vi.fn();
    configHook.call({ warn } as never, userConfig, {
      command: 'build',
      mode: 'production',
    } as never);

    expect(userConfig.build?.terserOptions).toEqual({
      compress: { drop_console: true },
      mangle: false,
      format: {
        ascii_only: false,
        comments: 'some',
      },
    });
  });

  it('build.terserOptions / minify.terserOptions の output が format へ正規化され output が残らないこと', () => {
    const plugin = enforceTerser({
      terserOptions: {
        output: { ascii_only: false },
      },
    }) as Plugin;
    const configHook = getHookHandler(plugin.config);
    const userConfig: UserConfig = {
      build: {
        terserOptions: {
          compress: { drop_console: true },
          output: { comments: 'some', semicolons: false },
        },
      },
    };
    const warn = vi.fn();
    configHook.call({ warn } as never, userConfig, {
      command: 'build',
      mode: 'production',
    } as never);

    expect(userConfig.build?.terserOptions).toEqual({
      compress: { drop_console: true },
      format: {
        ascii_only: false,
        comments: 'some',
        semicolons: false,
      },
    });
    expect(userConfig.build?.terserOptions).not.toHaveProperty('output');
  });

  it('compress / mangle などネストした Terser オブジェクト設定が保持・マージされ、明示的な false 上書きも維持されること', () => {
    const plugin = enforceTerser({
      terserOptions: {
        compress: { passes: 2 },
        mangle: false,
      },
    }) as Plugin;
    const configHook = getHookHandler(plugin.config);
    const userConfig: UserConfig = {
      build: {
        terserOptions: {
          compress: { drop_console: true },
          mangle: { toplevel: true },
        },
      },
    };
    const warn = vi.fn();
    configHook.call({ warn } as never, userConfig, {
      command: 'build',
      mode: 'production',
    } as never);

    expect(userConfig.build?.terserOptions).toEqual({
      compress: { drop_console: true, passes: 2 },
      mangle: false,
      format: {
        ascii_only: true,
        comments: false,
      },
    });
  });

  it('クラスインスタンス（mangle.nth_identifier 等）は再帰マージせずプロトタイプを維持して置換すること', () => {
    class CustomIdentifier {
      prefix: string;
      constructor(prefix: string) {
        this.prefix = prefix;
      }
      get(n: number) {
        return `${this.prefix}${n}`;
      }
    }

    const baseIdentifier = new CustomIdentifier('a');
    const overrideIdentifier = new CustomIdentifier('b');
    const plugin = enforceTerser({
      terserOptions: {
        mangle: { nth_identifier: overrideIdentifier },
      },
    }) as Plugin;
    const configHook = getHookHandler(plugin.config);
    const userConfig: UserConfig = {
      build: {
        terserOptions: {
          mangle: { toplevel: true, nth_identifier: baseIdentifier },
        },
      },
    };
    const warn = vi.fn();
    configHook.call({ warn } as never, userConfig, {
      command: 'build',
      mode: 'production',
    } as never);

    const mangle = userConfig.build?.terserOptions?.mangle;
    expect(mangle).toMatchObject({ toplevel: true });
    expect(
      typeof mangle === 'object' && mangle != null
        ? mangle.nth_identifier
        : undefined,
    ).toBe(overrideIdentifier);
    expect(
      typeof mangle === 'object' && mangle != null
        ? mangle.nth_identifier?.get(1)
        : undefined,
    ).toBe('b1');
  });

  it('format / output に明示的な undefined を渡してもデフォルトや既存設定を上書きしないこと', () => {
    const plugin = enforceTerser({
      terserOptions: {
        format: { ascii_only: undefined, comments: undefined },
      },
    }) as Plugin;
    const configHook = getHookHandler(plugin.config);
    const userConfig: UserConfig = {
      build: {
        terserOptions: {
          output: { comments: 'some' },
          format: { comments: undefined },
        },
      },
    };
    const warn = vi.fn();
    configHook.call({ warn } as never, userConfig, {
      command: 'build',
      mode: 'production',
    } as never);

    expect(userConfig.build?.terserOptions?.format).toEqual({
      ascii_only: true,
      comments: 'some',
    });
  });
});

describe('replaceParticularExpression plugin', () => {
  it('presetReplaceRules にはスクリプトレット保護ルールのみが含まれること', () => {
    expect(presetReplaceRules).toHaveLength(1);
    expect(presetReplaceRules[0].replacer).toBeTypeOf('function');
  });

  it('デフォルトでスクリプトレットのダブルクォートをシングルクォートに変換し JSDoc は変更しないこと', () => {
    const plugin = replaceParticularExpression() as Plugin;
    const generateBundle = getHookHandler(plugin.generateBundle);
    const bundle = {
      'index.js': {
        type: 'chunk' as const,
        code: '/** keep */ const a = "<?!= foo ?>"; const b = "<?= bar ?>"; const c = "<? baz ?>";',
      },
      'index.css': {
        type: 'asset' as const,
        source: '".a { content: \\"<?!= foo ?>\\"; }"',
      },
    };

    generateBundle.call({} as never, {} as never, bundle as never, false);
    expect(bundle['index.js'].code).toBe(
      "/** keep */ const a = '<?!= foo ?>'; const b = '<?= bar ?>'; const c = '<? baz ?>';",
    );
    expect(bundle['index.css'].source).toBe(
      '".a { content: \\"<?!= foo ?>\\"; }"',
    );
  });

  it('同一行の別々の文字列リテラル境界を越えてスクリプトレット置換しないこと', () => {
    const plugin = replaceParticularExpression() as Plugin;
    const generateBundle = getHookHandler(plugin.generateBundle);
    const bundle = {
      'index.js': {
        type: 'chunk' as const,
        code: 'const a = "<?"; const b = "?>"; const c = "<?!= foo ?>"; const d = "<?= bar ?>";',
      },
    };

    generateBundle.call({} as never, {} as never, bundle as never, false);
    expect(bundle['index.js'].code).toBe(
      'const a = "<?"; const b = "?>"; const c = \'<?!= foo ?>\'; const d = \'<?= bar ?>\';',
    );
  });

  it('本文中にクォートやバックスラッシュを含むスクリプトレットは変換せず警告を出すこと', () => {
    const plugin = replaceParticularExpression() as Plugin;
    const generateBundle = getHookHandler(plugin.generateBundle);
    const warn = vi.fn();
    const originalCode =
      'const a = "<?= getProp(\'key\') ?>"; const b = "<?= getProp(\\"baz\\") ?>"; const c = "<?= getPath(\'a\\\\b\') ?>"; const d = "<?!= safeValue ?>";';
    const bundle = {
      'index.js': {
        type: 'chunk' as const,
        code: originalCode,
      },
    };

    generateBundle.call({ warn } as never, {} as never, bundle as never, false);
    expect(bundle['index.js'].code).toBe(
      'const a = "<?= getProp(\'key\') ?>"; const b = "<?= getProp(\\"baz\\") ?>"; const c = "<?= getPath(\'a\\\\b\') ?>"; const d = \'<?!= safeValue ?>\';',
    );
    expect(warn).toHaveBeenCalledTimes(3);
    expect(warn.mock.calls[0][0]).toContain('quotes or backslashes');
    expect(warn.mock.calls[0][0]).toContain("getProp('key')");
    expect(warn.mock.calls[1][0]).toContain('getProp(\\"baz\\")');
    expect(warn.mock.calls[2][0]).toContain("getPath('a\\\\b')");

    // presetReplaceRules を直接呼び出した場合も安全にスキップされること
    const presetRule = presetReplaceRules[0];
    expect(presetRule.replacer).toBeTypeOf('function');
    if (presetRule.replacer != null) {
      expect(
        'const a = "<?= getProp(\'key\') ?>";'.replace(
          presetRule.from,
          presetRule.replacer,
        ),
      ).toBe('const a = "<?= getProp(\'key\') ?>";');
    }
  });

  it('置換後のスクリプトレット部分単体が GAS サーバー側 JS として構文エラーにならないこと', () => {
    const plugin = replaceParticularExpression() as Plugin;
    const generateBundle = getHookHandler(plugin.generateBundle);
    const warn = vi.fn();
    const bundle = {
      'index.js': {
        type: 'chunk' as const,
        code: 'const a = "<?!= JSON.stringify(payload) ?>"; const b = "<?= getValue(1, 2) ?>"; const c = "<? const x = 1; ?>";',
      },
    };

    generateBundle.call({ warn } as never, {} as never, bundle as never, false);
    expect(warn).not.toHaveBeenCalled();

    const converted = bundle['index.js'].code;
    // 1. バンドル出力自体が有効な JS であること
    expect(() => new Function(converted)).not.toThrow();

    // 2. 置換された各スクリプトレット部分単体を GAS HtmlTemplate.evaluate() と同様に JS として構文検証すること
    const scriptlets = [...converted.matchAll(/'(<\?(!?=)?([\s\S]+?)\?>)'/g)];
    expect(scriptlets).toHaveLength(3);
    for (const [, , prefix, body] of scriptlets) {
      if (prefix === '=' || prefix === '!=') {
        expect(() => new Function(`return (${body});`)).not.toThrow();
      } else {
        expect(() => new Function(body)).not.toThrow();
      }
    }
  });

  it('ReplaceRule 型が to と replacer の排他的必須を強制すること', () => {
    const validTo: ReplaceRule = { from: '__A__', to: 'B' };
    const validReplacer: ReplaceRule = {
      from: /__A__/g,
      replacer: () => 'B',
    };
    // @ts-expect-error to と replacer の両方を省略することはできない
    const invalidMissing: ReplaceRule = { from: '__A__' };
    // @ts-expect-error to と replacer の両方を同時に指定することはできない
    const invalidBoth: ReplaceRule = {
      from: '__A__',
      to: 'B',
      replacer: () => 'C',
    };

    expect(validTo.from).toBe('__A__');
    expect(validReplacer.from).toBeInstanceOf(RegExp);
    expect(invalidMissing.from).toBe('__A__');
    expect(invalidBoth.from).toBe('__A__');
  });

  it('改行を含むタグ付きテンプレート内の raw 値は誤置換せず保持されること', () => {
    const plugin = replaceParticularExpression() as Plugin;
    const generateBundle = getHookHandler(plugin.generateBundle);
    const input = 'globalThis.result = String.raw`"<?!=\nvalue ?>"`;';
    const bundle = {
      'index.js': {
        type: 'chunk' as const,
        code: input,
      },
    };

    generateBundle.call({} as never, {} as never, bundle as never, false);
    expect(bundle['index.js'].code).toBe(input);
  });

  it('カスタム replaceRules（to / replacer / RegExp）が適用されること', () => {
    const plugin = replaceParticularExpression({
      useDefault: true,
      replaceRules: [
        { from: '__TOKEN__', to: 'REPLACED' },
        {
          from: /NUM_(\d+)/g,
          replacer: (_match, digits) => `N${digits}`,
        },
      ],
    }) as Plugin;
    const generateBundle = getHookHandler(plugin.generateBundle);
    const bundle = {
      'a.js': {
        type: 'chunk' as const,
        code: 'const x = "__TOKEN__"; const y = "NUM_1 NUM_2"; const s = "<?!= v ?>";',
      },
      'b.js': {
        type: 'chunk' as const,
        code: 'const z = "NUM_3";',
      },
    };

    generateBundle.call({} as never, {} as never, bundle as never, false);
    expect(bundle['a.js'].code).toBe(
      'const x = "REPLACED"; const y = "N1 N2"; const s = \'<?!= v ?>\';',
    );
    expect(bundle['b.js'].code).toBe('const z = "N3";');
  });

  it('useDefault: false 単体や replaceRules: undefined でも例外を出さずデフォルト置換が無効化されること', () => {
    for (const options of [
      { useDefault: false },
      { useDefault: false, replaceRules: undefined },
    ]) {
      const plugin = replaceParticularExpression(options) as Plugin;
      const generateBundle = getHookHandler(plugin.generateBundle);
      const bundle = {
        'index.js': {
          type: 'chunk' as const,
          code: 'const a = "<?!= foo ?>";',
        },
      };

      generateBundle.call({} as never, {} as never, bundle as never, false);
      expect(bundle['index.js'].code).toBe('const a = "<?!= foo ?>";');
    }
  });

  it('vite:singlefile が先に登録されている場合に configResolved で警告を出すこと', () => {
    const plugin = replaceParticularExpression() as Plugin;
    const configResolved = getHookHandler(plugin.configResolved);
    const warn = vi.fn();
    const resolvedConfig = {
      plugins: [
        { name: 'vite:singlefile' },
        { name: 'vite:replace-particular-expression' },
      ],
      logger: { warn },
    } as unknown as ResolvedConfig;

    configResolved.call({} as never, resolvedConfig);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('vite:singlefile');
    expect(warn.mock.calls[0][0]).toContain('gas() before viteSingleFile()');
  });

  it('vite:singlefile が後に登録されている場合や置換ルールが空の場合は警告を出さないこと', () => {
    const plugin = replaceParticularExpression() as Plugin;
    const configResolved = getHookHandler(plugin.configResolved);
    const warn = vi.fn();

    configResolved.call(
      {} as never,
      {
        plugins: [
          { name: 'vite:replace-particular-expression' },
          { name: 'vite:singlefile' },
        ],
        logger: { warn },
      } as unknown as ResolvedConfig,
    );
    expect(warn).not.toHaveBeenCalled();

    const disabledPlugin = replaceParticularExpression({
      useDefault: false,
    }) as Plugin;
    const disabledConfigResolved = getHookHandler(
      disabledPlugin.configResolved,
    );
    disabledConfigResolved.call(
      {} as never,
      {
        plugins: [
          { name: 'vite:singlefile' },
          { name: 'vite:replace-particular-expression' },
        ],
        logger: { warn },
      } as unknown as ResolvedConfig,
    );
    expect(warn).not.toHaveBeenCalled();

    const postOrderSinglefilePlugin = replaceParticularExpression() as Plugin;
    const postOrderConfigResolved = getHookHandler(
      postOrderSinglefilePlugin.configResolved,
    );
    postOrderConfigResolved.call(
      {} as never,
      {
        plugins: [
          {
            name: 'vite:singlefile',
            generateBundle: { order: 'post', handler: () => {} },
          },
          { name: 'vite:replace-particular-expression' },
        ],
        logger: { warn },
      } as unknown as ResolvedConfig,
    );
    expect(warn).not.toHaveBeenCalled();
  });
});
