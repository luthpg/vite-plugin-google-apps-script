import { build, type Plugin, parseAst } from 'vite';
import { gas } from '../src/index';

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

describe('Vite 8 (Rolldown) 実ビルド統合テスト', () => {
  it('デフォルト設定で Rolldown エラーなくビルドでき、静的テンプレート・動的テンプレート・node_modules・Terser 定数畳み込みの URL 除去とスクリプトレット変換が行われること', async () => {
    const logs: Array<{ level: string; message: string }> = [];
    const files: VirtualFiles = {
      '/virtual/entry.ts': `
        import { usedLibError } from '/virtual/node_modules/fake-vue/runtime.js';
        import '/virtual/style.css';
        const BASE_URL = 'https://folded.example.com';
        /**
         * JSDoc comment that should be removed
         */
        export function run(code: number, flag: boolean): string {
          const scriptlet = "<?!= serverValue ?>";
          const staticTpl = \`https://static.example.com/page\`;
          const folded = \`\${BASE_URL}/api/\${code}\`;
          const concatTpl = \`outer https://app.example.com/docs \${flag ? "http://inner.example.com" : "ok"}\`;
          const normalUrl = "https://keep-me.example.com/v1";
          return [usedLibError(code), staticTpl, folded, concatTpl, normalUrl, scriptlet].join('|');
        }
        console.log(run(1, true));
      `,
      '/virtual/node_modules/fake-vue/runtime.js': `
        export function usedLibError(type) {
          return \`https://vuejs.org/error-reference/#runtime-\${type}\`;
        }
        export function unusedDeadError(type) {
          return \`https://dead-code.example.com/\${type}\`;
        }
      `,
      '/virtual/style.css': `.app { content: "\`https://css.example.com\`"; }`,
    };

    const result = await build({
      logLevel: 'silent',
      build: {
        write: false,
        rolldownOptions: {
          input: '/virtual/entry.ts',
          onLog(level, log) {
            logs.push({ level, message: log.message });
          },
        },
      },
      plugins: [virtualFsPlugin(files), gas()],
    });

    // Rolldown の bundle 再代入エラーや警告が一切出ないこと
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

    // テンプレートリテラル内 URL（静的 / 動的 / node_modules / Terser 定数畳み込み）がすべて除去されていること
    expect(jsChunk.code).not.toContain('https://static.example.com');
    expect(jsChunk.code).not.toContain('https://vuejs.org/error-reference/');
    expect(jsChunk.code).not.toContain('https://folded.example.com');
    expect(jsChunk.code).not.toContain('https://app.example.com/docs');
    expect(jsChunk.code).not.toContain('http://inner.example.com');
    expect(jsChunk.code).not.toContain('https://dead-code.example.com');

    // 最終チャンクの AST に URL を含むテンプレートリテラルが 0 件であること
    const outputAst = parseAst(jsChunk.code) as unknown as Record<
      string,
      unknown
    >;
    const templateUrls: string[] = [];
    const inspectAst = (node: Record<string, unknown>) => {
      if (node.type === 'TemplateLiteral') {
        for (const q of node.quasis as Array<{
          value: { cooked: string | null; raw: string };
        }>) {
          const txt = q.value.cooked ?? q.value.raw;
          if (/https?:\/\//i.test(txt)) templateUrls.push(txt);
        }
      }
      for (const v of Object.values(node)) {
        if (Array.isArray(v)) {
          for (const item of v) {
            if (item != null && typeof item === 'object' && 'type' in item) {
              inspectAst(item as Record<string, unknown>);
            }
          }
        } else if (v != null && typeof v === 'object' && 'type' in v) {
          inspectAst(v as Record<string, unknown>);
        }
      }
    };
    inspectAst(outputAst);
    expect(templateUrls).toEqual([]);

    // テンプレート外の通常文字列 URL は保持されていること
    expect(jsChunk.code).toContain('https://keep-me.example.com/v1');

    // Terser 適用後も JSDoc は除去され、スクリプトレットがシングルクォートへ変換されていること
    expect(jsChunk.code).not.toContain('JSDoc comment that should be removed');
    expect(jsChunk.code).toContain("'<?!= serverValue ?>'");
  });

  it('generateBundle(order: post) を持つ singlefile 相当プラグインと併用しても変換済みコードがインライン化されること', async () => {
    const files: VirtualFiles = {
      '/virtual/entry.ts': `
        const s = "<?!= injected ?>";
        const u = \`visit https://example.com/help\`;
        console.log(s, u);
      `,
    };

    const mockSingleFile: Plugin = {
      name: 'test:mock-singlefile',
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
        rolldownOptions: {
          input: '/virtual/entry.ts',
        },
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
    expect(html).not.toContain('https://example.com/help');
    expect(html).toContain("'<?!= injected ?>'");
  });

  it('url.excludes 指定時は transform モードへ切り替わり、除外ファイルの URL が保持されること', async () => {
    const files: VirtualFiles = {
      '/virtual/entry.ts': `
        import { kept } from '/virtual/keep-url.ts';
        import { stripped } from '/virtual/strip-url.ts';
        import { libUrl } from '/virtual/node_modules/pkg/index.js';
        console.log(kept('1'), stripped('2'), libUrl('3'));
      `,
      '/virtual/keep-url.ts': `export function kept(id: string) { return \`https://keep-file.example.com/\${id}\`; }`,
      '/virtual/strip-url.ts': `export function stripped(id: string) { return \`https://strip-file.example.com/\${id}\`; }`,
      '/virtual/node_modules/pkg/index.js': `export function libUrl(id) { return \`https://lib-url.example.com/\${id}\`; }`,
    };

    const result = await build({
      logLevel: 'silent',
      build: {
        write: false,
        rolldownOptions: {
          input: '/virtual/entry.ts',
        },
      },
      plugins: [
        virtualFsPlugin(files),
        gas({
          minify: { useTerserMinify: false },
          url: { excludes: [/keep-url\.ts$/] },
        }),
      ],
    });

    const outputs = getOutputs(result);
    const jsChunk = outputs.find((item) => item.type === 'chunk');
    if (jsChunk == null || jsChunk.type !== 'chunk') {
      throw new Error('Expected JS output chunk');
    }

    expect(jsChunk.code).toContain('https://keep-file.example.com/');
    expect(jsChunk.code).not.toContain('https://strip-file.example.com/');
    expect(jsChunk.code).not.toContain('https://lib-url.example.com/');
  });

  it('url.excludes に /node_modules/ を明示指定した場合は node_modules のみ除外されること', async () => {
    const files: VirtualFiles = {
      '/virtual/entry.ts': `
        import { libUrl } from '/virtual/node_modules/pkg/index.js';
        const appUrl = (id: string) => \`https://app-only.example.com/\${id}\`;
        console.log(appUrl('1'), libUrl('2'));
      `,
      '/virtual/node_modules/pkg/index.js': `export function libUrl(id) { return \`https://lib-kept.example.com/\${id}\`; }`,
    };

    const result = await build({
      logLevel: 'silent',
      build: {
        write: false,
        rolldownOptions: {
          input: '/virtual/entry.ts',
        },
      },
      plugins: [
        virtualFsPlugin(files),
        gas({
          minify: { useTerserMinify: false },
          url: { excludes: [/node_modules/] },
        }),
      ],
    });

    const outputs = getOutputs(result);
    const jsChunk = outputs.find((item) => item.type === 'chunk');
    if (jsChunk == null || jsChunk.type !== 'chunk') {
      throw new Error('Expected JS output chunk');
    }

    expect(jsChunk.code).not.toContain('https://app-only.example.com/');
    expect(jsChunk.code).toContain('https://lib-kept.example.com/');
  });

  it('Terser 有効時でもカスタム urlPattern が静的テンプレートリテラルに適用されること', async () => {
    const files: VirtualFiles = {
      '/virtual/entry.ts': `
        const token = \`token=custom-secret\`;
        const normal = "token=custom-secret";
        console.log(token, normal);
      `,
    };

    const result = await build({
      logLevel: 'silent',
      build: {
        write: false,
        rolldownOptions: {
          input: '/virtual/entry.ts',
        },
      },
      plugins: [
        virtualFsPlugin(files),
        gas({
          url: { urlPattern: /custom-secret/g },
        }),
      ],
    });

    const outputs = getOutputs(result);
    const jsChunk = outputs.find((item) => item.type === 'chunk');
    if (jsChunk == null || jsChunk.type !== 'chunk') {
      throw new Error('Expected JS output chunk');
    }

    expect(jsChunk.code).toContain('"token="');
    expect(jsChunk.code).toContain('"token=custom-secret"');
  });

  it.each([true, false])(
    '非冪等な関数型 urlPattern が動的テンプレートへ二重適用されないこと (useTerserMinify=%s)',
    async (useTerserMinify) => {
      const files: VirtualFiles = {
        '/virtual/entry.ts': `
          export function format(x: string) {
            return \`value=\${x}\`;
          }
          console.log(format('42'));
        `,
      };

      const result = await build({
        logLevel: 'silent',
        build: {
          write: false,
          rolldownOptions: {
            input: '/virtual/entry.ts',
          },
        },
        plugins: [
          virtualFsPlugin(files),
          gas({
            minify: { useTerserMinify },
            url: { urlPattern: (s) => (s.length > 0 ? `PREFIX:${s}` : s) },
          }),
        ],
      });

      const outputs = getOutputs(result);
      const jsChunk = outputs.find((item) => item.type === 'chunk');
      if (jsChunk == null || jsChunk.type !== 'chunk') {
        throw new Error('Expected JS output chunk');
      }

      expect(jsChunk.code).toContain('PREFIX:value=');
      expect(jsChunk.code).not.toContain('PREFIX:PREFIX:');
    },
  );

  it('build.sourcemap 有効時に Terser 定数畳み込み後の URL 削除差分が外部 .map および inline map へ合成されること', async () => {
    const files: VirtualFiles = {
      '/virtual/entry.ts': `
        const BASE_URL = 'https://folded.example.com';
        export function run(code: number) {
          const folded = \`\${BASE_URL}/api/\${code}\`;
          const marker = 'AFTER_MARKER';
          console.log(folded, marker);
        }
        run(1);
      `,
    };

    // 外部 .map (sourcemap: true)
    const extResult = await build({
      logLevel: 'silent',
      build: {
        write: false,
        sourcemap: true,
        rolldownOptions: {
          input: '/virtual/entry.ts',
        },
      },
      plugins: [virtualFsPlugin(files), gas()],
    });
    const extOutputs = getOutputs(extResult);
    const extChunk = extOutputs.find((item) => item.type === 'chunk');
    const mapAsset = extOutputs.find(
      (item) => item.type === 'asset' && item.fileName.endsWith('.map'),
    );
    expect(extChunk).toBeDefined();
    expect(mapAsset).toBeDefined();
    if (
      extChunk == null ||
      extChunk.type !== 'chunk' ||
      mapAsset == null ||
      mapAsset.type !== 'asset'
    ) {
      throw new Error('Expected JS chunk and .map asset');
    }

    expect(extChunk.code).not.toContain('https://folded.example.com');
    const parsedMap = JSON.parse(String(mapAsset.source)) as {
      version: number;
      mappings: string;
      sources: string[];
    };
    expect(parsedMap.version).toBe(3);
    expect(parsedMap.mappings.length).toBeGreaterThan(0);
    // 合成済みソースマップの列オフセットが削除後の 'AFTER_MARKER' 位置に正確に対応していること
    expect(extChunk.map?.mappings).toBe(parsedMap.mappings);
    const decodeFirstLineColumns = (mappings: string): number[] => {
      const alphabet =
        'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
      const firstLine = mappings.split(';')[0] ?? '';
      const cols: number[] = [];
      let col = 0;
      for (const seg of firstLine.split(',')) {
        if (seg.length === 0) continue;
        let result = 0;
        let shift = 0;
        for (let i = 0; i < seg.length; i++) {
          const digit = alphabet.indexOf(seg[i]);
          result |= (digit & 31) << shift;
          shift += 5;
          if ((digit & 32) === 0) break;
        }
        const delta = result & 1 ? -(result >> 1) : result >> 1;
        col += delta;
        cols.push(col);
      }
      return cols;
    };
    const firstCodeLine = extChunk.code.split('\n')[0] ?? '';
    const markerCol = firstCodeLine.indexOf('"AFTER_MARKER"');
    const mappedCols = decodeFirstLineColumns(parsedMap.mappings);
    expect(markerCol).toBeGreaterThan(-1);
    expect(mappedCols).toContain(markerCol);
    expect(Math.max(...mappedCols)).toBeLessThanOrEqual(firstCodeLine.length);

    // インラインソースマップ (sourcemap: 'inline')
    const inlineResult = await build({
      logLevel: 'silent',
      build: {
        write: false,
        sourcemap: 'inline',
        rolldownOptions: {
          input: '/virtual/entry.ts',
        },
      },
      plugins: [virtualFsPlugin(files), gas()],
    });
    const inlineOutputs = getOutputs(inlineResult);
    const inlineChunk = inlineOutputs.find((item) => item.type === 'chunk');
    if (inlineChunk == null || inlineChunk.type !== 'chunk') {
      throw new Error('Expected JS chunk');
    }
    expect(inlineChunk.code).not.toContain('https://folded.example.com');
    const match = inlineChunk.code.match(
      /\/\/# sourceMappingURL=data:application\/json;charset=utf-8;base64,([A-Za-z0-9+/=]+)/,
    );
    expect(match).not.toBeNull();
    const decodedInlineMap = JSON.parse(atob(match?.[1] ?? '')) as {
      version: number;
      mappings: string;
    };
    expect(decodedInlineMap.version).toBe(3);
    expect(decodedInlineMap.mappings).toBe(parsedMap.mappings);
  });
});
