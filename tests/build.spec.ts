import {
  build,
  createLogger,
  type InlineConfig,
  type Plugin,
  version as viteVersion,
} from 'vite';
import { gas } from '../src/index';

const viteMajor = Number.parseInt(viteVersion, 10);

function bundlerOptions(options: Record<string, unknown>) {
  return viteMajor >= 8
    ? { rolldownOptions: options }
    : { rollupOptions: options };
}

function legacyEsbuildConfig(): Partial<InlineConfig> {
  return viteMajor < 8
    ? ({ esbuild: { legalComments: 'inline' } } as Partial<InlineConfig>)
    : {};
}

type VirtualFiles = Record<string, string>;

type BuildResult = Awaited<ReturnType<typeof build>>;

function getOutputs(result: BuildResult) {
  const first = Array.isArray(result) ? result[0] : result;
  if (!('output' in first)) {
    throw new Error('Expected build output rather than watcher');
  }
  return first.output;
}

function virtualFsPlugin(files: VirtualFiles): Plugin {
  return {
    name: 'test:virtual-fs',
    resolveId(id) {
      if (id in files) return id;
      return null;
    },
    load(id) {
      if (id in files) return files[id];
      return null;
    },
  };
}

describe('Vite 実ビルド統合テスト', () => {
  it('デフォルト設定で Unicode エスケープ・コメント除去・URL保持・スクリプトレット保護が行われること', async () => {
    const logs: Array<{ level: string; message: string }> = [];
    const files: VirtualFiles = {
      '/virtual/entry.ts': `
        /**
         * JSDoc comment that should be removed by Terser
         */
        export function run(id: string): string {
          const scriptlet = "<?!= serverValue ?>";
          const apiUrl = \`https://api.example.com/items/\${id}\`;
          const unicode = "hello\\u2028world\\u2029日本語";
          return [scriptlet, apiUrl, unicode].join('|');
        }
        /*! @license https://license.example.com/MIT */
        console.log(run('42'));
      `,
    };

    const result = await build({
      logLevel: 'silent',
      ...legacyEsbuildConfig(),
      build: {
        write: false,
        ...bundlerOptions({
          input: '/virtual/entry.ts',
          output: {
            banner: '/*! @license https://license.example.com/MIT */',
          },
          onLog(level: string, log: { message: string }) {
            logs.push({ level, message: log.message });
          },
        }),
      },
      plugins: [virtualFsPlugin(files), gas()],
    });

    expect(
      logs.filter((l) => l.message.includes('assigns to bundle variable')),
    ).toHaveLength(0);
    expect(logs.filter((l) => l.level === 'error')).toHaveLength(0);

    const outputs = getOutputs(result);
    const jsChunk = outputs.find((item) => item.type === 'chunk');
    expect(jsChunk).toBeDefined();
    if (jsChunk == null || jsChunk.type !== 'chunk') {
      throw new Error('Expected JS output chunk');
    }

    // format.ascii_only: true により特殊 Unicode・非 ASCII が ASCII エスケープされること
    expect(jsChunk.code).not.toContain('\u2028');
    expect(jsChunk.code).not.toContain('\u2029');
    expect(jsChunk.code).not.toContain('日本語');
    expect(jsChunk.code).toContain('\\u2028');
    expect(jsChunk.code).toContain('\\u2029');

    // format.comments: false によりライセンスコメント・JSDoc が除去されること
    expect(jsChunk.code).not.toContain('https://license.example.com/MIT');
    expect(jsChunk.code).not.toContain('JSDoc comment that should be removed');

    // テンプレートリテラル内の正当な URL が破壊されず保持されること
    expect(jsChunk.code).toContain('https://api.example.com/items/');

    // スクリプトレットがシングルクォートへ変換されること
    expect(jsChunk.code).toContain("'<?!= serverValue ?>'");
  });

  it('minify.terserOptions で ascii_only や comments を上書きでき、build.terserOptions とマージされること', async () => {
    const files: VirtualFiles = {
      '/virtual/entry.ts': `
        export function run(): string {
          console.log('drop-me');
          return '日本語テスト';
        }
        /*! @license KeepThisLicense */
        globalThis.__result = run();
      `,
    };

    const result = await build({
      logLevel: 'silent',
      ...legacyEsbuildConfig(),
      build: {
        write: false,
        terserOptions: {
          compress: { drop_console: true },
        },
        ...bundlerOptions({
          input: '/virtual/entry.ts',
          output: {
            banner: '/*! @license KeepThisLicense */',
          },
        }),
      },
      plugins: [
        virtualFsPlugin(files),
        gas({
          minify: {
            terserOptions: {
              format: {
                ascii_only: false,
                comments: 'some',
              },
            },
          },
        }),
      ],
    });

    const outputs = getOutputs(result);
    const jsChunk = outputs.find((item) => item.type === 'chunk');
    expect(jsChunk).toBeDefined();
    if (jsChunk == null || jsChunk.type !== 'chunk') {
      throw new Error('Expected JS output chunk');
    }

    expect(jsChunk.code).toContain('KeepThisLicense');
    expect(jsChunk.code).toContain('日本語テスト');
    expect(jsChunk.code).not.toContain('drop-me');
  });

  it('build.terserOptions.output 指定時でも format へ正規化され Terser エラーなくビルドできること', async () => {
    const files: VirtualFiles = {
      '/virtual/entry.ts': `
        export function run(): string {
          return '日本語テスト';
        }
        globalThis.__result = run();
      `,
    };

    const result = await build({
      logLevel: 'silent',
      ...legacyEsbuildConfig(),
      build: {
        write: false,
        terserOptions: {
          output: { comments: 'some' },
        },
        ...bundlerOptions({
          input: '/virtual/entry.ts',
          output: {
            banner: '/*! @license OutputOptionLicense */',
          },
        }),
      },
      plugins: [
        virtualFsPlugin(files),
        gas({
          minify: {
            terserOptions: {
              output: { ascii_only: false },
            },
          },
        }),
      ],
    });

    const outputs = getOutputs(result);
    const jsChunk = outputs.find((item) => item.type === 'chunk');
    expect(jsChunk).toBeDefined();
    if (jsChunk == null || jsChunk.type !== 'chunk') {
      throw new Error('Expected JS output chunk');
    }

    expect(jsChunk.code).toContain('OutputOptionLicense');
    expect(jsChunk.code).toContain('日本語テスト');
  });

  it('useTerserMinify: false 指定時はミニファイが無効化されること', async () => {
    const files: VirtualFiles = {
      '/virtual/entry.ts': `
        export function readableFunctionName(): string {
          const message = "<?!= value ?>";
          return message;
        }
        console.log(readableFunctionName());
      `,
    };

    const result = await build({
      logLevel: 'silent',
      build: {
        write: false,
        ...bundlerOptions({
          input: '/virtual/entry.ts',
        }),
      },
      plugins: [
        virtualFsPlugin(files),
        gas({ minify: { useTerserMinify: false } }),
      ],
    });

    const outputs = getOutputs(result);
    const jsChunk = outputs.find((item) => item.type === 'chunk');
    expect(jsChunk).toBeDefined();
    if (jsChunk == null || jsChunk.type !== 'chunk') {
      throw new Error('Expected JS output chunk');
    }

    expect(jsChunk.code).toContain('readableFunctionName');
    expect(jsChunk.code).toContain("'<?!= value ?>'");
  });

  it('generateBundle(order: post) を持つ singlefile 相当プラグインと併用しても変換済みコードがインライン化されること', async () => {
    const files: VirtualFiles = {
      '/virtual/entry.ts': `
        const s = "<?!= injected ?>";
        const u = \`https://example.com/api?v=\${s}\`;
        const sep = "a\\u2028b";
        console.log(s, u, sep);
      `,
    };

    const mockSingleFile: Plugin = {
      name: 'vite:singlefile',
      enforce: 'post',
      generateBundle: {
        order: 'post',
        handler(_opts, bundle) {
          const chunk = Object.values(bundle).find((o) => o.type === 'chunk');
          if (chunk == null || chunk.type !== 'chunk') return;
          this.emitFile({
            type: 'asset',
            fileName: 'index.html',
            source: `<script>${chunk.code}</script>`,
          });
        },
      },
    };

    const result = await build({
      logLevel: 'silent',
      build: {
        write: false,
        ...bundlerOptions({
          input: '/virtual/entry.ts',
        }),
      },
      plugins: [virtualFsPlugin(files), gas(), mockSingleFile],
    });

    const outputs = getOutputs(result);
    const htmlAsset = outputs.find(
      (o) => o.type === 'asset' && o.fileName === 'index.html',
    );
    expect(htmlAsset).toBeDefined();
    if (htmlAsset == null || htmlAsset.type !== 'asset') {
      throw new Error('Expected index.html asset');
    }
    const html = String(htmlAsset.source);
    expect(html).toContain('https://example.com/api?v=');
    expect(html).toContain("'<?!= injected ?>'");
    expect(html).not.toContain('\u2028');
  });

  it('vite:singlefile を gas() より前に配置すると警告ログが出力されること', async () => {
    const files: VirtualFiles = {
      '/virtual/entry.ts': `console.log("<?!= injected ?>");`,
    };

    const warnings: string[] = [];
    const customLogger = createLogger('warn');
    customLogger.warn = (msg) => {
      warnings.push(msg);
    };

    const mockSingleFile: Plugin = {
      name: 'vite:singlefile',
      enforce: 'post',
    };

    await build({
      customLogger,
      build: {
        write: false,
        ...bundlerOptions({
          input: '/virtual/entry.ts',
        }),
      },
      plugins: [virtualFsPlugin(files), mockSingleFile, gas()],
    });

    expect(
      warnings.some((w) => w.includes('gas() before viteSingleFile()')),
    ).toBe(true);
  });

  it('クォートを含むスクリプトレットはビルド警告を出しエスケープ破損させないこと', async () => {
    const warnings: string[] = [];
    const customLogger = createLogger('warn');
    customLogger.warn = (msg) => {
      warnings.push(msg);
    };

    const files: VirtualFiles = {
      '/virtual/entry.ts': `
        const unsafe = "<?= getProp('key') ?>";
        const safe = "<?!= serverValue ?>";
        console.log(unsafe, safe);
      `,
    };

    const result = await build({
      customLogger,
      build: {
        write: false,
        ...bundlerOptions({
          input: '/virtual/entry.ts',
          onLog(level: string, log: { message: string }) {
            if (level === 'warn') {
              warnings.push(log.message);
            }
          },
        }),
      },
      plugins: [virtualFsPlugin(files), gas()],
    });

    const outputs = getOutputs(result);
    const jsChunk = outputs.find((item) => item.type === 'chunk');
    expect(jsChunk).toBeDefined();
    if (jsChunk == null || jsChunk.type !== 'chunk') {
      throw new Error('Expected JS output chunk');
    }

    expect(warnings.some((w) => w.includes('quotes or backslashes'))).toBe(
      true,
    );
    expect(jsChunk.code).not.toContain("getProp(\\'key\\')");
    expect(jsChunk.code).toContain("getProp('key')");
    expect(jsChunk.code).toContain("'<?!= serverValue ?>'");
  });
});
