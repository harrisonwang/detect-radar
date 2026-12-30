import {
  ACCESS_TYPES,
  ALL_USAGE_TYPES,
  EXIT_SIDE_TAGS,
  IP_ORIGIN_STATUSES,
  PUBLIC_USAGE_TYPES,
  USAGE_KIND,
} from './generated/apiContracts';
import type { AllCollectorResults } from './collectors/types';
import type {
  AccessType,
  ExitSideTag,
  IPASNDetail,
  IPBgpDetail,
  IPIntel,
  IPLookupResponse,
  IPOrigin,
  IPOriginStatus,
  IPPrivacyFlags,
  IPRegistrantDetail,
  PublicUsageType,
  ScanResponse,
  UsageType,
} from './types';

export interface NormalizedPrivacyFlags extends IPPrivacyFlags {
  is_vpn: boolean;
  is_proxy: boolean;
  is_residential_proxy: boolean;
  is_tor: boolean;
  is_tor_exit: boolean;
  is_relay: boolean;
  service: string;
}

export interface NormalizedRegistrant extends IPRegistrantDetail {
  name: string;
  domain: string;
  country: string;
  type: string;
  same_as_asn: boolean;
}

export interface NormalizedBgpDetail extends IPBgpDetail {
  v4_prefixes?: number;
  v6_prefixes?: number;
  customers?: number;
}

interface NormalizedASNDetail extends IPASNDetail {
  number: number;
  name: string;
  org: string;
  domain: string;
  country: string;
  rir: string;
  type: string;
  role: string;
  v4_prefixes?: number;
  v6_prefixes?: number;
  customers?: number;
}

export interface NormalizedIPIntel extends Omit<IPIntel, 'privacy' | 'registrant' | 'bgp'> {
  ip: string;
  country: string;
  country_name: string;
  city: string;
  region: string;
  postal: string;
  timezone: string;
  cidr: string;
  rir: string;
  asn: string;
  asn_domain: string;
  org: string;
  isp: string;
  usage_type: UsageType;
  usage_type_raw: string;
  access_type: AccessType;
  relay_provider: string;
  asn_type: string;
  asn_role: string;
  company_type: string;
  rdns: string;
  source: string;
  tier: string;
  detect_method: string;
  side_tags: ExitSideTag[];
  blacklist_hits: string[];
  blacklist_sources: string[];
  fraud_score: number;
  fraud_score_known: boolean;
  privacy: NormalizedPrivacyFlags;
  registrant?: NormalizedRegistrant;
  bgp?: NormalizedBgpDetail;
  is_vpn: boolean;
  is_proxy: boolean;
  is_residential_proxy: boolean;
  is_tor: boolean;
  is_tor_exit: boolean;
  is_relay: boolean;
  is_warp: boolean;
  is_cdn: boolean;
  is_hosting: boolean;
  is_mobile: boolean;
  is_anonymous: boolean;
}

export interface NormalizedIPLookupResponse extends Omit<IPLookupResponse, 'privacy' | 'registrant' | 'asn' | 'usage_type'> {
  ip: string;
  cidr: string;
  country: string;
  country_name: string;
  region: string;
  city: string;
  postal: string;
  timezone: string;
  isp: string;
  org: string;
  rdns: string;
  usage_type: PublicUsageType;
  access_type: AccessType;
  side_tags: ExitSideTag[];
  blacklist_hits: string[];
  reputation_unavailable: boolean;
  asn?: NormalizedASNDetail;
  registrant?: NormalizedRegistrant;
  privacy: NormalizedPrivacyFlags;
}

const VALID_USAGE_SET = new Set<string>(ALL_USAGE_TYPES);
const VALID_PUBLIC_USAGE_SET = new Set<string>(PUBLIC_USAGE_TYPES);
const VALID_ORIGIN_SET = new Set<string>(IP_ORIGIN_STATUSES);
const VALID_ACCESS_SET = new Set<string>(ACCESS_TYPES);
const VALID_SIDE_TAG_SET = new Set<string>(EXIT_SIDE_TAGS);

function normalizeSideTags(v: unknown): ExitSideTag[] {
  return strList(v)
    .map((t) => t.toLowerCase())
    .filter((t): t is ExitSideTag => VALID_SIDE_TAG_SET.has(t));
}

function trimStr(v: unknown): string {
  return typeof v === 'string' ? v.trim() : '';
}

function normalizeCountryCode(v: unknown): string {
  const s = trimStr(v);
  return /^[a-z]{2}$/i.test(s) ? s.toUpperCase() : s;
}

function strList(v: unknown): string[] {
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === 'string').map((x) => x.trim()).filter(Boolean)
    : [];
}

function finiteNum(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function posInt(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : undefined;
}

export function normalizeUsageType(raw: unknown): UsageType {
  const tok = trimStr(raw).toLowerCase();
  if (tok === 'datacenter') return USAGE_KIND.HOSTING;
  if (tok === 'satellite') return USAGE_KIND.RESIDENTIAL;
  if (tok === 'mobile') return USAGE_KIND.CELLULAR;
  if (tok === 'commercial') return USAGE_KIND.BUSINESS;
  return VALID_USAGE_SET.has(tok) ? (tok as UsageType) : USAGE_KIND.UNKNOWN;
}

function normalizePublicUsageType(raw: unknown): PublicUsageType {
  const usage = normalizeUsageType(raw);
  return VALID_PUBLIC_USAGE_SET.has(usage) ? (usage as PublicUsageType) : USAGE_KIND.UNKNOWN;
}

function normalizeAccessType(raw: unknown, usageHint?: unknown, isMobile?: boolean): AccessType {
  const tok = trimStr(raw).toLowerCase();
  if (tok !== 'unknown' && VALID_ACCESS_SET.has(tok)) return tok as AccessType;
  const uRaw = trimStr(usageHint).toLowerCase();
  if (uRaw === 'satellite') return 'satellite';
  if (uRaw === 'mobile' || uRaw === 'cellular' || isMobile === true) return 'mobile';
  return 'unknown';
}

function normalizeOrigin(origin?: IPOrigin): IPOrigin | undefined {
  if (!origin) return undefined;
  const status: IPOriginStatus = VALID_ORIGIN_SET.has(origin.status) ? origin.status : 'unknown';
  return {
    status,
    rir: trimStr(origin.rir) || undefined,
    registry_country: normalizeCountryCode(origin.registry_country) || undefined,
    geo_country: normalizeCountryCode(origin.geo_country) || undefined,
    asn_country: normalizeCountryCode(origin.asn_country) || undefined,
    cross_rir: origin.cross_rir === true ? true : undefined,
  };
}

function normalizePrivacy(p?: IPPrivacyFlags): NormalizedPrivacyFlags {
  return {
    is_vpn: p?.is_vpn === true,
    is_proxy: p?.is_proxy === true,
    is_residential_proxy: p?.is_residential_proxy === true,
    is_tor: p?.is_tor === true,
    is_tor_exit: p?.is_tor_exit === true,
    is_relay: p?.is_relay === true,
    service: trimStr(p?.service),
  };
}

function normalizeRegistrant(r?: IPRegistrantDetail): NormalizedRegistrant | undefined {
  const name = trimStr(r?.name);
  if (!name) return undefined;
  return {
    name,
    domain: trimStr(r?.domain),
    country: normalizeCountryCode(r?.country),
    type: trimStr(r?.type).toLowerCase(),
    same_as_asn: r?.same_as_asn === true,
  };
}

function normalizeBgp(primary?: IPBgpDetail, fallback?: IPASNDetail): NormalizedBgpDetail | undefined {
  const v4 = posInt(primary?.v4_prefixes) ?? posInt(fallback?.v4_prefixes);
  const v6 = posInt(primary?.v6_prefixes) ?? posInt(fallback?.v6_prefixes);
  const customers = posInt(primary?.customers) ?? posInt(fallback?.customers);
  if (!v4 && !v6) return undefined;
  return { v4_prefixes: v4, v6_prefixes: v6, customers };
}

function normalizeASNDetail(a?: IPASNDetail): NormalizedASNDetail | undefined {
  if (!a) return undefined;
  const num = posInt(a.number) ?? 0;
  return {
    ...a,
    number: num,
    name: trimStr(a.name || a.as_name),
    org: trimStr(a.org || a.org_name),
    domain: trimStr(a.domain),
    country: normalizeCountryCode(a.country),
    rir: trimStr(a.rir),
    type: trimStr(a.type).toLowerCase(),
    role: trimStr(a.role).toLowerCase(),
    v4_prefixes: posInt(a.v4_prefixes),
    v6_prefixes: posInt(a.v6_prefixes),
    customers: posInt(a.customers),
  };
}

export function normalizeIPIntel(raw: IPIntel): NormalizedIPIntel {
  const rec = raw as Omit<IPIntel, 'asn'> & { asn?: string | number | IPASNDetail };
  const rawAsn = rec.asn;
  let asn = '';
  let asnObj: IPASNDetail | undefined;
  if (typeof rawAsn === 'string') asn = rawAsn.trim();
  else if (typeof rawAsn === 'number' && rawAsn > 0) asn = `AS${rawAsn}`;
  else if (rawAsn !== null && typeof rawAsn === 'object' && !Array.isArray(rawAsn)) {
    asnObj = rawAsn;
    if (typeof rawAsn.number === 'number' && rawAsn.number > 0) asn = `AS${rawAsn.number}`;
  }
  const usageRaw = trimStr(raw.usage_type_raw);
  const isMobile = raw.is_mobile === true;
  const privacy = normalizePrivacy(raw.privacy);
  return {
    ...raw,
    ip: trimStr(raw.ip),
    country: normalizeCountryCode(raw.country),
    country_name: trimStr(raw.country_name),
    city: trimStr(raw.city),
    region: trimStr(raw.region),
    postal: trimStr(raw.postal),
    timezone: trimStr(raw.timezone),
    latitude: finiteNum(raw.latitude),
    longitude: finiteNum(raw.longitude),
    cidr: trimStr(raw.cidr),
    rir: trimStr(raw.rir) || trimStr(asnObj?.rir),
    asn,
    asn_domain: trimStr(raw.asn_domain) || trimStr(asnObj?.domain),
    org: trimStr(raw.org),
    isp: trimStr(raw.isp),
    usage_type: normalizeUsageType(raw.usage_type),
    usage_type_raw: usageRaw,
    access_type: normalizeAccessType(raw.access_type, usageRaw || raw.usage_type, isMobile),
    relay_provider: trimStr(raw.relay_provider) || privacy.service,
    asn_type: trimStr(raw.asn_type) || trimStr(asnObj?.type),
    asn_role: trimStr(raw.asn_role) || trimStr(asnObj?.role),
    company_type: trimStr(raw.company_type),
    rdns: trimStr(raw.hostname) || trimStr(raw.rdns),
    source: trimStr(raw.source),
    tier: trimStr(raw.tier),
    detect_method: trimStr(raw.detect_method),
    side_tags: normalizeSideTags(raw.side_tags),
    blacklist_hits: strList(raw.blacklist_hits),
    blacklist_sources: strList(raw.blacklist_sources),
    fraud_score: finiteNum(raw.fraud_score) ?? 0,
    fraud_score_known: raw.fraud_score_known === true,
    human_ratio: finiteNum(raw.human_ratio),
    ip_origin: normalizeOrigin(raw.ip_origin),
    privacy,
    registrant: normalizeRegistrant(raw.registrant),
    bgp: normalizeBgp(raw.bgp, asnObj),
    is_vpn: raw.is_vpn === true,
    is_proxy: raw.is_proxy === true,
    is_residential_proxy: raw.is_residential_proxy === true,
    is_tor: raw.is_tor === true,
    is_tor_exit: raw.is_tor_exit === true,
    is_relay: raw.is_relay === true,
    is_warp: raw.is_warp === true,
    is_cdn: raw.is_cdn === true,
    is_hosting: raw.is_hosting === true,
    is_mobile: isMobile,
    is_anonymous: raw.is_anonymous === true,
  };
}

export function normalizeIPLookupResponse(raw: IPLookupResponse): NormalizedIPLookupResponse {
  return {
    ...raw,
    ip: trimStr(raw.ip),
    cidr: trimStr(raw.cidr),
    country: normalizeCountryCode(raw.country),
    country_name: trimStr(raw.country_name),
    region: trimStr(raw.region),
    city: trimStr(raw.city),
    postal: trimStr(raw.postal),
    timezone: trimStr(raw.timezone),
    latitude: finiteNum(raw.latitude),
    longitude: finiteNum(raw.longitude),
    isp: trimStr(raw.isp),
    org: trimStr(raw.org),
    rdns: trimStr(raw.rdns),
    usage_type: normalizePublicUsageType(raw.usage_type),
    access_type: normalizeAccessType(raw.access_type, raw.usage_type),
    side_tags: normalizeSideTags(raw.side_tags),
    blacklist_hits: strList(raw.blacklist_hits),
    reputation_unavailable: raw.reputation_unavailable === true,
    human_ratio: finiteNum(raw.human_ratio) ?? null,
    ip_origin: normalizeOrigin(raw.ip_origin),
    asn: normalizeASNDetail(raw.asn),
    registrant: normalizeRegistrant(raw.registrant),
    privacy: normalizePrivacy(raw.privacy),
  };
}

export function normalizeScanResponse(raw: ScanResponse): ScanResponse {
  const intel = raw.server_data.ip_intel ? normalizeIPIntel(raw.server_data.ip_intel) : undefined;
  return {
    ...raw,
    server_data: {
      ...raw.server_data,
      ip_intel: intel,
    },
    analysis: {
      ...raw.analysis,
      identity: {
        ...raw.analysis.identity,
        blacklist_hits: strList(raw.analysis.identity.blacklist_hits),
      },
      consistency: {
        ...raw.analysis.consistency,
        language: {
          ...raw.analysis.consistency.language,
          expected: strList(raw.analysis.consistency.language.expected),
        },
      },
      automation: {
        ...raw.analysis.automation,
        hooked_methods: strList(raw.analysis.automation.hooked_methods),
        automation_traces: strList(raw.analysis.automation.automation_traces),
      },
    },
  };
}

export function emptyNormalizedIPIntel(): NormalizedIPIntel {
  return normalizeIPIntel({ ip: '', usage_type: 'unknown', source: '', tier: '', detect_method: '', fraud_score: 0, country: '', asn: '' });
}

export interface NormalizedReportCollectors {
  dnsPublicProviders: string[];
  webrtcPublicIps: string[];
  webrtcLocalIps: string[];
  ipv4Address: string;
  ipv6Address: string;
  v4Exit: NonNullable<NonNullable<AllCollectorResults['leaks']['ipv6']>['data']>['v4_exit'] | null;
  v6Exit: NonNullable<NonNullable<AllCollectorResults['leaks']['ipv6']>['data']>['v6_exit'] | null;
  leakedCarrier: string;
  hardware: { cores: number | '?'; memory: number | '?'; touchPoints: number } | null;
}

export function normalizeReportCollectors(c?: AllCollectorResults): NormalizedReportCollectors {
  const nav = c?.environment?.navigator?.data;
  const rtc = c?.leaks?.webrtc?.data;
  const v6 = c?.leaks?.ipv6?.data;
  return {
    dnsPublicProviders: strList(c?.leaks?.dns?.data?.public_providers),
    webrtcPublicIps: strList(rtc?.public_ips),
    webrtcLocalIps: strList(rtc?.local_ips),
    ipv4Address: trimStr(v6?.ipv4_address),
    ipv6Address: trimStr(v6?.ipv6_address),
    v4Exit: v6?.v4_exit ?? null,
    v6Exit: v6?.v6_exit ?? null,
    leakedCarrier: trimStr(v6?.leaked_carrier),
    hardware: nav
      ? {
          cores: finiteNum(nav.hardwareConcurrency) ?? '?',
          memory: finiteNum(nav.deviceMemory) ?? '?',
          touchPoints: finiteNum(nav.maxTouchPoints) ?? 0,
        }
      : null,
  };
}
