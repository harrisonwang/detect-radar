import { zhCommon } from './common';
import { zhHome } from './home';
import { zhTools } from './tools';
import { zhSplit } from './split';
import { zhPages } from './pages';

export const zh = {
  ...zhCommon,
  ...zhHome,
  ...zhTools,
  ...zhSplit,
  ...zhPages,
};

type Widen<T> = T extends (...args: infer A) => infer R
  ? (...args: A) => Widen<R>
  : T extends readonly (infer U)[]
    ? readonly Widen<U>[]
    : T extends object
      ? { readonly [K in keyof T]: Widen<T[K]> }
      : T extends string
        ? string
        : T;

export type Messages = Widen<typeof zh>;
