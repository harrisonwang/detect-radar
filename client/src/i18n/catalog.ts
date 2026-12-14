import { DEFAULT_LOCALE, type Locale } from './registry';
import { zh, type Messages } from './messages/zh';
import { en } from './messages/en';
import { de } from './messages/de';
import { ja } from './messages/ja';

export type { Messages };

const MESSAGE_BUNDLES: Record<Locale, Messages> = {
  'zh-CN': zh,
  en,
  de,
  ja,
};

export function getMessages(locale: Locale = DEFAULT_LOCALE): Messages {
  return MESSAGE_BUNDLES[locale] ?? MESSAGE_BUNDLES[DEFAULT_LOCALE];
}
