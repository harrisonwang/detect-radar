import { DEFAULT_LOCALE, getMessages, type Locale } from '../i18n';

export interface FAQItem {
  readonly question: string;
  readonly answer: string;
}

export function getAboutFaqs(locale: Locale = DEFAULT_LOCALE): readonly FAQItem[] {
  return getMessages(locale).seo.homeFaqs;
}
