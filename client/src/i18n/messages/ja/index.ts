import type { Messages } from '../zh';
import { jaCommon } from './common';
import { jaHome } from './home';
import { jaTools } from './tools';
import { jaSplit } from './split';
import { jaPages } from './pages';

export const ja = {
  ...jaCommon,
  ...jaHome,
  ...jaTools,
  ...jaSplit,
  ...jaPages,
} satisfies Messages;
