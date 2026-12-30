import { DEFAULT_LOCALE, getLocaleConfig, isChineseLocale, type Locale } from './registry';
import { getMessages } from './catalog';

const CN_NUM = ['零', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二', '十三'];

export function countryName(code: string, locale: Locale = DEFAULT_LOCALE): string {
  const upper = (code || '').trim().toUpperCase();
  if (!upper) return getMessages(locale).common.regionUnknown;
  if (isChineseLocale(locale)) {
    if (upper === 'HK') return '中国香港';
    if (upper === 'MO') return '中国澳门';
    if (upper === 'TW') return '中国台湾';
  }
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(upper) || upper;
  } catch {
    return upper;
  }
}

export function languageName(code: string, locale: Locale = DEFAULT_LOCALE): string {
  const raw = (code || '').trim();
  if (!raw) return getMessages(locale).common.unknown;
  const lower = raw.toLowerCase();
  if (isChineseLocale(locale)) {
    if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh-sg' || lower === 'zh-hans') return '简体中文';
    if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo' || lower === 'zh-hant') return '繁体中文';
  }
  try {
    const dn = new Intl.DisplayNames([locale], { type: 'language' });
    const parts = lower.split('-');
    const primaryRegion: Record<string, string> = {
      ja: 'jp',
      ko: 'kr',
      fr: 'fr',
      de: 'de',
      it: 'it',
      ru: 'ru',
      th: 'th',
      vi: 'vn',
      id: 'id',
      nl: 'nl',
      pl: 'pl',
      tr: 'tr',
    };
    if (parts.length === 2 && primaryRegion[parts[0]] === parts[1]) {
      return dn.of(parts[0]) || raw;
    }
    return dn.of(raw) || dn.of(parts[0]) || raw;
  } catch {
    return raw;
  }
}

function offsetToZone(mins: number, locale: Locale): string {
  const cfg = getLocaleConfig(locale);
  if (mins === 0) return getMessages(locale).common.utcZone;
  const abs = Math.abs(mins);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  if (!cfg.usesChineseTimezoneNames) {
    const sign = mins > 0 ? '+' : '-';
    return m === 0 ? `UTC${sign}${h}` : `UTC${sign}${h}:${String(m).padStart(2, '0')}`;
  }
  const hz = CN_NUM[h] ?? String(h);
  const dir = mins > 0 ? '东' : '西';
  return m === 0 ? `${dir}${hz}区` : `${dir}${hz}区${m}分`;
}

export function formatTimezoneZone(tz: string, locale: Locale = DEFAULT_LOCALE): string {
  const common = getMessages(locale).common;
  if (!tz || tz === 'unknown' || tz === '-') return common.unknown;
  if (tz === 'UTC' || tz === 'GMT' || tz === 'Z') return common.utcZone;
  const m = tz.match(/^([+-])(\d{2}):?(\d{2})$/);
  if (m) {
    const mins = (parseInt(m[2], 10) * 60 + parseInt(m[3], 10)) * (m[1] === '-' ? -1 : 1);
    return offsetToZone(mins, locale);
  }
  try {
    const name =
      new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        timeZoneName: 'longOffset',
      })
        .formatToParts(new Date())
        .find((p) => p.type === 'timeZoneName')?.value || '';
    const mm = name.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
    if (mm) {
      const mins =
        (parseInt(mm[2], 10) * 60 + parseInt(mm[3] || '0', 10)) * (mm[1] === '-' ? -1 : 1);
      return offsetToZone(mins, locale);
    }
    if (name === 'GMT') return offsetToZone(0, locale);
  } catch {
    /* code-guard: allow-empty-catch -- Intl rejects unknown IANA timezone, return raw string */
  }
  return tz;
}

export function joinList(items: string[], locale: Locale = DEFAULT_LOCALE): string {
  return items.filter(Boolean).join(getLocaleConfig(locale).listSeparator);
}

export function joinConjunction(items: string[], locale: Locale = DEFAULT_LOCALE): string {
  const list = items.filter(Boolean);
  if (list.length <= 1) return list[0] ?? '';
  if (isChineseLocale(locale)) {
    const last = list[list.length - 1];
    const head = list.slice(0, -1).join('、');
    const leadSpace = /[A-Za-z0-9]$/.test(head) ? ' ' : '';
    const trailSpace = /^[A-Za-z0-9]/.test(last) ? ' ' : '';
    return `${head}${leadSpace}与${trailSpace}${last}`;
  }
  if (locale === 'ja') return list.join('・');
  if (locale === 'de') {
    return list.length === 2
      ? `${list[0]} und ${list[1]}`
      : `${list.slice(0, -1).join(', ')} und ${list[list.length - 1]}`;
  }
  return list.length === 2
    ? `${list[0]} and ${list[1]}`
    : `${list.slice(0, -1).join(', ')}, and ${list[list.length - 1]}`;
}
