import type { Plugin, PluginOption, UserConfig } from 'vite';
import { parseAst } from 'vite';
import { gas, type Options } from '../src/index';
import { enforceTerser } from '../src/modules/enforceTerser';
import {
  presetReplaceRules,
  replaceParticularExpression,
} from '../src/modules/replaceParticularExpression';
import { stripUrlsInTemplates } from '../src/modules/stripUrlsInTemplates';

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

function getHookFilter<F extends (...args: never[]) => unknown>(
  hook: F | HookObject<F> | undefined,
): unknown {
  if (hook == null || typeof hook === 'function') return undefined;
  return hook.filter;
}

describe('gas plugin', () => {
  it('デフォルトオプションでプラグイン配列が生成されること', () => {
    const plugins = gas() as PluginOption[];
    expect(Array.isArray(plugins)).toBe(true);
    expect(plugins).toHaveLength(4);

    // enforceTerserプラグイン
    expect(plugins[0]).toHaveProperty('name', 'vite:enforce-terser');
    expect(plugins[0]).toHaveProperty('apply', 'build');

    // stripUrlsInTemplatesプラグイン（前段・後段）
    expect(plugins[1]).toHaveProperty('name', 'vite:strip-urls-in-templates');
    expect(plugins[1]).toHaveProperty('apply', 'build');
    expect(plugins[2]).toHaveProperty(
      'name',
      'vite:strip-urls-in-templates:post',
    );
    expect(plugins[2]).toHaveProperty('apply', 'build');

    // replaceParticularExpressionプラグイン
    expect(plugins[3]).toHaveProperty(
      'name',
      'vite:replace-particular-expression',
    );
    expect(plugins[3]).toHaveProperty('apply', 'build');
    expect(plugins[3]).toHaveProperty('enforce', 'post');
  });

  it('カスタムオプションでプラグインが生成されること', () => {
    const options: Options = {
      minify: { useTerserMinify: false },
      url: { urlPattern: /custom-pattern/ },
      replace: { useDefault: false, replaceRules: [] },
    };

    const plugins = gas(options) as PluginOption[];
    expect(Array.isArray(plugins)).toBe(true);
    expect(plugins).toHaveLength(4);
  });
});

describe('enforceTerser plugin', () => {
  it('デフォルトおよび空オブジェクトで terser が強制されること', () => {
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
      expect(warn).not.toHaveBeenCalled();
    }
  });

  it('useTerserMinify: false の場合は minify が無効化されること', () => {
    const plugin = enforceTerser({ useTerserMinify: false }) as Plugin;
    const configHook = getHookHandler(plugin.config);
    const userConfig: UserConfig = {};
    const warn = vi.fn();
    configHook.call({ warn } as never, userConfig, {
      command: 'build',
      mode: 'production',
    } as never);
    expect(userConfig.build?.minify).toBe(false);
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
    },
  );
});

describe('stripUrlsInTemplates plugin', () => {
  it('デフォルトでは前段・後段の 2 つの renderChunk プラグイン配列が生成され transform が未定義であること', () => {
    const plugins = stripUrlsInTemplates() as Plugin[];
    expect(Array.isArray(plugins)).toBe(true);
    expect(plugins).toHaveLength(2);

    const [pre, post] = plugins;
    expect(pre.name).toBe('vite:strip-urls-in-templates');
    expect(pre.apply).toBe('build');
    expect(pre.renderChunk).toBeDefined();
    expect(pre.transform).toBeUndefined();
    expect(getHookFilter(pre.renderChunk)).toEqual({ code: '`' });

    expect(post.name).toBe('vite:strip-urls-in-templates:post');
    expect(post.apply).toBe('build');
    expect(post.renderChunk).toBeDefined();
    expect(post.transform).toBeUndefined();
    expect(getHookFilter(post.renderChunk)).toEqual({ code: '`' });
  });

  it('後段 renderChunk は非冪等 urlPattern の二重適用を防ぎつつ新規畳み込みテンプレート URL のみ処理し map を返すこと', () => {
    const [pre, post] = stripUrlsInTemplates({
      urlPattern: (s) => `PREFIX:${s}`,
    }) as Plugin[];
    const preRender = getHookHandler(pre.renderChunk);
    const postRender = getHookHandler(post.renderChunk);
    const ctx = { parse: (input: string) => parseAst(input) } as never;

    const first = preRender.call(
      ctx,
      `const a = \`value=\${x}\`;`,
      { fileName: 'assets/index.js' } as never,
      {} as never,
      {} as never,
    ) as { code: string; map: unknown } | null;
    expect(first?.code).toBe(`const a = \`PREFIX:value=\${x}PREFIX:\`;`);

    // 同じ変換結果を後段に渡しても二重適用されないこと
    const second = postRender.call(
      ctx,
      first?.code ?? '',
      { fileName: 'assets/index.js' } as never,
      {} as never,
      {} as never,
    );
    expect(second).toBeNull();

    // 新たに畳み込まれたテンプレート文字列には適用され map が返ること
    const folded = postRender.call(
      ctx,
      `const t = \`https://folded.example.com/\${e}\`;`,
      { fileName: 'assets/other.js' } as never,
      {} as never,
      {} as never,
    ) as { code: string; map: unknown } | null;
    expect(folded?.code).toBe(
      `const t = \`PREFIX:https://folded.example.com/\${e}PREFIX:\`;`,
    );
    expect(folded?.map).toBeDefined();
  });

  it('RegExp の urlPattern は processedByChunk でスキップされず後段で新規畳み込み箇所にも適用されること', () => {
    const [pre, post] = stripUrlsInTemplates({
      urlPattern: /https?:\/\//gi,
    }) as Plugin[];
    const preRender = getHookHandler(pre.renderChunk);
    const postRender = getHookHandler(post.renderChunk);
    const ctx = { parse: (input: string) => parseAst(input) } as never;

    const first = preRender.call(
      ctx,
      `const a = \`hthttps://tps://example.com\${x}\`;`,
      { fileName: 'assets/index.js' } as never,
      {} as never,
      {} as never,
    ) as { code: string; map: unknown } | null;
    expect(first?.code).toBe(`const a = \`https://example.com\${x}\`;`);

    const second = postRender.call(
      ctx,
      `const b = \`https://example.com\${y}\`;`,
      { fileName: 'assets/index.js' } as never,
      {} as never,
      {} as never,
    ) as { code: string; map: unknown } | null;
    expect(second?.code).toBe(`const b = \`example.com\${y}\`;`);
  });

  it('postPlugin が未実行のまま別出力へ進んだ場合も renderStart / generateBundle で処理履歴がクリアされること', () => {
    const [pre, post] = stripUrlsInTemplates({
      urlPattern: (s) => `PREFIX:${s}`,
    }) as Plugin[];
    const preRender = getHookHandler(pre.renderChunk);
    const renderStart = getHookHandler(pre.renderStart);
    const postRender = getHookHandler(post.renderChunk);
    const generateBundle = getHookHandler(post.generateBundle);
    const ctx = { parse: (input: string) => parseAst(input) } as never;

    // 1 つ目の出力で prePlugin のみ実行し、postPlugin がスキップされた状態を再現
    preRender.call(
      ctx,
      `const a = \`value=\${x}\`;`,
      { fileName: 'assets/index.js' } as never,
      {} as never,
      {} as never,
    );
    generateBundle.call(ctx, {} as never, {} as never, false);

    // 履歴クリア済みのため、同名チャンクでも前出力の履歴は残らないこと
    const afterGenerate = postRender.call(
      ctx,
      `const a = \`PREFIX:value=\${x}\`;`,
      { fileName: 'assets/index.js' } as never,
      {} as never,
      {} as never,
    ) as { code: string } | null;
    expect(afterGenerate?.code).toBe(
      `const a = \`PREFIX:PREFIX:value=\${x}PREFIX:\`;`,
    );

    // renderStart でも同様にクリアされること
    preRender.call(
      ctx,
      `const a = \`value=\${x}\`;`,
      { fileName: 'assets/index.js' } as never,
      {} as never,
      {} as never,
    );
    renderStart.call(ctx, {} as never, {} as never);
    const afterRenderStart = postRender.call(
      ctx,
      `const a = \`PREFIX:value=\${x}\`;`,
      { fileName: 'assets/index.js' } as never,
      {} as never,
      {} as never,
    ) as { code: string } | null;
    expect(afterRenderStart?.code).toBe(
      `const a = \`PREFIX:PREFIX:value=\${x}PREFIX:\`;`,
    );
  });

  it('includes / excludes 指定時は単一の transform プラグインへ切り替わること', () => {
    const plugin = stripUrlsInTemplates({
      excludes: [/node_modules/],
    }) as Plugin;
    expect(plugin.transform).toBeDefined();
    expect(plugin.renderChunk).toBeUndefined();
    expect(getHookFilter(plugin.transform)).toEqual({
      id: {
        include: [/\.([cm]?js|[cm]?ts|jsx|tsx)$/],
        exclude: [/node_modules/, /^\0rolldown\//],
      },
      code: '`',
    });
  });

  it('テンプレートリテラル内および式内文字列の URL を除去し、外部の通常文字列・正規表現は保持すること', () => {
    const [plugin] = stripUrlsInTemplates() as Plugin[];
    const renderChunk = getHookHandler(plugin.renderChunk);
    const code = [
      'const outside = "https://keep.example.com/path";',
      'const regex = /https:\\/\\/regex.example.com/;',
      'const a = `visit https://example.com/a?x=1 and ftp://files.example.com/f`;',
      'const b = `blob:https://example.com/id data:text/plain;base64,SGVsbG8=`;',
      `const c = \`prefix \${cond ? "http://inner.example.com" : \`nested https://nested.example.com\`} suffix\`;`,
    ].join('\n');

    const res = renderChunk.call(
      { parse: (input: string) => parseAst(input) } as never,
      code,
      { fileName: 'assets/index.js' } as never,
      {} as never,
      {} as never,
    ) as { code: string; map: unknown } | null;

    expect(res).not.toBeNull();
    expect(res?.code).toContain(
      'const outside = "https://keep.example.com/path";',
    );
    expect(res?.code).toContain(
      'const regex = /https:\\/\\/regex.example.com/;',
    );
    expect(res?.code).toContain('const a = `visit  and `;');
    expect(res?.code).toContain('const b = ` `;');
    expect(res?.code).toContain(
      `const c = \`prefix \${cond ? "" : \`nested \`} suffix\`;`,
    );
    expect(res?.map).toBeDefined();
  });

  it('エスケープ文字・改行・マルチバイト文字（日本語・絵文字）を壊さずに URL を除去すること', () => {
    const [plugin] = stripUrlsInTemplates() as Plugin[];
    const renderChunk = getHookHandler(plugin.renderChunk);
    const code = `const msg = \`こんにちは 😀\\n\\\`quoted\\\` https://example.com/日本語 \${"https://x.jp/テスト"}\`;`;

    const res = renderChunk.call(
      { parse: (input: string) => parseAst(input) } as never,
      code,
      { fileName: 'assets/index.js' } as never,
      {} as never,
      {} as never,
    ) as { code: string } | null;

    expect(res).not.toBeNull();
    expect(res?.code).toContain('こんにちは 😀');
    expect(res?.code).toContain('\\`quoted\\`');
    expect(res?.code).not.toContain('https://');
    expect(() => parseAst(res?.code ?? '')).not.toThrow();
  });

  it('カスタム urlPattern（RegExp および関数・空 quasi 挿入含む）が動作すること', () => {
    const [regexPlugin] = stripUrlsInTemplates({
      urlPattern: /custom-secret/g,
    }) as Plugin[];
    const regexRender = getHookHandler(regexPlugin.renderChunk);
    const r1 = regexRender.call(
      { parse: (input: string) => parseAst(input) } as never,
      'const a = `token=custom-secret`;',
      { fileName: 'chunk.js' } as never,
      {} as never,
      {} as never,
    ) as { code: string } | null;
    expect(r1?.code).toBe('const a = `token=`;');

    const [fnPlugin] = stripUrlsInTemplates({
      urlPattern: (s) =>
        s === '' ? 'PREFIX' : s.replace(/https?:\/\/\S+/g, '[MASKED]'),
    }) as Plugin[];
    const fnRender = getHookHandler(fnPlugin.renderChunk);
    const r2 = fnRender.call(
      { parse: (input: string) => parseAst(input) } as never,
      `const a = \`\${x} https://example.com\`;`,
      { fileName: 'chunk.js' } as never,
      {} as never,
      {} as never,
    ) as { code: string } | null;
    expect(r2?.code).toBe(`const a = \`PREFIX\${x} [MASKED]\`;`);
  });

  it('バッククォートや URL 候補を含まないコード（通常 // コメント含む）は parse を呼ばず null を返すこと', () => {
    const [plugin] = stripUrlsInTemplates() as Plugin[];
    const renderChunk = getHookHandler(plugin.renderChunk);
    const parse = vi.fn((input: string) => parseAst(input));

    const noBacktick = 'const url = "https://example.com";';
    expect(
      renderChunk.call(
        { parse } as never,
        noBacktick,
        { fileName: 'chunk.js' } as never,
        {} as never,
        {} as never,
      ),
    ).toBeNull();

    const commentOnly = `// normal comment\nconst a = \`hello \${name}\`;`;
    expect(
      renderChunk.call(
        { parse } as never,
        commentOnly,
        { fileName: 'chunk.js' } as never,
        {} as never,
        {} as never,
      ),
    ).toBeNull();

    expect(parse).not.toHaveBeenCalled();
  });

  it('文字列 glob の includes / excludes が transform モードで正確に機能すること', () => {
    const plugin = stripUrlsInTemplates({
      includes: ['**/*.ts'],
      excludes: ['**/ignored.ts'],
    }) as Plugin;
    expect(getHookFilter(plugin.transform)).toEqual({ code: '`' });

    const transform = getHookHandler(plugin.transform);
    const ctx = { parse: (input: string) => parseAst(input) } as never;
    const sample = 'const u = `https://example.com`;';

    const kept = transform.call(
      ctx,
      sample,
      '/project/src/ignored.ts',
      {} as never,
    ) as {
      code: string;
    } | null;
    expect(kept).toBeNull();

    const stripped = transform.call(
      ctx,
      sample,
      '/project/src/app.ts',
      {} as never,
    ) as {
      code: string;
    } | null;
    expect(stripped?.code).toBe('const u = ``;');
  });
});

describe('replaceParticularExpression plugin', () => {
  it('プラグインが正しく生成されること', () => {
    const plugin = replaceParticularExpression() as Plugin;
    expect(plugin.name).toBe('vite:replace-particular-expression');
    expect(plugin.apply).toBe('build');
    expect(plugin.enforce).toBe('post');
    expect(plugin.generateBundle).toBeDefined();
  });

  it('outputBundle へのキー再代入を行わず、OutputAsset 混在や複数チャンクの /g 正規表現を安全に処理すること', () => {
    const plugin = replaceParticularExpression({
      replaceRules: [
        { from: 'REPLACE_ME', to: 'DONE' },
        {
          from: /__TOKEN_(\d+)__/g,
          replacer: (_m, n) => `tok_${n}`,
        },
      ],
    }) as Plugin;
    const generateBundle = getHookHandler(plugin.generateBundle);

    const rawBundle: Record<string, unknown> = {
      'index.html': {
        type: 'asset',
        fileName: 'index.html',
        source: '<div data-val="<?!= value ?>">REPLACE_ME</div>',
      },
      'assets/chunk-a.js': {
        type: 'chunk',
        fileName: 'assets/chunk-a.js',
        code: '/** jsdoc */\nconst a = "<?!= value ?>"; const x = "REPLACE_ME __TOKEN_1__";',
      },
      'assets/chunk-b.js': {
        type: 'chunk',
        fileName: 'assets/chunk-b.js',
        code: '/** doc2 */\nconst b = "<?!= other ?>"; const y = "__TOKEN_2__";',
      },
    };

    const bundleSetTrap = vi.fn(() => {
      throw new Error('This plugin assigns to bundle variable.');
    });
    const proxyBundle = new Proxy(rawBundle, {
      set: bundleSetTrap,
    });

    expect(() =>
      generateBundle.call(
        {} as never,
        {} as never,
        proxyBundle as never,
        false,
      ),
    ).not.toThrow();
    expect(bundleSetTrap).not.toHaveBeenCalled();

    expect((rawBundle['assets/chunk-a.js'] as { code: string }).code).toBe(
      `const a = '<?!= value ?>'; const x = "DONE tok_1";`,
    );
    expect((rawBundle['assets/chunk-b.js'] as { code: string }).code).toBe(
      `const b = '<?!= other ?>'; const y = "tok_2";`,
    );
    // OutputAsset は書き換えられないこと
    expect((rawBundle['index.html'] as { source: string }).source).toBe(
      '<div data-val="<?!= value ?>">REPLACE_ME</div>',
    );
  });
});

describe('presetReplaceRules', () => {
  it('jsDocコメントが削除されること', () => {
    const code = `
/**
 * jsDoc comment
 */
const a = "test";
`;
    let result = code;
    for (const { from, to, replacer } of presetReplaceRules) {
      if (replacer != null) result = result.replace(from, replacer);
      else if (to != null) result = result.replace(from, to);
    }
    expect(result).toBe('const a = "test";\n');
  });

  it('スクリプトレットの引用符が変更されること', () => {
    const code = 'const a = "<?!= value ?>";';
    let result = code;
    for (const { from, to, replacer } of presetReplaceRules) {
      if (replacer != null) result = result.replace(from, replacer);
      else if (to != null) result = result.replace(from, to);
    }
    expect(result).toBe("const a = '<?!= value ?>';");
  });
});
