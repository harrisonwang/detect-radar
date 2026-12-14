import {
  DEFAULT_LOCALE,
  LOCALE_CONFIGS,
  SUPPORTED_LOCALES,
  X_DEFAULT_LOCALE,
  getLocaleConfig,
  normalizeLocale,
  type Locale,
} from './registry';

export interface AlternateLink {
  hreflang: string;
  href: string;
}

const PREFIXED_CONFIGS = SUPPORTED_LOCALES.map((code) => LOCALE_CONFIGS[code])
  .filter((cfg) => cfg.pathPrefix !== '')
  .sort((a, b) => b.pathPrefix.length - a.pathPrefix.length);

export function stripLocalePrefix(pathname: string): string {
  let cleaned = pathname || '/';
  for (const cfg of PREFIXED_CONFIGS) {
    const prefix = cfg.pathPrefix;
    if (cleaned === prefix || cleaned.startsWith(`${prefix}/`)) {
      cleaned = cleaned.slice(prefix.length) || '/';
      break;
    }
  }
  return cleaned.startsWith('/') ? cleaned : `/${cleaned}`;
}

export function localePath(path: string, locale: Locale): string {
  const prefix = getLocaleConfig(locale).pathPrefix;
  if (!path) return prefix ? `${prefix}/` : '/';
  if (/^https?:\/\//i.test(path) || path.startsWith('mailto:')) return path;

  const hashIdx = path.indexOf('#');
  const queryIdx = path.indexOf('?');
  const splitIdx =
    hashIdx === -1 ? queryIdx : queryIdx === -1 ? hashIdx : Math.min(hashIdx, queryIdx);
  const rawBase = splitIdx === -1 ? path : path.slice(0, splitIdx);
  const suffix = splitIdx === -1 ? '' : path.slice(splitIdx);

  let base = stripLocalePrefix(rawBase);
  if (base !== '/' && !base.endsWith('/') && !/\.[a-z0-9]+$/i.test(base)) {
    base = `${base}/`;
  }
  if (prefix) {
    return base === '/' ? `${prefix}/${suffix}` : `${prefix}${base}${suffix}`;
  }
  return `${base}${suffix}`;
}

export function switchLocalePath(pathname: string, targetLocale: Locale): string {
  return localePath(stripLocalePrefix(pathname), targetLocale);
}

export function getAlternates(canonicalPath: string): AlternateLink[] {
  const base = stripLocalePrefix(canonicalPath);
  const links: AlternateLink[] = SUPPORTED_LOCALES.map((code) => ({
    hreflang: LOCALE_CONFIGS[code].hreflang,
    href: localePath(base, code),
  }));
  links.push({
    hreflang: 'x-default',
    href: localePath(base, X_DEFAULT_LOCALE),
  });
  return links;
}

export function detectClientLocale(): Locale {
  if (typeof document !== 'undefined') {
    const matched = normalizeLocale(document.documentElement.lang);
    if (matched) return matched;
  }
  if (typeof window !== 'undefined') {
    const p = window.location.pathname;
    for (const cfg of PREFIXED_CONFIGS) {
      if (p === cfg.pathPrefix || p.startsWith(`${cfg.pathPrefix}/`)) {
        return cfg.code;
      }
    }
  }
  return DEFAULT_LOCALE;
}
