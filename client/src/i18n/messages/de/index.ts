import type { Messages } from '../zh';
import { deCommon } from './common';
import { deHome } from './home';
import { deTools } from './tools';
import { dePages } from './pages';

export const de = {
  ...deCommon,
  ...deHome,
  ...deTools,
  ...dePages,
} satisfies Messages;
