import { getLocaleConfig, getMessages, type Locale } from '../i18n';
import { resolveUsageKind } from './dnsPresentation';
import { USAGE_KIND, type CompareEndpoint } from './types';

export function formatCompareLocation(ep: CompareEndpoint | null | undefined, locale: Locale): string {
  const common = getMessages(locale).common;
  if (!ep) return common.unavailable;
  if (ep.usage_type === USAGE_KIND.PRIVATE || ep.country === 'LOCAL') {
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
  if (!ep) return common.usageType.unknown;
  if (ep.usage_type === USAGE_KIND.PRIVATE) return common.privateShort;
  return common.usageType[resolveUsageKind(ep)];
}
