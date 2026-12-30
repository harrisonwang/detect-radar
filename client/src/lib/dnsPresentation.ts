import { countryName, getMessages, joinList, type Locale } from '../i18n';
import { detectGreaterChinaCode } from './geoRegion';
import { canonicalIP } from './ip';
import { USAGE_KIND, type DNSExit, type DNSVerdict, type IPIntel, type IPUsageKind } from './types';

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

function exitTypeLabel(type: DNSExit['type'], locale: Locale = 'zh-CN'): string {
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
  if (info.relay_provider === 'icloud_private_relay' || info.usage_type_raw === USAGE_KIND.RELAY) return USAGE_KIND.RELAY;
  if (
    info.is_hosting ||
    info.usage_type === USAGE_KIND.HOSTING ||
    info.usage_type_raw === USAGE_KIND.HOSTING
  ) {
    return USAGE_KIND.HOSTING;
  }
  if (info.access_type === USAGE_KIND.SATELLITE || info.usage_type_raw === USAGE_KIND.SATELLITE) return USAGE_KIND.SATELLITE;
  const tok = (info.usage_type_raw || info.usage_type || '').toLowerCase();
  switch (tok) {
    case USAGE_KIND.RESIDENTIAL: return USAGE_KIND.RESIDENTIAL;
    case USAGE_KIND.CELLULAR:
    case 'mobile': return USAGE_KIND.CELLULAR;
    case USAGE_KIND.BUSINESS: return USAGE_KIND.BUSINESS;
    case USAGE_KIND.EDUCATION: return USAGE_KIND.EDUCATION;
    case USAGE_KIND.GOVERNMENT: return USAGE_KIND.GOVERNMENT;
    case USAGE_KIND.TRAVELER: return USAGE_KIND.TRAVELER;
    case USAGE_KIND.ISP: return info.is_mobile ? USAGE_KIND.CELLULAR : USAGE_KIND.ISP;
  }
  if (info.is_mobile || info.access_type === 'mobile') return USAGE_KIND.CELLULAR;
  return USAGE_KIND.UNKNOWN;
}

export function exitUsageLabel(exit: DNSExit | null | undefined, locale: Locale = 'zh-CN'): string {
  if (!exit) return '';
  if (exit.usageKind && exit.usageKind !== USAGE_KIND.UNKNOWN) {
    return getMessages(locale).common.usageType[exit.usageKind];
  }
  return exitTypeLabel(dnsExitType(exit), locale);
}

function verdictNetworkLabel(verdict: DNSVerdict, locale: Locale): string | undefined {
  const names = verdict.networks ? verdict.networks.map((x) => dnsProvider(x)).filter(Boolean) : [];
  return names.length ? joinList(names, locale) : undefined;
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
    case 'mainland-carrier':
      return n.crossRegion(verdictNetworkLabel(verdict, locale));
    case 'proxy-isp-bypass':
      return n.proxyBypass(verdictNetworkLabel(verdict, locale), exitType);
    case 'ecs-cross-region-isp':
      return n.ecsCrossRegion(verdictNetworkLabel(verdict, locale));
    case 'ecs-proxy-isp-bypass':
      return n.ecsProxyBypass(verdictNetworkLabel(verdict, locale));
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
  if (!exit || !exit.country || networkType !== 'access' || !country) return false;
  const exitASN = exit.asn ? exit.asn.trim().toUpperCase() : '';
  const sampleASN = asn ? asn.trim().toUpperCase() : '';
  if (exitASN && sampleASN && exitASN === sampleASN) return false;
  if (country.toUpperCase() !== exit.country.toUpperCase()) return true;
  return exit.type === 'proxy' || exit.type === 'hosting';
}

export function isLiveResolverSuspect(
  exit: DNSExit | null | undefined,
  resolver: { country?: string; asn?: string; network_type?: string; ecs?: { country?: string; asn?: string; network_type?: string; suspect?: boolean } },
): boolean {
  const ecs = resolver.ecs;
  if (ecs && ecs.suspect) return true;
  if (ecs && isAccessExitConflict(exit, ecs.country, ecs.asn, ecs.network_type)) return true;
  return isAccessExitConflict(exit, resolver.country, resolver.asn, resolver.network_type);
}

function formatASN(raw: string | undefined): string | undefined {
  const s = raw ? raw.trim().toUpperCase() : '';
  if (!s) return undefined;
  const num = s.startsWith('AS') ? s.slice(2) : s;
  return /^\d+$/.test(num) ? `AS${num}` : s;
}

export function normalizeGeoBucket(info: Pick<IPIntel, 'country' | 'region' | 'country_name' | 'city'>): string {
  const code = info.country ? info.country.trim().toUpperCase() : '';
  if (code === 'CN') {
    return detectGreaterChinaCode(info.region, info.country_name, info.city);
  }
  return code;
}

const ACCESS_USAGE_TYPES = new Set<string>([
  USAGE_KIND.ISP, USAGE_KIND.RESIDENTIAL, USAGE_KIND.CELLULAR,
  USAGE_KIND.BUSINESS, USAGE_KIND.EDUCATION, USAGE_KIND.GOVERNMENT, USAGE_KIND.TRAVELER,
]);
const ACCESS_RAW_TYPES = new Set<string>([...ACCESS_USAGE_TYPES, 'mobile', USAGE_KIND.SATELLITE]);

export function browserExit(info: IPIntel): DNSExit {
  let type: DNSExit['type'];
  if (info.is_vpn || info.is_proxy || info.is_residential_proxy || info.is_tor || info.is_relay || info.is_anonymous) {
    type = 'proxy';
  } else if (info.is_mobile || info.usage_type === USAGE_KIND.CELLULAR) {
    type = info.is_hosting ? USAGE_KIND.HOSTING : 'access';
  } else if (info.is_hosting || info.usage_type_raw === USAGE_KIND.HOSTING || info.usage_type === USAGE_KIND.HOSTING) {
    type = USAGE_KIND.HOSTING;
  } else if (ACCESS_USAGE_TYPES.has(info.usage_type) || (info.usage_type_raw ? ACCESS_RAW_TYPES.has(info.usage_type_raw) : false)) {
    type = 'access';
  }
  const usageKind = resolveUsageKind(info);
  const isp = info.isp ? info.isp : '';
  const org = info.org ? info.org : '';
  return {
    ip: canonicalIP(info.ip),
    country: normalizeGeoBucket(info),
    network: dnsProvider(isp) || dnsProvider(org),
    asn: formatASN(info.asn),
    type,
    ...(usageKind !== USAGE_KIND.UNKNOWN ? { usageKind } : {}),
  };
}
