import type { PluginOption } from 'vite';
import {
  type Options as EnforceTerserOptions,
  enforceTerser,
} from './modules/enforceTerser';
import {
  type Options as ReplaceParticularExpressionOptions,
  type ReplaceRule,
  replaceParticularExpression,
} from './modules/replaceParticularExpression';
import {
  type Options as StripUrlsOptions,
  stripUrlsInTemplates,
} from './modules/stripUrlsInTemplates';

export type {
  EnforceTerserOptions,
  ReplaceParticularExpressionOptions,
  ReplaceRule,
  StripUrlsOptions,
};

export type Options = {
  minify?: EnforceTerserOptions;
  url?: StripUrlsOptions;
  replace?: ReplaceParticularExpressionOptions;
};

export const gas = ({ minify, url, replace }: Options = {}): PluginOption => {
  const stripPlugins = stripUrlsInTemplates(url);
  return [
    enforceTerser(minify),
    ...(Array.isArray(stripPlugins) ? stripPlugins : [stripPlugins]),
    replaceParticularExpression(replace),
  ];
};
