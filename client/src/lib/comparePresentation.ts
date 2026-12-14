import { getLocaleConfig, getMessages, type Locale } from '../i18n';
import type { CompareEndpoint } from './types';

export function formatCompareLocation(ep: CompareEndpoint | null | undefined, locale: Locale): string {
  const common = getMessages(locale).common;
  if (!ep) return common.unavailable;
  if (ep.usage_type === 'private' || ep.country === 'LOCAL') {
    return common.privateNetwork;
  }
  const parts: string[] = [];
  const seen = new Set<string>();
  for (const raw of [ep.country_name, ep.region, ep.city]) {
    const part = (raw ?? '').trim();
    if (!part) continue;
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    parts.push(part);
  }
  const joined = parts.join(getLocaleConfig(locale).locationSeparator);
  if (joined) return joined;
  return (ep.country ?? '').trim() || common.unknownLocation;
}

export function formatCompareOperator(ep: CompareEndpoint | null | undefined, locale: Locale): string {
  if (!ep) return getMessages(locale).common.unknownNetwork;
  const op = (ep.isp || ep.org || '').trim();
  return op || getMessages(locale).common.unknownNetwork;
}

export function formatCompareUsageType(ep: CompareEndpoint | null | undefined, locale: Locale): string {
  const common = getMessages(locale).common;
  const u = common.usageType;
  if (!ep) return u.unknown;
  if (ep.usage_type === 'private') return common.privateShort;
  if (ep.is_hosting || ep.usage_type === 'hosting' || ep.usage_type_raw === 'hosting' || ep.usage_type_raw === 'datacenter') {
    return u.datacenter;
  }
  switch (ep.usage_type_raw) {
    case 'residential':
      return u.residential;
    case 'mobile':
      return u.mobile;
    case 'business':
      return u.business;
    case 'education':
      return u.education;
    case 'government':
      return u.government;
    case 'satellite':
      return u.satellite;
    case 'isp':
      return ep.is_mobile ? u.mobile : u.isp;
  }
  if (ep.is_mobile) return u.mobile;
  if (ep.usage_type === 'isp') return u.isp;
  return u.unknown;
}
