export const SUPPORTED_LOCALES = ['zh-CN', 'en'] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export interface LocaleConfig {
  readonly code: Locale;
  readonly pathPrefix: string;
  readonly apiLang: string;
  readonly hreflang: string;
  readonly htmlLang: string;
  readonly ogLocale: string;
  readonly listSeparator: string;
  readonly commaSeparator: string;
  readonly semicolonSeparator: string;
  readonly colonSeparator: string;
  readonly pipeSeparator: string;
  readonly locationSeparator: string;
  readonly parenOpen: string;
  readonly parenClose: string;
  readonly verdictNoteStyle: 'paren' | 'dash';
  readonly isChinese: boolean;
  readonly isWideLabels: boolean;
  readonly usesChineseTimezoneNames: boolean;
  readonly assetSuffix: string;
  readonly telemetrySuffix: string;
  readonly skillPath: string;
  readonly skillTitle: string;
  readonly llmsFullPath: string;
  readonly llmsFullTitle: string;
  readonly siteDisplay: string;
  readonly siteUrl: string;
  readonly cliCmd: string;
  readonly defaultOgImage: string;
  readonly brandTagline: string;
  readonly brandTitleSuffix: string;
  readonly brandAlternateNames: readonly string[];
  readonly searchFallback: string;
}

export const DEFAULT_LOCALE: Locale = 'zh-CN';
export const X_DEFAULT_LOCALE: Locale = 'en';

export const LOCALE_CONFIGS: Record<Locale, LocaleConfig> = {
  'zh-CN': {
    code: 'zh-CN',
    pathPrefix: '',
    apiLang: 'zh',
    hreflang: 'zh',
    htmlLang: 'zh-CN',
    ogLocale: 'zh_CN',
    listSeparator: '、',
    commaSeparator: '，',
    semicolonSeparator: '；',
    colonSeparator: '：',
    pipeSeparator: '｜',
    locationSeparator: ' · ',
    parenOpen: '（',
    parenClose: '）',
    verdictNoteStyle: 'paren',
    isChinese: true,
    isWideLabels: false,
    usesChineseTimezoneNames: true,
    assetSuffix: '',
    telemetrySuffix: 'ZH',
    skillPath: '/SKILL.md',
    skillTitle: 'AI Agent Skill (Chinese)',
    llmsFullPath: '/llms-full.txt',
    llmsFullTitle: 'LLM & Agent Documentation (Chinese)',
    siteDisplay: 'detectradar.com',
    siteUrl: 'https://detectradar.com/',
    cliCmd: 'curl -sL detectradar.com',
    defaultOgImage: '/og-default.png',
    brandTagline: '检测雷达',
    brandTitleSuffix: 'DetectRadar 检测雷达',
    brandAlternateNames: ['检测雷达', 'DetectRadar 检测雷达'],
    searchFallback: '搜「检测雷达 测IP」',
  },
  en: {
    code: 'en',
    pathPrefix: '/en',
    apiLang: 'en',
    hreflang: 'en',
    htmlLang: 'en',
    ogLocale: 'en_US',
    listSeparator: ', ',
    commaSeparator: ', ',
    semicolonSeparator: '; ',
    colonSeparator: ': ',
    pipeSeparator: ' | ',
    locationSeparator: ', ',
    parenOpen: ' (',
    parenClose: ')',
    verdictNoteStyle: 'dash',
    isChinese: false,
    isWideLabels: true,
    usesChineseTimezoneNames: false,
    assetSuffix: '-en',
    telemetrySuffix: 'EN',
    skillPath: '/en/SKILL.md',
    skillTitle: 'AI Agent Skill (English)',
    llmsFullPath: '/en/llms-full.txt',
    llmsFullTitle: 'LLM & Agent Documentation (English)',
    siteDisplay: 'detectradar.com/en/',
    siteUrl: 'https://detectradar.com/en/',
    cliCmd: 'curl -sL detectradar.com/en/',
    defaultOgImage: '/og-default-en.png',
    brandTagline: '',
    brandTitleSuffix: 'DetectRadar',
    brandAlternateNames: [],
    searchFallback: '',
  },
};

export function getLocaleConfig(locale: Locale = DEFAULT_LOCALE): LocaleConfig {
  return LOCALE_CONFIGS[locale] ?? LOCALE_CONFIGS[DEFAULT_LOCALE];
}

export function getAlternateLocale(locale: Locale = DEFAULT_LOCALE): Locale {
  const idx = SUPPORTED_LOCALES.indexOf(locale);
  return SUPPORTED_LOCALES[(idx + 1) % SUPPORTED_LOCALES.length] ?? DEFAULT_LOCALE;
}

export function ogImagePath(slug: string, locale: Locale = DEFAULT_LOCALE): string {
  return `/og-${slug}${getLocaleConfig(locale).assetSuffix}.png`;
}

export function formatParen(text: string, locale: Locale = DEFAULT_LOCALE): string {
  const cfg = getLocaleConfig(locale);
  return `${cfg.parenOpen}${text}${cfg.parenClose}`;
}

export function normalizeLocale(raw?: string | null): Locale | null {
  const s = (raw || '').trim().toLowerCase().replace(/_/g, '-');
  if (!s) return null;
  for (const code of SUPPORTED_LOCALES) {
    const cfg = LOCALE_CONFIGS[code];
    if (s === code.toLowerCase() || s === cfg.apiLang || s === cfg.hreflang) {
      return code;
    }
  }
  const base = s.split('-')[0];
  for (const code of SUPPORTED_LOCALES) {
    const cfg = LOCALE_CONFIGS[code];
    if (base === code.toLowerCase().split('-')[0] || base === cfg.apiLang) {
      return code;
    }
  }
  return null;
}

export function apiLang(locale: Locale): string {
  return getLocaleConfig(locale).apiLang;
}

export function isChineseLocale(locale: Locale): boolean {
  return getLocaleConfig(locale).isChinese;
}
