import type { Messages } from '../zh';
import { deCommon } from './common';
import { deHome } from './home';
import { deTools } from './tools';
import { deSplit } from './split';
import { dePages } from './pages';

export const de = {
  ...deCommon,
  ...deHome,
  ...deTools,
  ...deSplit,
  ...dePages,
} satisfies Messages;
