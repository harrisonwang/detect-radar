import { countryName, getMessages, joinList, type Locale } from '../i18n';
import { detectGreaterChinaCode } from './geoRegion';
import { canonicalIP } from './ip';
import type { DNSExit, DNSVerdict, IPIntel, IPUsageKind } from './types';

export const DNS_POLICY_VERSION = 3;

export function getDnsStatus(locale: Locale = 'zh-CN') {
  const s = getMessages(locale).dns.status;
  return {
    suspected: { title: s.suspected, color: 'var(--leak)', soft: 'var(--leak-soft)' },
    clear: { title: s.clear, color: 'var(--sig)', soft: 'var(--sig-soft)' },
    unknown: { title: s.unknown, color: 'var(--unknown)', soft: 'var(--unknown-soft)' },
    unobserved: { title: s.unobserved, color: 'var(--unknown)', soft: 'var(--unknown-soft)' },
  };
}

export function dnsRegion(code: string, locale: Locale = 'zh-CN'): string {
  const m = getMessages(locale);
  if (code === 'LOCAL') return m.common.localNetwork;
  return /^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'ZZ'
    ? countryName(code, locale)
    : m.common.unknownRegion;
}

export function dnsProvider(name: string): string {
  const label = name.trim();
  return /^(unknown|n\/a|-)$/i.test(label) ||
    /(?:\d{1,3}[.-]){3}\d{1,3}|[0-9a-f]*:[0-9a-f]*:/i.test(label) ? '' : label;
}

export function dnsExitType(exit: DNSExit): DNSExit['type'] {
  return exit.type;
}

export function exitTypeLabel(type: DNSExit['type'], locale: Locale = 'zh-CN'): string {
  const labels = getMessages(locale).common.exitType;
  switch (type) {
    case 'proxy': return labels.proxy;
    case 'hosting': return labels.hosting;
    case 'access': return labels.access;
    default: return '';
  }
}

export function resolveUsageKind(
  info: Pick<IPIntel, 'usage_type' | 'usage_type_raw' | 'access_type' | 'is_hosting' | 'is_mobile' | 'relay_provider'>,
): IPUsageKind {
  if (info.relay_provider === 'icloud_private_relay' || info.usage_type_raw === 'relay') {
    return 'relay';
  }
  if (
    info.is_hosting ||
    info.usage_type === 'hosting' ||
    info.usage_type_raw === 'hosting' ||
    info.usage_type_raw === 'datacenter'
  ) {
    return 'hosting';
  }
  if (info.access_type === 'satellite' || info.usage_type_raw === 'satellite') {
    return 'satellite';
  }
  const tok = (info.usage_type_raw || info.usage_type || '').toLowerCase();
  switch (tok) {
    case 'residential':
      return 'residential';
    case 'cellular':
    case 'mobile':
      return 'cellular';
    case 'business':
      return 'business';
    case 'education':
      return 'education';
    case 'government':
      return 'government';
    case 'traveler':
      return 'traveler';
    case 'isp':
      return info.is_mobile ? 'cellular' : 'isp';
  }
  if (info.is_mobile || info.access_type === 'mobile') return 'cellular';
  return 'unknown';
}

export function exitUsageLabel(exit: DNSExit | null | undefined, locale: Locale = 'zh-CN'): string {
  if (!exit) return '';
  if (exit.usageKind && exit.usageKind !== 'unknown') {
    return getMessages(locale).common.usageType[exit.usageKind];
  }
  return exitTypeLabel(dnsExitType(exit), locale);
}

export function dnsVerdictNote(
  verdict: DNSVerdict | undefined,
  tense: 'current' | 'previous' = 'current',
  locale: Locale = 'zh-CN',
  exitType?: DNSExit['type'],
): string {
  if (!verdict) return '';
  const cur = tense === 'current';
  const n = getMessages(locale).dns.verdictNote;
  switch (verdict.reason) {
    case 'cross-region-isp':
    case 'mainland-carrier': {
      const names = verdict.networks?.map((x) => dnsProvider(x)).filter(Boolean) ?? [];
      return n.crossRegion(names.length ? joinList(names, locale) : undefined);
    }
    case 'proxy-isp-bypass': {
      const names = verdict.networks?.map((x) => dnsProvider(x)).filter(Boolean) ?? [];
      return n.proxyBypass(names.length ? joinList(names, locale) : undefined, exitType);
    }
    case 'ecs-cross-region-isp': {
      const names = verdict.networks?.map((x) => dnsProvider(x)).filter(Boolean) ?? [];
      return n.ecsCrossRegion(names.length ? joinList(names, locale) : undefined);
    }
    case 'ecs-proxy-isp-bypass': {
      const names = verdict.networks?.map((x) => dnsProvider(x)).filter(Boolean) ?? [];
      return n.ecsProxyBypass(names.length ? joinList(names, locale) : undefined);
    }
    case 'same-isp-exit':
    case 'domestic-exit':
      return cur ? n.sameIspCurrent : n.sameIspPrevious;
    case 'public-or-hosting-only':
      return cur ? n.publicHostingCurrent : n.publicHostingPrevious;
    case 'no-leaked-isp':
    case 'no-mainland-carrier':
      return cur ? n.noLeakedCurrent : n.noLeakedPrevious;
    case 'missing-exit':
      return n.missingExit;
    case 'partial-samples':
      return n.partialSamples;
    case 'unclassified-resolver':
      return n.unclassified;
    case 'assessment-unavailable':
      return n.unavailable;
    default:
      return '';
  }
}

function isAccessExitConflict(
  exit: DNSExit | null | undefined,
  country?: string,
  asn?: string,
  networkType?: string,
): boolean {
  if (!exit?.country || networkType !== 'access' || !country) return false;
  const exitASN = (exit.asn ?? '').trim().toUpperCase();
  const sampleASN = (asn ?? '').trim().toUpperCase();
  if (exitASN && sampleASN && exitASN === sampleASN) return false;
  if (country.toUpperCase() !== exit.country.toUpperCase()) return true;
  return exit.type === 'proxy' || exit.type === 'hosting';
}

export function isLiveResolverSuspect(
  exit: DNSExit | null | undefined,
  resolver: { country?: string; asn?: string; network_type?: string; ecs?: { country?: string; asn?: string; network_type?: string; suspect?: boolean } },
): boolean {
  if (resolver.ecs?.suspect) return true;
  if (isAccessExitConflict(exit, resolver.ecs?.country, resolver.ecs?.asn, resolver.ecs?.network_type)) return true;
  return isAccessExitConflict(exit, resolver.country, resolver.asn, resolver.network_type);
}

function formatASN(raw: string | undefined): string | undefined {
  const s = (raw ?? '').trim().toUpperCase();
  if (!s) return undefined;
  const num = s.startsWith('AS') ? s.slice(2) : s;
  return /^\d+$/.test(num) ? `AS${num}` : s;
}

export function normalizeGeoBucket(info: Pick<IPIntel, 'country' | 'region' | 'country_name' | 'city'>): string {
  const code = (info.country ?? '').trim().toUpperCase();
  if (code === 'CN') {
    return detectGreaterChinaCode(info.region, info.country_name, info.city);
  }
  return code;
}

export function browserExit(info: IPIntel): DNSExit {
  let type: DNSExit['type'];
  if (
    info.is_vpn ||
    info.is_proxy ||
    info.is_residential_proxy ||
    info.is_tor ||
    info.is_relay ||
    info.is_anonymous
  ) {
    type = 'proxy';
  }
  else if (info.is_mobile || info.usage_type === 'cellular') type = info.is_hosting ? 'hosting' : 'access';
  else if (info.is_hosting || ['hosting', 'datacenter'].includes(info.usage_type_raw || info.usage_type)) type = 'hosting';
  else if (
    ['isp', 'residential', 'cellular', 'business', 'education', 'government', 'traveler'].includes(info.usage_type) ||
    ['residential', 'cellular', 'mobile', 'isp', 'business', 'education', 'government', 'satellite', 'traveler'].includes(info.usage_type_raw ?? '')
  ) type = 'access';
  const usageKind = resolveUsageKind(info);
  return {
    ip: canonicalIP(info.ip), country: normalizeGeoBucket(info),
    network: dnsProvider(info.isp ?? '') || dnsProvider(info.org ?? ''),
    asn: formatASN(info.asn), type,
    ...(usageKind !== 'unknown' ? { usageKind } : {}),
  };
}
