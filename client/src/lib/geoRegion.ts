import { getMessages, type Locale } from '../i18n';

export type GreaterChinaCode = 'CN' | 'HK' | 'MO' | 'TW';

export function detectGreaterChinaCode(...fields: (string | undefined)[]): GreaterChinaCode {
  const haystack = fields.filter(Boolean).join(' ');
  if (/香港|hong\s*kong/i.test(haystack)) return 'HK';
  if (/澳门|澳門|macau|macao/i.test(haystack)) return 'MO';
  if (/台湾|臺灣|taiwan/i.test(haystack)) return 'TW';
  return 'CN';
}

export function resolveCountryBucket(
  country?: string,
  ...geoFields: (string | undefined)[]
): string {
  const code = (country ?? '').trim().toUpperCase();
  if (!code || code === 'ZZ' || code === 'XX' || code === 'LOCAL') return '';
  if (code === 'CN') return detectGreaterChinaCode(...geoFields);
  return code;
}

export function greaterChinaRegionLabel(code: GreaterChinaCode, locale: Locale): string {
  const common = getMessages(locale).common;
  switch (code) {
    case 'HK':
      return common.hongKong;
    case 'MO':
      return common.macao;
    case 'TW':
      return common.taiwan;
    default:
      return common.mainlandChina;
  }
}
