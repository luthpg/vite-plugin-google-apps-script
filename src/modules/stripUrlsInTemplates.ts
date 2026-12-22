import MagicString from 'magic-string';
import type { Plugin } from 'vite';
import { createFilter } from 'vite';

type UrlPattern = RegExp | ((s: string) => string);

export type Options = {
  includes?: Array<string | RegExp> | string | RegExp;
  excludes?: Array<string | RegExp> | string | RegExp;
  /**
   * Replace URL-like substrings with empty string.
   * - if RegExp: all matches are replaced with ''.
   * - If function: receives the original string and returns the sanitized string.
   */
  urlPattern?: UrlPattern;
};

type AstNode = {
  type: string;
  start?: number;
  end?: number;
  [key: string]: unknown;
};

type TemplateElementNode = AstNode & {
  type: 'TemplateElement';
  start: number;
  end: number;
  value: {
    raw: string;
    cooked: string | null;
  };
};

type TemplateLiteralNode = AstNode & {
  type: 'TemplateLiteral';
  quasis: TemplateElementNode[];
  expressions: AstNode[];
};

const DEFAULT_INCLUDES: RegExp[] = [/\.([cm]?js|[cm]?ts|jsx|tsx)$/];

const DEFAULT_URL_REGEX =
  /\b(?:https?:\/\/|ftp:\/\/|blob:|data:[^'")\s]+|\/\/)[\w/:%#$&?()~.=+\-{}]+/gi;

// Matches any raw source that could possibly produce a DEFAULT_URL_REGEX match
// (including escape sequences via backslash), while skipping plain `//` comments.
const DEFAULT_URL_PRECHECK_REGEX =
  /(?:https?:\/\/|ftp:\/\/|blob:|data:|\w\/\/|\\)/i;

const ROLLDOWN_INTERNAL_RE = /^\0rolldown\//;

function sanitizeString(input: string, pattern?: UrlPattern): string {
  if (pattern == null) {
    DEFAULT_URL_REGEX.lastIndex = 0;
    return input.replace(DEFAULT_URL_REGEX, '');
  }
  if (pattern instanceof RegExp) {
    pattern.lastIndex = 0;
    return input.replace(pattern, '');
  }
  return pattern(input);
}

function toTemplateRaw(cooked: string): string {
  return cooked
    .replace(/\\/g, '\\\\')
    .replace(/`/g, '\\`')
    .replace(/\$\{/g, '\\${')
    .replace(/\r/g, '\\r');
}

function toRegExpArray(
  pattern?: Array<string | RegExp> | string | RegExp,
): RegExp[] | undefined {
  if (pattern == null) return undefined;
  const list = Array.isArray(pattern) ? pattern : [pattern];
  return list.every((item): item is RegExp => item instanceof RegExp)
    ? list
    : undefined;
}

function stripUrlsFromCode(
  code: string,
  parse: (input: string) => unknown,
  urlPattern: UrlPattern | undefined,
  sourceFileName: string,
  includeMap = true,
): { code: string; map: ReturnType<MagicString['generateMap']> | null } | null {
  if (!code.includes('`')) return null;
  if (urlPattern == null && !DEFAULT_URL_PRECHECK_REGEX.test(code)) {
    return null;
  }

  let ast: AstNode;
  try {
    ast = parse(code) as AstNode;
  } catch {
    return null;
  }

  const s = new MagicString(code);
  let mutated = false;

  const walk = (node: AstNode, templateDepth: number): void => {
    if (node.type === 'TemplateLiteral') {
      const tpl = node as TemplateLiteralNode;
      for (const elem of tpl.quasis) {
        const cooked = elem.value.cooked ?? elem.value.raw;
        const sanitized = sanitizeString(String(cooked), urlPattern);
        if (sanitized !== cooked) {
          mutated = true;
          const raw = toTemplateRaw(sanitized);
          if (elem.start === elem.end) {
            s.appendLeft(elem.start, raw);
          } else {
            s.overwrite(elem.start, elem.end, raw);
          }
        }
      }
      for (const expr of tpl.expressions) {
        walk(expr, templateDepth + 1);
      }
      return;
    }

    if (
      templateDepth > 0 &&
      node.type === 'Literal' &&
      typeof node.value === 'string' &&
      typeof node.start === 'number' &&
      typeof node.end === 'number'
    ) {
      const original = node.value;
      const sanitized = sanitizeString(original, urlPattern);
      if (sanitized !== original) {
        mutated = true;
        s.overwrite(node.start, node.end, JSON.stringify(sanitized));
      }
      return;
    }

    for (const key of Object.keys(node)) {
      if (key === 'type' || key === 'start' || key === 'end' || key === 'loc') {
        continue;
      }
      const child = node[key];
      if (Array.isArray(child)) {
        for (const item of child) {
          if (item != null && typeof item === 'object' && 'type' in item) {
            walk(item as AstNode, templateDepth);
          }
        }
      } else if (
        child != null &&
        typeof child === 'object' &&
        'type' in child
      ) {
        walk(child as AstNode, templateDepth);
      }
    }
  };

  walk(ast, 0);

  if (!mutated) return null;

  return {
    code: s.toString(),
    map: includeMap
      ? s.generateMap({ hires: 'boundary', source: sourceFileName })
      : null,
  };
}

export function stripUrlsInTemplates(options: Options = {}): Plugin {
  const { includes, excludes, urlPattern } = options;

  if (includes == null && excludes == null) {
    return {
      name: 'vite:strip-urls-in-templates',
      apply: 'build',
      renderChunk: {
        filter: {
          code: '`',
        },
        handler(code, chunk) {
          return stripUrlsFromCode(
            code,
            (input) => this.parse(input),
            urlPattern,
            chunk.fileName,
          );
        },
      },
      generateBundle(_outputOptions, outputBundle) {
        for (const output of Object.values(outputBundle)) {
          if (output.type !== 'chunk') continue;
          const result = stripUrlsFromCode(
            output.code,
            (input) => this.parse(input),
            urlPattern,
            output.fileName,
            false,
          );
          if (result != null) {
            output.code = result.code;
          }
        }
      },
    };
  }

  const resolvedIncludes = includes ?? DEFAULT_INCLUDES;
  const fileFilter = createFilter(resolvedIncludes, excludes);

  const includeRegexes = toRegExpArray(resolvedIncludes);
  const excludeRegexes = toRegExpArray(excludes);
  const idFilter: { include?: RegExp[]; exclude?: RegExp[] } = {};
  if (includeRegexes != null) {
    idFilter.include = includeRegexes;
  }
  if (excludes == null) {
    idFilter.exclude = [ROLLDOWN_INTERNAL_RE];
  } else if (excludeRegexes != null) {
    idFilter.exclude = [...excludeRegexes, ROLLDOWN_INTERNAL_RE];
  }

  return {
    name: 'vite:strip-urls-in-templates',
    apply: 'build',
    transform: {
      filter: {
        ...(Object.keys(idFilter).length > 0 ? { id: idFilter } : {}),
        code: '`',
      },
      handler(code, id) {
        if (!fileFilter(id)) return null;
        return stripUrlsFromCode(
          code,
          (input) => this.parse(input),
          urlPattern,
          id,
        );
      },
    },
  };
}
