import type { Messages } from '../zh';
import { enCommon } from './common';
import { enHome } from './home';
import { enTools } from './tools';
import { enSplit } from './split';
import { enPages } from './pages';

export const en = {
  ...enCommon,
  ...enHome,
  ...enTools,
  ...enSplit,
  ...enPages,
} satisfies Messages;
