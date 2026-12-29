import type { PluginOption } from 'vite';
import {
  type Options as EnforceTerserOptions,
  enforceTerser,
  type TerserOptions,
} from './modules/enforceTerser';
import {
  type Options as ReplaceParticularExpressionOptions,
  type ReplaceRule,
  replaceParticularExpression,
} from './modules/replaceParticularExpression';

export type {
  EnforceTerserOptions,
  ReplaceParticularExpressionOptions,
  ReplaceRule,
  TerserOptions,
};

export type Options = {
  minify?: EnforceTerserOptions;
  replace?: ReplaceParticularExpressionOptions;
};

export const gas = ({ minify, replace }: Options = {}): PluginOption => {
  return [enforceTerser(minify), replaceParticularExpression(replace)];
};
