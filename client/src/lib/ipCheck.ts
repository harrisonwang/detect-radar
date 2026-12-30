import { countryName, getLocaleConfig, getMessages, joinList, type Locale } from '../i18n';
import {
  normalizeIPIntel,
  normalizeIPLookupResponse,
  normalizeUsageType,
  type NormalizedBgpDetail,
  type NormalizedPrivacyFlags,
  type NormalizedRegistrant,
} from './apiNormalize';
import { isIPv6Address } from './ip';
import { formatRirLabel } from './ipCheckView';
import type { AccessType, IPIntel, IPLookupResponse, IPOrigin } from './types';

export {
  buildLedgerViewModel,
  buildReputationChecklist,
  extractIPFromInput,
  formatBgpFootprint,
  formatCheckedDate,
  formatCoordinates,
  formatLocalTime,
  formatRirLabel,
  type LedgerTone,
} from './ipCheckView';

export type IPCheckTone = 'clean' | 'neutral' | 'caution' | 'flagged';
type IPOriginKind = 'native' | 'broadcast' | 'leased' | 'anycast' | 'unknown';
export type IPSideTagKind = 'dual_isp' | 'single_isp' | 'warp' | 'icloud_relay' | 'cdn';
type IPEntityKind = 'isp' | 'hosting' | 'business' | 'education' | 'government' | 'unknown';
type IPRelayFlagKind = '' | 'warp' | 'icloud_relay' | 'cdn' | 'relay';
type IPASNRole = 'access' | 'hosting' | 'transit' | 'content' | 'enterprise' | 'mixed' | 'unknown';

interface IPAnonymityMatrix {
  proxy: boolean;
  residentialProxy?: boolean;
  vpn: boolean;
  tor: boolean;
  relay: IPRelayFlagKind;
}

type IPCheckUsageType =
  | 'residential' | 'hosting' | 'cellular' | 'business' | 'education'
  | 'government' | 'traveler' | 'isp' | 'transit' | 'unknown';

interface IPCheckNote {
  text: string;
  guidePath?: string;
  guideLabel?: string;
}

interface IPRegistrantInfo {
  name: string;
  domain?: string;
  country?: string;
  sameAsAsn?: boolean;
}

export interface IPBgpFootprint {
  v4Prefixes?: number;
  v6Prefixes?: number;
  customers?: number;
}

export interface IPCheckProfile {
  ip: string;
  ipVersion: 'IPv4' | 'IPv6';
  isSelf: boolean;
  checkedAt: number;
  country: string;
  location: string;
  timezone: string;
  latitude?: number;
  longitude?: number;
  postal?: string;
  asn: string;
  asnRole?: IPASNRole;
  asnDomain?: string;
  cidr?: string;
  rir?: string;
  registrant?: IPRegistrantInfo;
  bgp?: IPBgpFootprint;
  operator: string;
  orgName: string;
  rdns: string;
  usageType: IPCheckUsageType;
  accessType?: AccessType;
  sideTag?: IPSideTagKind;
  asnType: IPEntityKind;
  companyType: IPEntityKind;
  origin: IPOriginKind;
  registryCountry: string;
  geoCountry: string;
  blacklists: string[];
  reputationUnavailable?: boolean;
  isMobileCgnat?: boolean;
  proxyFlags: string[];
  anonymity: IPAnonymityMatrix;
  humanRatio: number | null;
  verdictTone: IPCheckTone;
  verdictTitle: string;
  notes: IPCheckNote[];
}

function pickConcreteUsage(raw: string): IPCheckUsageType | null {
  const u = normalizeUsageType(raw);
  return u !== 'unknown' && u !== 'private' && u !== 'isp' ? u : null;
}

function resolveIPCheckUsageType(opts: {
  usageType: string;
  usageTypeRaw?: string;
  accessType: AccessType;
  isHosting?: boolean;
  isMobile?: boolean;
  asnType?: string;
  asnRole?: string;
}): IPCheckUsageType {
  const usageTok = opts.usageType.toLowerCase();
  const rawTok = (opts.usageTypeRaw || '').toLowerCase();
  if (opts.isHosting || usageTok === 'hosting' || rawTok === 'hosting' || rawTok === 'datacenter') {
    return 'hosting';
  }
  const direct = pickConcreteUsage(usageTok) || pickConcreteUsage(rawTok);
  if (direct) return direct;
  if (rawTok === 'satellite' || opts.accessType === 'satellite') return 'residential';
  if (opts.accessType === 'mobile' || opts.isMobile) return 'cellular';
  if ((opts.asnRole || '').toLowerCase() === 'transit') return 'transit';
  if ((opts.asnType || '').toLowerCase() === 'isp' || usageTok === 'isp' || rawTok === 'isp') return 'isp';
  return 'unknown';
}

function normalizeEntityKind(raw: string): IPEntityKind {
  const norm = raw.trim().toLowerCase();
  if (norm === 'isp') return 'isp';
  if (norm === 'hosting' || norm === 'datacenter') return 'hosting';
  if (norm === 'business' || norm === 'commercial') return 'business';
  if (norm === 'education') return 'education';
  if (norm === 'government') return 'government';
  return 'unknown';
}

function defaultEntityFromUsage(usageType: IPCheckUsageType): IPEntityKind {
  if (usageType === 'residential' || usageType === 'isp' || usageType === 'cellular' || usageType === 'transit') return 'isp';
  if (usageType === 'hosting' || usageType === 'business' || usageType === 'education' || usageType === 'government') return usageType;
  return 'unknown';
}

function normalizeAsnRole(raw: string, usageType: IPCheckUsageType): IPASNRole {
  const norm = raw.trim().toLowerCase();
  if (norm === 'access') return 'access';
  if (norm === 'hosting' || norm === 'datacenter') return 'hosting';
  if (norm === 'transit') return 'transit';
  if (norm === 'content' || norm === 'cdn' || norm === 'cloud') return 'content';
  if (norm === 'enterprise' || norm === 'business') return 'enterprise';
  if (norm === 'mixed') return 'mixed';
  if (usageType === 'transit') return 'transit';
  if (usageType === 'hosting') return 'hosting';
  if (usageType === 'residential' || usageType === 'cellular' || usageType === 'isp') return 'access';
  if (usageType === 'business' || usageType === 'education' || usageType === 'government') return 'enterprise';
  return 'unknown';
}

function resolveOriginInfo(o: IPOrigin | undefined, country: string): {
  origin: IPOriginKind;
  registryCountry: string;
  geoCountry: string;
} {
  if (!o) return { origin: 'unknown', registryCountry: '', geoCountry: country.trim().toUpperCase() };
  const geoCountry = (o.geo_country || country).trim().toUpperCase();
  const registryCountry = (o.registry_country || '').trim().toUpperCase();
  let origin: IPOriginKind = 'unknown';
  if (o.status === 'native') origin = 'native';
  else if (o.status === 'leased') origin = 'leased';
  else if (o.status === 'broadcast' || o.status === 'cloud_region') origin = 'broadcast';
  else if (o.status === 'anycast') origin = 'anycast';
  return { origin, registryCountry, geoCountry };
}

function resolveAnonymityAndFlags(
  priv: NormalizedPrivacyFlags,
  serviceRaw: string,
  sideTag: IPSideTagKind | undefined,
  flags: { isWarp: boolean; isCdn: boolean; isRelay: boolean; isResProxy: boolean; isProxy: boolean; isVpn: boolean; isTor: boolean },
  locale: Locale,
): { anonymity: IPAnonymityMatrix; proxyFlags: string[] } {
  const m = getMessages(locale);
  const service = serviceRaw.trim().toLowerCase();
  const relayKind: IPRelayFlagKind =
    service === 'icloud_private_relay' || sideTag === 'icloud_relay'
      ? 'icloud_relay'
      : service === 'cloudflare_warp' || sideTag === 'warp' || flags.isWarp
        ? 'warp'
        : sideTag === 'cdn' || flags.isCdn
          ? 'cdn'
          : priv.is_relay || flags.isRelay
            ? 'relay'
            : '';
  const hasResProxy = priv.is_residential_proxy || flags.isResProxy;
  const hasProxy = priv.is_proxy || flags.isProxy;
  const hasVPN = priv.is_vpn || flags.isVpn;
  const hasTor = priv.is_tor || priv.is_tor_exit || flags.isTor;

  const proxyFlags: string[] = [];
  if (hasTor) proxyFlags.push(m.common.privacyFlags.tor);
  if (hasVPN) proxyFlags.push(m.common.privacyFlags.vpn);
  if (hasResProxy) proxyFlags.push(m.common.privacyFlags.residentialProxy);
  else if (hasProxy) proxyFlags.push(m.common.privacyFlags.proxy);

  return {
    anonymity: { proxy: hasProxy || hasResProxy, residentialProxy: hasResProxy, vpn: hasVPN, tor: hasTor, relay: relayKind },
    proxyFlags,
  };
}

function resolveSideTag(
  tagsList: string[],
  serviceRaw: string,
  extra?: { isWarp?: boolean; isCdn?: boolean; ispClass?: string; usageType?: IPCheckUsageType; asnType?: string; companyType?: string },
): IPSideTagKind | undefined {
  const tags = new Set(tagsList.map((t) => t.toLowerCase()));
  const service = serviceRaw.trim().toLowerCase();
  if (tags.has('icloud_private_relay') || service === 'icloud_private_relay') return 'icloud_relay';
  if (tags.has('warp') || service === 'cloudflare_warp' || (extra && extra.isWarp)) return 'warp';
  if (tags.has('cdn') || (extra && extra.isCdn)) return 'cdn';
  if (tags.has('dual_isp') || (extra && extra.ispClass === 'dual_isp')) return 'dual_isp';
  if (tags.has('single_isp') || (extra && extra.ispClass === 'single_isp')) return 'single_isp';
  if (extra && (extra.usageType === 'residential' || extra.usageType === 'isp' || extra.usageType === 'cellular')) {
    const a = (extra.asnType || '').toLowerCase();
    const c = (extra.companyType || '').toLowerCase();
    if (a === 'isp' && c === 'isp') return 'dual_isp';
    if ((a === 'isp') !== (c === 'isp') && a && c) return 'single_isp';
  }
  return undefined;
}

function normalizeHumanRatio(v: number | null | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v)
    ? Math.max(0, Math.min(100, Number(v.toFixed(1))))
    : null;
}

function toRegistrantInfo(reg: NormalizedRegistrant | undefined, orgName?: string): IPRegistrantInfo | undefined {
  if (!reg) return undefined;
  return {
    name: reg.name,
    domain: reg.domain || undefined,
    country: reg.country || undefined,
    sameAsAsn: reg.same_as_asn || Boolean(orgName && reg.name.toLowerCase() === orgName.toLowerCase()),
  };
}

function toBgpFootprint(bgp: NormalizedBgpDetail | undefined): IPBgpFootprint | undefined {
  if (!bgp || (!bgp.v4_prefixes && !bgp.v6_prefixes)) return undefined;
  return { v4Prefixes: bgp.v4_prefixes, v6Prefixes: bgp.v6_prefixes, customers: bgp.customers };
}

function buildNotes(
  origin: IPOriginKind,
  blacklists: string[],
  isMobileCgnat: boolean,
  usageType: IPCheckUsageType,
  proxyFlags: string[],
  locale: Locale,
): IPCheckNote[] {
  const ic = getMessages(locale).ipCheck;
  const notes: IPCheckNote[] = [];
  if (origin === 'leased') {
    notes.push({ text: ic.notes.leased, guidePath: '/guides/datacenter-vs-residential-ip/', guideLabel: ic.notes.guideDc });
  }
  if (blacklists.length > 0) {
    const blText = joinList(blacklists, locale);
    notes.push({
      text: isMobileCgnat ? ic.notes.blacklistMobile(blText) : ic.notes.blacklistHit(blText),
      guidePath: '/guides/dnsbl-ip-blacklist-check-explained/',
      guideLabel: ic.notes.guideBlacklist,
    });
    if (!isMobileCgnat && (usageType === 'residential' || usageType === 'isp')) {
      notes.push({ text: ic.notes.blacklistDynamicRes });
    }
  }
  if (proxyFlags.length > 0) {
    notes.push({ text: ic.notes.proxyFlag(joinList(proxyFlags, locale)), guidePath: '/guides/datacenter-vs-residential-ip/', guideLabel: ic.notes.guideDc });
  }
  return notes;
}

function buildVerdict(
  opts: { origin: IPOriginKind; isMobileCgnat: boolean; proxyFlags: string[]; blacklists: string[]; usageType: IPCheckUsageType; accessType: AccessType; sideTag?: IPSideTagKind },
  locale: Locale,
): { verdictTone: IPCheckTone; verdictTitle: string } {
  const ic = getMessages(locale).ipCheck;
  const { origin, isMobileCgnat, proxyFlags, blacklists, usageType, accessType, sideTag } = opts;
  const hasFlaggedRisk = proxyFlags.length > 0 || (blacklists.length > 0 && !isMobileCgnat);
  if (origin === 'leased' && hasFlaggedRisk) return { verdictTone: 'flagged', verdictTitle: ic.verdict.leasedFlaggedTitle };
  if (origin === 'leased') return { verdictTone: 'caution', verdictTitle: ic.verdict.leasedCautionTitle };
  if (isMobileCgnat) return { verdictTone: 'caution', verdictTitle: ic.verdict.mobileCgnatTitle };
  if (proxyFlags.length > 0) return { verdictTone: 'flagged', verdictTitle: ic.verdict.proxyFlaggedTitle };
  if (blacklists.length > 0) {
    return { verdictTone: 'flagged', verdictTitle: usageType === 'residential' || usageType === 'isp' ? ic.verdict.resBlacklistTitle : ic.verdict.dcBlacklistTitle };
  }
  if (sideTag === 'warp' || sideTag === 'icloud_relay') return { verdictTone: 'neutral', verdictTitle: ic.verdict.relayCleanTitle };
  if (usageType === 'hosting') {
    const title = origin === 'native' ? ic.verdict.vpsNativeCleanTitle : origin === 'broadcast' ? ic.verdict.vpsBroadcastTitle : ic.verdict.vpsCleanTitle;
    return { verdictTone: 'neutral', verdictTitle: title };
  }
  if (usageType === 'residential') {
    const title = accessType === 'satellite' ? ic.verdict.satelliteCleanTitle : origin === 'native' ? ic.verdict.cleanResTitle : ic.verdict.resGenericTitle;
    return { verdictTone: 'clean', verdictTitle: title };
  }
  if (usageType === 'isp') return { verdictTone: 'clean', verdictTitle: ic.verdict.cleanIspTitle };
  if (usageType === 'cellular') return { verdictTone: 'clean', verdictTitle: ic.verdict.cleanMobileTitle };
  if (usageType === 'transit') return { verdictTone: 'neutral', verdictTitle: ic.verdict.transitCleanTitle };
  return { verdictTone: 'neutral', verdictTitle: ic.verdict.cleanNoAdverseTitle };
}

function formatLocation(country: string, countryNameRaw: string, region: string, city: string, locale: Locale): string {
  const cfg = getLocaleConfig(locale);
  const cName = country ? countryName(country, locale) : countryNameRaw;
  const parts: string[] = [];
  if (cName) parts.push(cName);
  if (region && region !== cName && region !== city) parts.push(region);
  if (city && city !== cName) parts.push(city);
  return parts.filter(Boolean).join(cfg.locationSeparator) || getMessages(locale).common.unknownRegion;
}

function normalizeBlacklistLabels(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    const label = lower.includes('spamhaus') ? 'Spamhaus'
      : lower.includes('spamcop') ? 'SpamCop'
      : lower.includes('barracuda') ? 'Barracuda'
      : lower.includes('dronebl') ? 'DroneBL'
      : trimmed;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

export function profileFromLiveExit(rawIntel: IPIntel, locale: Locale): IPCheckProfile {
  const m = getMessages(locale);
  const intel = normalizeIPIntel(rawIntel);
  const accessType = intel.access_type;
  const usageType = resolveIPCheckUsageType({
    usageType: intel.usage_type, usageTypeRaw: intel.usage_type_raw, accessType,
    isHosting: intel.is_hosting, isMobile: intel.is_mobile, asnType: intel.asn_type, asnRole: intel.asn_role,
  });
  const sideTag = resolveSideTag(intel.side_tags, intel.relay_provider, {
    isWarp: intel.is_warp, isCdn: intel.is_cdn, ispClass: intel.isp_class, usageType, asnType: intel.asn_type, companyType: intel.company_type,
  });
  const asnTypeNorm = normalizeEntityKind(intel.asn_type);
  const asnType = asnTypeNorm !== 'unknown' ? asnTypeNorm : defaultEntityFromUsage(usageType);
  const compNorm = normalizeEntityKind(intel.company_type);
  const companyType = compNorm !== 'unknown' ? compNorm : (sideTag === 'dual_isp' || usageType === 'hosting' ? asnType : 'unknown');
  const originObj = intel.ip_origin;
  const { origin, registryCountry, geoCountry } = resolveOriginInfo(originObj, intel.country);
  const { anonymity, proxyFlags } = resolveAnonymityAndFlags(
    intel.privacy, intel.relay_provider, sideTag,
    { isWarp: intel.is_warp, isCdn: intel.is_cdn, isRelay: intel.is_relay, isResProxy: intel.is_residential_proxy, isProxy: intel.is_proxy, isVpn: intel.is_vpn, isTor: intel.is_tor || intel.is_tor_exit },
    locale,
  );
  const rawBl = intel.blacklist_hits.length > 0 ? intel.blacklist_hits : intel.blacklist_sources;
  const blacklists = normalizeBlacklistLabels(rawBl);
  const isMobileCgnat = usageType === 'cellular' && blacklists.length === 1 && proxyFlags.length === 0;
  const orgName = intel.org || intel.isp;
  const rirRaw = originObj && originObj.rir ? originObj.rir : intel.rir;
  const { verdictTone, verdictTitle } = buildVerdict({ origin, isMobileCgnat, proxyFlags, blacklists, usageType, accessType, sideTag }, locale);

  return {
    ip: intel.ip, ipVersion: isIPv6Address(intel.ip) ? 'IPv6' : 'IPv4', isSelf: true, checkedAt: Date.now(),
    country: intel.country, location: formatLocation(intel.country, intel.country_name, intel.region, intel.city, locale),
    timezone: intel.timezone, latitude: intel.latitude, longitude: intel.longitude, postal: intel.postal || undefined,
    asn: intel.asn, asnRole: normalizeAsnRole(intel.asn_role, usageType), asnDomain: intel.asn_domain || undefined,
    cidr: intel.cidr || undefined, rir: formatRirLabel(rirRaw) || undefined,
    registrant: toRegistrantInfo(intel.registrant, orgName), bgp: toBgpFootprint(intel.bgp),
    operator: intel.isp || intel.org || m.common.unknownNetwork, orgName, rdns: intel.rdns,
    usageType, accessType, sideTag, asnType, companyType, origin, registryCountry, geoCountry,
    blacklists, isMobileCgnat, proxyFlags, anonymity, humanRatio: normalizeHumanRatio(intel.human_ratio),
    verdictTone, verdictTitle, notes: buildNotes(origin, blacklists, isMobileCgnat, usageType, proxyFlags, locale),
  };
}

export function profileFromLookupResponse(rawRes: IPLookupResponse, locale: Locale): IPCheckProfile {
  const m = getMessages(locale);
  const res = normalizeIPLookupResponse(rawRes);
  const asnObj = res.asn;
  const regObj = res.registrant;
  const originObj = res.ip_origin;
  const asnStr = asnObj && asnObj.number > 0 ? `AS${asnObj.number}` : '';
  const rawAsnTypeStr = asnObj ? asnObj.type : '';
  const rawAsnRoleStr = asnObj ? asnObj.role : '';
  const accessType = res.access_type;
  const usageType = resolveIPCheckUsageType({ usageType: res.usage_type, accessType, asnType: rawAsnTypeStr, asnRole: rawAsnRoleStr });
  const priv = res.privacy;
  const service = priv.service;
  const sideTag = resolveSideTag(res.side_tags, service);
  const asnTypeNorm = normalizeEntityKind(rawAsnTypeStr);
  const asnType = asnTypeNorm !== 'unknown' ? asnTypeNorm : defaultEntityFromUsage(usageType);
  const regTypeNorm = normalizeEntityKind(regObj ? regObj.type : '');
  const companyType = regTypeNorm !== 'unknown' ? regTypeNorm
    : regObj && regObj.same_as_asn ? asnType
    : sideTag === 'dual_isp' || usageType === 'hosting' ? asnType : 'unknown';

  const { anonymity, proxyFlags } = resolveAnonymityAndFlags(
    priv, service, sideTag,
    { isWarp: false, isCdn: false, isRelay: false, isResProxy: false, isProxy: false, isVpn: false, isTor: false },
    locale,
  );
  const blacklists = normalizeBlacklistLabels(res.blacklist_hits);
  const isMobileCgnat = usageType === 'cellular' && blacklists.length === 1 && proxyFlags.length === 0;
  const { origin, registryCountry, geoCountry } = resolveOriginInfo(originObj, res.country);
  const { verdictTone, verdictTitle } = buildVerdict({ origin, isMobileCgnat, proxyFlags, blacklists, usageType, accessType, sideTag }, locale);
  const orgName = res.org || (asnObj ? asnObj.org || asnObj.name : '') || res.isp;
  const operator = res.isp || orgName || m.common.unknownNetwork;
  const rirSrc = (originObj && originObj.rir) || (asnObj ? asnObj.rir : '') || '';

  return {
    ip: res.ip, ipVersion: res.ip_version === 6 || isIPv6Address(res.ip) ? 'IPv6' : 'IPv4',
    isSelf: Boolean(res.is_self), checkedAt: res.checked_at || Date.now(), country: res.country.toUpperCase(),
    location: formatLocation(res.country, res.country_name, res.region, res.city, locale),
    timezone: res.timezone, latitude: res.latitude, longitude: res.longitude, postal: res.postal || undefined,
    asn: asnStr, asnRole: normalizeAsnRole(rawAsnRoleStr, usageType),
    asnDomain: asnObj && asnObj.domain ? asnObj.domain : undefined,
    cidr: res.cidr || undefined, rir: formatRirLabel(rirSrc) || undefined,
    registrant: toRegistrantInfo(regObj), bgp: toBgpFootprint(asnObj),
    operator, orgName, rdns: res.rdns, usageType, accessType, sideTag, asnType, companyType,
    origin, registryCountry, geoCountry, blacklists, reputationUnavailable: res.reputation_unavailable,
    isMobileCgnat, proxyFlags, anonymity, humanRatio: normalizeHumanRatio(res.human_ratio),
    verdictTone, verdictTitle, notes: buildNotes(origin, blacklists, isMobileCgnat, usageType, proxyFlags, locale),
  };
}
