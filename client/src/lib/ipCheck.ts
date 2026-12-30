import { countryName, formatTimezoneZone, getLocaleConfig, getMessages, joinList, type Locale } from '../i18n';
import { isIPv6Address, isPublicGlobalIP, parseStrictIP } from './ip';
import type { AccessType, IPASNDetail, IPIntel, IPLookupResponse } from './types';

export type IPCheckTone = 'clean' | 'neutral' | 'caution' | 'flagged';
export type LedgerTone = 'neutral' | 'muted' | 'good' | 'warn' | 'leak' | 'info';
export type IPOriginKind = 'native' | 'broadcast' | 'leased' | 'anycast' | 'unknown';
export type IPSideTagKind = 'dual_isp' | 'single_isp' | 'warp' | 'icloud_relay' | 'cdn';
export type IPEntityKind = 'isp' | 'hosting' | 'business' | 'education' | 'government' | 'unknown';
export type IPRelayFlagKind = '' | 'warp' | 'icloud_relay' | 'cdn' | 'relay';
export interface IPAnonymityMatrix {
  proxy: boolean;
  residentialProxy?: boolean;
  vpn: boolean;
  tor: boolean;
  relay: IPRelayFlagKind;
}
export type IPCheckUsageType =
  | 'residential'
  | 'hosting'
  | 'cellular'
  | 'business'
  | 'education'
  | 'government'
  | 'traveler'
  | 'isp'
  | 'transit'
  | 'unknown';

export interface IPCheckNote {
  text: string;
  guidePath?: string;
  guideLabel?: string;
}

export type IPASNRole = 'access' | 'hosting' | 'transit' | 'content' | 'enterprise' | 'mixed' | 'unknown';

export interface IPRegistrantInfo {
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

export interface IPReputationAuditItem {
  id: string;
  label: string;
  value: string;
  tone: LedgerTone;
}

export interface IPReputationAudit {
  items: IPReputationAuditItem[];
  summaryText: string;
  summaryTone: LedgerTone;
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

export interface LedgerViewModel {
  network: {
    value: string;
    valueTone: LedgerTone;
    tag: string;
    tagTone: LedgerTone;
    basis: string;
    mobileBasis: string;
  };
  origin: {
    value: string;
    tone: LedgerTone;
    countryBadge: string;
    basis: string;
    mobileBasis: string;
  };
  timezone: {
    value: string;
    tone: LedgerTone;
    shortOffset: string;
    basis: string;
  };
  reputation: {
    value: string;
    tone: LedgerTone;
    basis: string;
    mobileBasis: string;
  };
  human: {
    ratio: number | null;
    tone: 'neutral';
    barColor: string;
    emptyText: string;
    basis: string;
  };
}

export interface ParsedIPInput {
  ip: string;
  isPublic: boolean;
}

export function extractIPFromInput(raw: string): ParsedIPInput | null {
  let s = (raw ?? '').trim();
  if (!s) return null;

  s = s.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '');
  const slashIdx = s.search(/[/?#]/);
  if (slashIdx !== -1) s = s.slice(0, slashIdx);
  const atIdx = s.lastIndexOf('@');
  if (atIdx !== -1) s = s.slice(atIdx + 1);
  s = s.trim();

  const direct = parseStrictIP(s);
  if (direct) {
    return { ip: direct, isPublic: isPublicGlobalIP(direct) };
  }

  for (const tok of s.split(/[\s,;()<>]+/)) {
    const parsed = parseStrictIP(tok);
    if (parsed) {
      return { ip: parsed, isPublic: isPublicGlobalIP(parsed) };
    }
  }
  return null;
}

function extractASNMeta(intel: IPIntel): { asn: string; asnType: string; asnRole: string } {
  const rawAsn = (intel as { asn?: string | number | IPASNDetail }).asn;
  let asn = '';
  let nestedType = '';
  let nestedRole = '';
  if (typeof rawAsn === 'string') {
    asn = rawAsn.trim();
  } else if (typeof rawAsn === 'number' && rawAsn > 0) {
    asn = `AS${rawAsn}`;
  } else if (rawAsn && typeof rawAsn === 'object') {
    if (typeof rawAsn.number === 'number' && rawAsn.number > 0) asn = `AS${rawAsn.number}`;
    nestedType = (rawAsn.type ?? '').trim().toLowerCase();
    nestedRole = (rawAsn.role ?? '').trim().toLowerCase();
  }
  const asnType = (intel.asn_type ?? '').trim().toLowerCase() || nestedType;
  const asnRole = (intel.asn_role ?? '').trim().toLowerCase() || nestedRole;
  return { asn, asnType, asnRole };
}

function normalizeAccessType(intel: IPIntel): AccessType {
  const raw = (intel.access_type ?? '').trim().toLowerCase();
  if (raw === 'fixed' || raw === 'mobile' || raw === 'satellite' || raw === 'dialup') return raw;
  const usageRaw = (intel.usage_type_raw ?? '').trim().toLowerCase();
  if (usageRaw === 'satellite') return 'satellite';
  if (usageRaw === 'mobile' || usageRaw === 'cellular' || intel.is_mobile === true) return 'mobile';
  return 'unknown';
}

function canonicalUsageFromToken(tok: string): IPCheckUsageType | null {
  if (tok === 'hosting' || tok === 'datacenter') return 'hosting';
  if (tok === 'residential') return 'residential';
  if (tok === 'cellular' || tok === 'mobile') return 'cellular';
  if (tok === 'business' || tok === 'commercial') return 'business';
  if (tok === 'education') return 'education';
  if (tok === 'government') return 'government';
  if (tok === 'traveler') return 'traveler';
  return null;
}

function resolveUsageAndAccess(intel: IPIntel): { usageType: IPCheckUsageType; accessType: AccessType } {
  const usage = (intel.usage_type ?? '').trim().toLowerCase();
  const raw = (intel.usage_type_raw ?? '').trim().toLowerCase();
  const accessType = normalizeAccessType(intel);
  const { asnType, asnRole } = extractASNMeta(intel);

  if (intel.is_hosting === true || usage === 'hosting' || raw === 'hosting' || raw === 'datacenter') {
    return { usageType: 'hosting', accessType };
  }
  const fromUsage = canonicalUsageFromToken(usage);
  if (fromUsage) return { usageType: fromUsage, accessType };
  const fromRaw = canonicalUsageFromToken(raw);
  if (fromRaw) return { usageType: fromRaw, accessType };
  if (raw === 'satellite' || accessType === 'satellite') {
    return { usageType: 'residential', accessType: 'satellite' };
  }
  if (accessType === 'mobile' || intel.is_mobile === true) {
    return { usageType: 'cellular', accessType: 'mobile' };
  }
  if (asnRole === 'transit') {
    return { usageType: 'transit', accessType };
  }
  if (asnType === 'isp' || usage === 'isp' || raw === 'isp') {
    return { usageType: 'isp', accessType };
  }
  return { usageType: 'unknown', accessType };
}

function resolveSideTag(intel: IPIntel, usageType: IPCheckUsageType): IPSideTagKind | undefined {
  const tags = new Set((intel.side_tags ?? []).map((t) => t.trim().toLowerCase()));
  const service = (intel.privacy?.service ?? intel.relay_provider ?? '').trim().toLowerCase();
  if (tags.has('icloud_private_relay') || service === 'icloud_private_relay') return 'icloud_relay';
  if (tags.has('warp') || service === 'cloudflare_warp' || intel.is_warp === true) return 'warp';
  if (tags.has('cdn') || intel.is_cdn === true) return 'cdn';
  if (tags.has('dual_isp') || intel.isp_class === 'dual_isp') return 'dual_isp';
  if (tags.has('single_isp') || intel.isp_class === 'single_isp') return 'single_isp';

  const { asnType } = extractASNMeta(intel);
  const compT = (intel.company_type ?? '').trim().toLowerCase();
  if (usageType === 'residential' || usageType === 'isp' || usageType === 'cellular') {
    if (asnType === 'isp' && compT === 'isp') return 'dual_isp';
    if ((asnType === 'isp') !== (compT === 'isp') && asnType && compT) return 'single_isp';
  }
  return undefined;
}

function normalizeEntityKind(raw?: string): IPEntityKind {
  const norm = (raw ?? '').trim().toLowerCase();
  if (norm === 'isp') return 'isp';
  if (norm === 'hosting' || norm === 'datacenter') return 'hosting';
  if (norm === 'business' || norm === 'commercial') return 'business';
  if (norm === 'education') return 'education';
  if (norm === 'government') return 'government';
  return 'unknown';
}

function defaultEntityFromUsage(usageType: IPCheckUsageType): IPEntityKind {
  if (usageType === 'residential' || usageType === 'isp' || usageType === 'cellular' || usageType === 'transit') return 'isp';
  if (usageType === 'hosting') return 'hosting';
  if (usageType === 'business') return 'business';
  if (usageType === 'education') return 'education';
  if (usageType === 'government') return 'government';
  return 'unknown';
}

export function formatShortUtcOffset(tz: string): string {
  const raw = (tz ?? '').trim();
  if (!raw || raw === 'unknown' || raw === '-') return '';
  try {
    const val =
      new Intl.DateTimeFormat('en-US', {
        timeZone: raw,
        timeZoneName: 'shortOffset',
      })
        .formatToParts(new Date())
        .find((p) => p.type === 'timeZoneName')?.value ?? '';
    if (!val) return '';
    if (val === 'GMT' || val === 'UTC') return 'UTC+0';
    return val.replace(/^GMT/, 'UTC');
  } catch {
    return '';
  }
}

export function formatTimezoneSubline(tz: string, locale: Locale): string {
  const raw = (tz ?? '').trim();
  if (!raw) return '';
  const m = getMessages(locale);
  const zone = formatTimezoneZone(raw, locale);
  const offset = formatShortUtcOffset(raw);
  const hasZone = Boolean(zone && zone !== m.common.unknown && zone !== raw);
  if (hasZone && offset) {
    if (zone === offset || (zone === 'UTC' && offset === 'UTC+0')) return offset;
    return `${zone} · ${offset}`;
  }
  return offset || (hasZone ? zone : '');
}

function resolveOrigin(intel: IPIntel): {
  origin: IPOriginKind;
  registryCountry: string;
  geoCountry: string;
} {
  const o = intel.ip_origin;
  const geoCountry = (o?.geo_country || intel.country || '').trim().toUpperCase();
  if (!o) {
    return { origin: 'unknown', registryCountry: '', geoCountry };
  }
  const registryCountry = (o.registry_country ?? '').trim().toUpperCase();
  switch (o.status) {
    case 'native':
      return { origin: 'native', registryCountry, geoCountry };
    case 'leased':
      return { origin: 'leased', registryCountry, geoCountry };
    case 'broadcast':
    case 'cloud_region':
      return { origin: 'broadcast', registryCountry, geoCountry };
    case 'anycast':
      return { origin: 'anycast', registryCountry, geoCountry };
    default:
      return { origin: 'unknown', registryCountry, geoCountry };
  }
}

export function formatLocation(intel: IPIntel, locale: Locale): string {
  const cfg = getLocaleConfig(locale);
  const cName = intel.country ? countryName(intel.country, locale) : (intel.country_name ?? '');
  const region = (intel.region ?? '').trim();
  const city = (intel.city ?? '').trim();
  const parts: string[] = [];
  if (cName) parts.push(cName);
  if (region && region !== cName && region !== city) parts.push(region);
  if (city && city !== cName) parts.push(city);
  return parts.filter(Boolean).join(cfg.locationSeparator) || getMessages(locale).common.unknownRegion;
}

function normalizeAsnRole(raw?: string, usageType?: IPCheckUsageType): IPASNRole {
  const norm = (raw ?? '').trim().toLowerCase();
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

export function formatRirLabel(rir?: string): string {
  const norm = (rir ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (norm === 'arin') return 'ARIN';
  if (norm === 'ripencc' || norm === 'ripe') return 'RIPE NCC';
  if (norm === 'apnic') return 'APNIC';
  if (norm === 'lacnic') return 'LACNIC';
  if (norm === 'afrinic') return 'AFRINIC';
  return (rir ?? '').trim().toUpperCase();
}

export function formatCoordinates(lat?: number, lon?: number): string {
  if (
    typeof lat !== 'number' ||
    typeof lon !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    (lat === 0 && lon === 0)
  ) {
    return '';
  }
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${ns}, ${Math.abs(lon).toFixed(2)}°${ew}`;
}

export function formatLocalTime(tz: string): string {
  const raw = (tz ?? '').trim();
  if (!raw || raw === '-' || raw.toLowerCase() === 'unknown') return '';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: raw,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    return '';
  }
}

export function formatBgpFootprint(bgp: IPBgpFootprint | undefined, locale: Locale): string {
  if (!bgp) return '';
  const d = getMessages(locale).ipCheck.detail;
  const parts: string[] = [];
  if (typeof bgp.v4Prefixes === 'number' && bgp.v4Prefixes > 0) {
    parts.push(`${bgp.v4Prefixes.toLocaleString('en-US')} ${d.bgpV4Suffix}`);
  }
  if (typeof bgp.v6Prefixes === 'number' && bgp.v6Prefixes > 0) {
    parts.push(`${bgp.v6Prefixes.toLocaleString('en-US')} ${d.bgpV6Suffix}`);
  }
  if (parts.length === 0) return '';
  return `${parts.join(' · ')} ${d.bgpPrefixUnit}`;
}

const PUBLIC_DNSBL_CHECKS = ['Spamhaus', 'SpamCop', 'Barracuda', 'DroneBL'] as const;

function normalizeBlacklistLabels(items: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) continue;
    const lower = trimmed.toLowerCase();
    let label = trimmed;
    if (lower.includes('spamhaus')) label = 'Spamhaus';
    else if (lower.includes('spamcop')) label = 'SpamCop';
    else if (lower.includes('barracuda')) label = 'Barracuda';
    else if (lower.includes('dronebl')) label = 'DroneBL';
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(label);
  }
  return out;
}

export function buildReputationChecklist(profile: IPCheckProfile, locale: Locale): IPReputationAudit {
  const m = getMessages(locale);
  const d = m.ipCheck.detail;
  const et = m.home.identity.exitTag;

  const hitSet = new Set(profile.blacklists.map((b) => b.trim().toLowerCase()));
  const unavailable = Boolean(profile.reputationUnavailable);

  let flaggedCount = 0;
  const items: IPReputationAuditItem[] = PUBLIC_DNSBL_CHECKS.map((source) => {
    const isHit = [...hitSet].some((h) => h.includes(source.toLowerCase()));
    if (unavailable && !isHit) {
      return { id: source.toLowerCase(), label: source, value: d.repUnavailable, tone: 'muted' };
    }
    if (isHit) {
      flaggedCount += 1;
      return {
        id: source.toLowerCase(),
        label: source,
        value: d.repHit,
        tone: profile.isMobileCgnat ? 'warn' : 'leak',
      };
    }
    return { id: source.toLowerCase(), label: source, value: d.repUnlisted, tone: 'muted' };
  });

  // Tor Exit
  if (profile.anonymity.tor) {
    flaggedCount += 1;
    items.push({ id: 'tor', label: d.repTorLabel, value: d.repHit, tone: 'leak' });
  } else {
    items.push({
      id: 'tor',
      label: d.repTorLabel,
      value: unavailable ? d.repUnavailable : d.repNotFlagged,
      tone: 'muted',
    });
  }

  // Anonymous Proxy / VPN / Relay
  const anonHitFlags: string[] = [];
  if (profile.anonymity.vpn) anonHitFlags.push(m.common.privacyFlags.vpn);
  if (profile.anonymity.residentialProxy) anonHitFlags.push(m.common.privacyFlags.residentialProxy);
  else if (profile.anonymity.proxy) anonHitFlags.push(m.common.privacyFlags.proxy);

  if (anonHitFlags.length > 0) {
    flaggedCount += 1;
    items.push({
      id: 'anon',
      label: d.repAnonLabel,
      value: joinList(anonHitFlags, locale),
      tone: 'leak',
    });
  } else if (profile.anonymity.relay === 'warp') {
    items.push({ id: 'anon', label: d.repAnonLabel, value: et.warp, tone: 'info' });
  } else if (profile.anonymity.relay === 'icloud_relay') {
    items.push({ id: 'anon', label: d.repAnonLabel, value: et.icloudRelay, tone: 'info' });
  } else {
    items.push({
      id: 'anon',
      label: d.repAnonLabel,
      value: unavailable ? d.repUnavailable : d.repNotFlagged,
      tone: 'muted',
    });
  }

  if (flaggedCount > 0) {
    return {
      items,
      summaryText: d.repFlaggedCount(flaggedCount),
      summaryTone: profile.isMobileCgnat && !profile.proxyFlags.length ? 'warn' : 'leak',
    };
  }
  if (unavailable) {
    return {
      items,
      summaryText: d.repUnavailable,
      summaryTone: 'muted',
    };
  }
  return {
    items,
    summaryText: d.repAllClear(items.length),
    summaryTone: 'good',
  };
}

export function profileFromLiveExit(intel: IPIntel, locale: Locale): IPCheckProfile {
  const m = getMessages(locale);
  const ic = m.ipCheck;
  const { usageType, accessType } = resolveUsageAndAccess(intel);
  const sideTag = resolveSideTag(intel, usageType);
  const { origin, registryCountry, geoCountry } = resolveOrigin(intel);
  const { asn, asnType: rawAsnTypeStr, asnRole: rawAsnRoleStr } = extractASNMeta(intel);
  const rawAsnObj = typeof (intel as { asn?: unknown }).asn === 'object'
    ? ((intel as { asn?: IPASNDetail }).asn ?? undefined)
    : undefined;

  const rawAsnType = normalizeEntityKind(rawAsnTypeStr);
  const asnType = rawAsnType !== 'unknown' ? rawAsnType : defaultEntityFromUsage(usageType);
  const rawCompanyType = normalizeEntityKind(intel.company_type);
  const companyType =
    rawCompanyType !== 'unknown'
      ? rawCompanyType
      : sideTag === 'dual_isp' || usageType === 'hosting'
        ? asnType
        : 'unknown';

  const priv = intel.privacy;
  const service = (priv?.service ?? intel.relay_provider ?? '').trim().toLowerCase();
  const relayKind: IPRelayFlagKind =
    service === 'icloud_private_relay'
      ? 'icloud_relay'
      : service === 'cloudflare_warp' || intel.is_warp === true
        ? 'warp'
        : intel.is_cdn === true
          ? 'cdn'
          : priv?.is_relay === true || intel.is_relay === true
            ? 'relay'
            : '';

  const hasResProxy = priv?.is_residential_proxy === true || intel.is_residential_proxy === true;
  const hasProxy = priv?.is_proxy === true || intel.is_proxy === true;
  const hasVPN = priv?.is_vpn === true || intel.is_vpn === true;
  const hasTor =
    priv?.is_tor === true ||
    priv?.is_tor_exit === true ||
    intel.is_tor === true ||
    intel.is_tor_exit === true;

  const anonymity: IPAnonymityMatrix = {
    proxy: hasProxy || hasResProxy,
    residentialProxy: hasResProxy,
    vpn: hasVPN,
    tor: hasTor,
    relay: relayKind,
  };

  const proxyFlags: string[] = [];
  if (hasTor) proxyFlags.push(m.common.privacyFlags.tor);
  if (hasVPN) proxyFlags.push(m.common.privacyFlags.vpn);
  if (hasResProxy) proxyFlags.push(m.common.privacyFlags.residentialProxy);
  else if (hasProxy) proxyFlags.push(m.common.privacyFlags.proxy);

  const extra = intel as { hostname?: string; rdns?: string };
  const rdns = (extra.hostname || extra.rdns || '').trim();
  const orgName = (intel.org || intel.isp || '').trim();
  const blacklists = normalizeBlacklistLabels(intel.blacklist_hits ?? intel.blacklist_sources ?? []);
  const asnRole = normalizeAsnRole(rawAsnRoleStr, usageType);
  const asnDomain = (intel.asn_domain || rawAsnObj?.domain || '').trim();
  const rir = formatRirLabel(intel.ip_origin?.rir || intel.rir || rawAsnObj?.rir);
  const cidr = (intel.cidr ?? '').trim() || undefined;
  const regName = (intel.registrant?.name ?? '').trim();
  const registrant: IPRegistrantInfo | undefined = regName
    ? {
        name: regName,
        domain: (intel.registrant?.domain ?? '').trim() || undefined,
        country: (intel.registrant?.country ?? '').trim().toUpperCase() || undefined,
        sameAsAsn:
          Boolean(orgName) &&
          regName.toLowerCase() === orgName.toLowerCase(),
      }
    : undefined;
  const v4Pref = intel.bgp?.v4_prefixes ?? rawAsnObj?.v4_prefixes;
  const v6Pref = intel.bgp?.v6_prefixes ?? rawAsnObj?.v6_prefixes;
  const customers = intel.bgp?.customers ?? rawAsnObj?.customers;
  const bgp: IPBgpFootprint | undefined =
    (typeof v4Pref === 'number' && v4Pref > 0) || (typeof v6Pref === 'number' && v6Pref > 0)
      ? { v4Prefixes: v4Pref, v6Prefixes: v6Pref, customers }
      : undefined;
  const latitude =
    typeof intel.latitude === 'number' && Number.isFinite(intel.latitude) ? intel.latitude : undefined;
  const longitude =
    typeof intel.longitude === 'number' && Number.isFinite(intel.longitude) ? intel.longitude : undefined;
  const postal = (intel.postal ?? '').trim() || undefined;

  const humanRatio =
    typeof intel.human_ratio === 'number' && Number.isFinite(intel.human_ratio)
      ? Math.max(0, Math.min(100, Number(intel.human_ratio.toFixed(1))))
      : null;

  let verdictTone: IPCheckTone = 'neutral';
  let verdictTitle = ic.verdict.cleanNoAdverseTitle;
  const notes: IPCheckNote[] = [];

  if (proxyFlags.length > 0) {
    verdictTone = 'flagged';
    verdictTitle = ic.verdict.proxyFlaggedTitle;
    notes.push({
      text: ic.notes.proxyFlag(joinList(proxyFlags, locale)),
      guidePath: '/guides/datacenter-vs-residential-ip/',
      guideLabel: ic.notes.guideDc,
    });
  } else if (origin === 'leased') {
    verdictTone = 'caution';
    verdictTitle = ic.verdict.leasedCautionTitle;
  } else if (usageType === 'hosting' || sideTag === 'warp' || sideTag === 'icloud_relay') {
    verdictTone = 'neutral';
    if (sideTag === 'warp' || sideTag === 'icloud_relay') {
      verdictTitle = ic.verdict.relayCleanTitle;
    } else if (origin === 'native') {
      verdictTitle = ic.verdict.vpsNativeCleanTitle;
    } else if (origin === 'broadcast') {
      verdictTitle = ic.verdict.vpsBroadcastTitle;
    } else {
      verdictTitle = ic.verdict.vpsCleanTitle;
    }
  } else if (usageType === 'residential') {
    verdictTone = 'clean';
    if (accessType === 'satellite') {
      verdictTitle = ic.verdict.satelliteCleanTitle;
    } else {
      verdictTitle = origin === 'native' ? ic.verdict.cleanResTitle : ic.verdict.resGenericTitle;
    }
  } else if (usageType === 'isp') {
    verdictTone = 'clean';
    verdictTitle = ic.verdict.cleanIspTitle;
  } else if (usageType === 'cellular') {
    verdictTone = 'clean';
    verdictTitle = ic.verdict.cleanMobileTitle;
  } else if (usageType === 'transit') {
    verdictTone = 'neutral';
    verdictTitle = ic.verdict.transitCleanTitle;
  }

  return {
    ip: intel.ip,
    ipVersion: isIPv6Address(intel.ip) ? 'IPv6' : 'IPv4',
    isSelf: true,
    checkedAt: Date.now(),
    country: intel.country ?? '',
    location: formatLocation(intel, locale),
    timezone: (intel.timezone ?? '').trim(),
    latitude,
    longitude,
    postal,
    asn,
    asnRole,
    asnDomain: asnDomain || undefined,
    cidr,
    rir: rir || undefined,
    registrant,
    bgp,
    operator: intel.isp || intel.org || m.common.unknownNetwork,
    orgName,
    rdns,
    usageType,
    accessType,
    sideTag,
    asnType,
    companyType,
    origin,
    registryCountry,
    geoCountry,
    blacklists,
    proxyFlags,
    anonymity,
    humanRatio,
    verdictTone,
    verdictTitle,
    notes,
  };
}

export function profileFromLookupResponse(res: IPLookupResponse, locale: Locale): IPCheckProfile {
  const m = getMessages(locale);
  const ic = m.ipCheck;

  const asnObj = res.asn;
  const asnStr = asnObj?.number && asnObj.number > 0 ? `AS${asnObj.number}` : '';
  const rawAsnTypeStr = (asnObj?.type ?? '').trim().toLowerCase();
  const rawAsnRoleStr = (asnObj?.role ?? '').trim().toLowerCase();

  const rawUsage = (res.usage_type ?? '').trim().toLowerCase();
  const accessType: AccessType =
    res.access_type === 'fixed' ||
    res.access_type === 'mobile' ||
    res.access_type === 'satellite' ||
    res.access_type === 'dialup'
      ? res.access_type
      : 'unknown';

  let usageType: IPCheckUsageType = canonicalUsageFromToken(rawUsage) ?? 'unknown';
  if (usageType === 'unknown') {
    if (accessType === 'satellite') usageType = 'residential';
    else if (accessType === 'mobile') usageType = 'cellular';
    else if (rawAsnRoleStr === 'transit') usageType = 'transit';
    else if (rawAsnTypeStr === 'isp') usageType = 'isp';
  }

  const tags = new Set((res.side_tags ?? []).map((t) => t.trim().toLowerCase()));
  const priv = res.privacy;
  const service = (priv?.service ?? '').trim().toLowerCase();
  let sideTag: IPSideTagKind | undefined;
  if (tags.has('icloud_private_relay') || service === 'icloud_private_relay') sideTag = 'icloud_relay';
  else if (tags.has('warp') || service === 'cloudflare_warp') sideTag = 'warp';
  else if (tags.has('cdn')) sideTag = 'cdn';
  else if (tags.has('dual_isp')) sideTag = 'dual_isp';
  else if (tags.has('single_isp')) sideTag = 'single_isp';

  const asnTypeNorm = normalizeEntityKind(rawAsnTypeStr);
  const asnType = asnTypeNorm !== 'unknown' ? asnTypeNorm : defaultEntityFromUsage(usageType);
  const regTypeNorm = normalizeEntityKind(res.registrant?.type);
  const companyType =
    regTypeNorm !== 'unknown'
      ? regTypeNorm
      : res.registrant?.same_as_asn
        ? asnType
        : sideTag === 'dual_isp' || usageType === 'hosting'
          ? asnType
          : 'unknown';

  const relayKind: IPRelayFlagKind =
    service === 'icloud_private_relay' || sideTag === 'icloud_relay'
      ? 'icloud_relay'
      : service === 'cloudflare_warp' || sideTag === 'warp'
        ? 'warp'
        : sideTag === 'cdn'
          ? 'cdn'
          : priv?.is_relay === true
            ? 'relay'
            : '';

  const hasResProxy = priv?.is_residential_proxy === true;
  const hasProxy = priv?.is_proxy === true;
  const hasVPN = priv?.is_vpn === true;
  const hasTor = priv?.is_tor === true || priv?.is_tor_exit === true;

  const anonymity: IPAnonymityMatrix = {
    proxy: hasProxy || hasResProxy,
    residentialProxy: hasResProxy,
    vpn: hasVPN,
    tor: hasTor,
    relay: relayKind,
  };

  const proxyFlags: string[] = [];
  if (hasTor) proxyFlags.push(m.common.privacyFlags.tor);
  if (hasVPN) proxyFlags.push(m.common.privacyFlags.vpn);
  if (hasResProxy) proxyFlags.push(m.common.privacyFlags.residentialProxy);
  else if (hasProxy) proxyFlags.push(m.common.privacyFlags.proxy);

  const blacklists = normalizeBlacklistLabels(res.blacklist_hits ?? []);
  const isMobileCgnat =
    usageType === 'cellular' && blacklists.length === 1 && proxyFlags.length === 0;

  const originStatus = res.ip_origin?.status;
  let origin: IPOriginKind = 'unknown';
  if (originStatus === 'native') origin = 'native';
  else if (originStatus === 'leased') origin = 'leased';
  else if (originStatus === 'broadcast' || originStatus === 'cloud_region') origin = 'broadcast';
  else if (originStatus === 'anycast') origin = 'anycast';

  const registryCountry = (res.ip_origin?.registry_country ?? '').trim().toUpperCase();
  const geoCountry = (res.ip_origin?.geo_country || res.country || '').trim().toUpperCase();

  const humanRatio =
    typeof res.human_ratio === 'number' && Number.isFinite(res.human_ratio)
      ? Math.max(0, Math.min(100, Number(res.human_ratio.toFixed(1))))
      : null;

  const notes: IPCheckNote[] = [];
  if (origin === 'leased') {
    notes.push({
      text: ic.notes.leased,
      guidePath: '/guides/datacenter-vs-residential-ip/',
      guideLabel: ic.notes.guideDc,
    });
  }
  if (blacklists.length > 0) {
    const blText = joinList(blacklists, locale);
    if (isMobileCgnat) {
      notes.push({
        text: ic.notes.blacklistMobile(blText),
        guidePath: '/guides/dnsbl-ip-blacklist-check-explained/',
        guideLabel: ic.notes.guideBlacklist,
      });
    } else {
      notes.push({
        text: ic.notes.blacklistHit(blText),
        guidePath: '/guides/dnsbl-ip-blacklist-check-explained/',
        guideLabel: ic.notes.guideBlacklist,
      });
      if (usageType === 'residential' || usageType === 'isp') {
        notes.push({ text: ic.notes.blacklistDynamicRes });
      }
    }
  }
  if (proxyFlags.length > 0) {
    notes.push({
      text: ic.notes.proxyFlag(joinList(proxyFlags, locale)),
      guidePath: '/guides/datacenter-vs-residential-ip/',
      guideLabel: ic.notes.guideDc,
    });
  }

  let verdictTone: IPCheckTone = 'neutral';
  let verdictTitle = ic.verdict.cleanNoAdverseTitle;
  const hasFlaggedRisk = proxyFlags.length > 0 || (blacklists.length > 0 && !isMobileCgnat);

  if (origin === 'leased' && hasFlaggedRisk) {
    verdictTone = 'flagged';
    verdictTitle = ic.verdict.leasedFlaggedTitle;
  } else if (origin === 'leased') {
    verdictTone = 'caution';
    verdictTitle = ic.verdict.leasedCautionTitle;
  } else if (isMobileCgnat) {
    verdictTone = 'caution';
    verdictTitle = ic.verdict.mobileCgnatTitle;
  } else if (proxyFlags.length > 0) {
    verdictTone = 'flagged';
    verdictTitle = ic.verdict.proxyFlaggedTitle;
  } else if (blacklists.length > 0) {
    verdictTone = 'flagged';
    verdictTitle =
      usageType === 'residential' || usageType === 'isp'
        ? ic.verdict.resBlacklistTitle
        : ic.verdict.dcBlacklistTitle;
  } else if (sideTag === 'warp' || sideTag === 'icloud_relay') {
    verdictTone = 'neutral';
    verdictTitle = ic.verdict.relayCleanTitle;
  } else if (usageType === 'hosting') {
    verdictTone = 'neutral';
    if (origin === 'native') verdictTitle = ic.verdict.vpsNativeCleanTitle;
    else if (origin === 'broadcast') verdictTitle = ic.verdict.vpsBroadcastTitle;
    else verdictTitle = ic.verdict.vpsCleanTitle;
  } else if (usageType === 'residential') {
    verdictTone = 'clean';
    verdictTitle =
      accessType === 'satellite'
        ? ic.verdict.satelliteCleanTitle
        : origin === 'native'
          ? ic.verdict.cleanResTitle
          : ic.verdict.resGenericTitle;
  } else if (usageType === 'isp') {
    verdictTone = 'clean';
    verdictTitle = ic.verdict.cleanIspTitle;
  } else if (usageType === 'cellular') {
    verdictTone = 'clean';
    verdictTitle = ic.verdict.cleanMobileTitle;
  } else if (usageType === 'transit') {
    verdictTone = 'neutral';
    verdictTitle = ic.verdict.transitCleanTitle;
  } else if (usageType === 'unknown') {
    verdictTone = 'neutral';
    verdictTitle = ic.verdict.cleanNoAdverseTitle;
  }

  const orgName = (res.org || asnObj?.org_name || asnObj?.as_name || res.isp || '').trim();
  const operator = (res.isp || orgName || m.common.unknownNetwork).trim();
  const asnRole = normalizeAsnRole(rawAsnRoleStr, usageType);
  const asnDomain = (asnObj?.domain ?? '').trim() || undefined;
  const rir = formatRirLabel(res.ip_origin?.rir || asnObj?.rir) || undefined;
  const registrant: IPRegistrantInfo | undefined = res.registrant?.name
    ? {
        name: res.registrant.name.trim(),
        domain: (res.registrant.domain ?? '').trim() || undefined,
        country: (res.registrant.country ?? '').trim().toUpperCase() || undefined,
        sameAsAsn: Boolean(res.registrant.same_as_asn),
      }
    : undefined;
  const v4Pref = asnObj?.v4_prefixes;
  const v6Pref = asnObj?.v6_prefixes;
  const bgp: IPBgpFootprint | undefined =
    (typeof v4Pref === 'number' && v4Pref > 0) || (typeof v6Pref === 'number' && v6Pref > 0)
      ? { v4Prefixes: v4Pref, v6Prefixes: v6Pref, customers: asnObj?.customers }
      : undefined;

  const locIntel: IPIntel = {
    ip: res.ip,
    country: res.country ?? '',
    country_name: res.country_name,
    region: res.region,
    city: res.city,
    asn: asnStr,
    usage_type: 'unknown',
  };

  return {
    ip: res.ip,
    ipVersion: res.ip_version === 6 || isIPv6Address(res.ip) ? 'IPv6' : 'IPv4',
    isSelf: Boolean(res.is_self),
    checkedAt: res.checked_at || Date.now(),
    country: (res.country ?? '').toUpperCase(),
    location: formatLocation(locIntel, locale),
    timezone: (res.timezone ?? '').trim(),
    latitude: typeof res.latitude === 'number' && Number.isFinite(res.latitude) ? res.latitude : undefined,
    longitude: typeof res.longitude === 'number' && Number.isFinite(res.longitude) ? res.longitude : undefined,
    postal: (res.postal ?? '').trim() || undefined,
    asn: asnStr,
    asnRole,
    asnDomain,
    cidr: (res.cidr ?? '').trim() || undefined,
    rir,
    registrant,
    bgp,
    operator,
    orgName,
    rdns: (res.rdns ?? '').trim(),
    usageType,
    accessType,
    sideTag,
    asnType,
    companyType,
    origin,
    registryCountry,
    geoCountry,
    blacklists,
    reputationUnavailable: Boolean(res.reputation_unavailable),
    isMobileCgnat,
    proxyFlags,
    anonymity,
    humanRatio,
    verdictTone,
    verdictTitle,
    notes,
  };
}

export function buildLedgerViewModel(profile: IPCheckProfile, locale: Locale): LedgerViewModel {
  const m = getMessages(locale);
  const ic = m.ipCheck;
  const ld = ic.ledger;
  const et = m.home.identity.exitTag;

  const sideTagMap: Record<IPSideTagKind, string> = {
    dual_isp: et.dualIsp,
    single_isp: et.singleIsp,
    warp: et.warp,
    icloud_relay: et.icloudRelay,
    cdn: et.cdn,
  };
  const networkValue =
    profile.usageType === 'residential' && profile.accessType === 'satellite'
      ? ic.usage.satellite
      : (ic.usage[profile.usageType] ?? ic.usage.unknown);
  const valueTone: LedgerTone =
    profile.usageType === 'unknown' || profile.usageType === 'transit'
      ? 'muted'
      : profile.usageType === 'residential' && profile.verdictTone === 'clean'
        ? 'good'
        : 'neutral';
  const tag = profile.sideTag ? sideTagMap[profile.sideTag] : '';
  const tagTone: LedgerTone =
    profile.sideTag === 'single_isp'
      ? 'warn'
      : profile.sideTag === 'warp' || profile.sideTag === 'icloud_relay'
        ? 'info'
        : 'neutral';

  let networkBasis = '';
  if (profile.sideTag === 'dual_isp') {
    networkBasis = ld.basisDualIsp;
  } else if (profile.sideTag === 'warp' || profile.sideTag === 'icloud_relay') {
    networkBasis = ld.basisRelay;
  } else if (profile.usageType === 'transit') {
    networkBasis = ld.basisTransit;
  } else if (profile.asnType === 'isp' && profile.companyType === 'hosting') {
    networkBasis = ld.basisMixedIspHosting;
  } else if (profile.asnType === 'hosting' && profile.companyType === 'isp') {
    networkBasis = ld.basisMixedHostingIsp;
  } else if (
    profile.usageType === 'hosting' ||
    (profile.asnType === 'hosting' && profile.companyType === 'hosting')
  ) {
    networkBasis = ld.basisHosting;
  } else if (profile.usageType === 'isp') {
    networkBasis = ld.basisIsp;
  } else if (profile.usageType === 'unknown') {
    networkBasis = ld.basisUnknown;
  }

  const originValue = ic.origin[profile.origin] ?? ic.origin.unknown;
  const originTone: LedgerTone =
    profile.origin === 'leased'
      ? 'leak'
      : profile.origin === 'unknown'
        ? 'muted'
        : 'neutral';
  const geoCode = (profile.geoCountry || profile.country || '').toUpperCase();
  const regCode = (profile.registryCountry || '').toUpperCase();
  let originBasis = ld.originUnknownBasis;
  if (profile.origin === 'native') {
    originBasis = ld.originNativeBasis(geoCode);
  } else if (profile.origin === 'broadcast') {
    originBasis =
      regCode && geoCode && regCode !== geoCode
        ? ld.originBroadcastPair(countryName(regCode, locale), countryName(geoCode, locale))
        : ld.originBroadcastFallback;
  } else if (profile.origin === 'leased') {
    originBasis = ld.originLeasedBasis;
  } else if (profile.origin === 'anycast') {
    originBasis = ld.originAnycastBasis;
  }

  const rawTz = (profile.timezone ?? '').trim();
  const hasTz = Boolean(rawTz && rawTz !== '-' && rawTz.toLowerCase() !== 'unknown');
  const timezoneValue = hasTz ? rawTz : '—';
  const timezoneTone: LedgerTone = hasTz ? 'neutral' : 'muted';
  const timezoneShortOffset = hasTz ? formatShortUtcOffset(rawTz) : '';
  const timezoneBasis = hasTz ? formatTimezoneSubline(rawTz, locale) : '';

  const hasBl = profile.blacklists.length > 0;
  const hasProxy = profile.proxyFlags.length > 0;
  const blStr = joinList(profile.blacklists, locale);
  const proxyStr = joinList(profile.proxyFlags, locale);
  let repValue = ld.repCleanValue;
  let repTone: LedgerTone = 'neutral';
  let repBasis = ld.repCleanBasis;

  if (!hasBl && !hasProxy) {
    if (profile.reputationUnavailable) {
      repValue = m.common.unavailable;
      repTone = 'muted';
      repBasis = ld.repUnavailableBasis;
    } else if (
      tag &&
      (profile.anonymity.relay === 'warp' ||
        profile.anonymity.relay === 'icloud_relay' ||
        profile.anonymity.relay === 'cdn')
    ) {
      repBasis = ld.repCleanRelayBasis(tag);
    }
  } else if (hasBl && hasProxy) {
    repValue = ld.repHitBlacklistAndProxy(blStr, proxyStr);
    repTone = 'leak';
    repBasis = ld.repBasisBothCount(profile.blacklists.length);
  } else if (hasBl) {
    repValue = ld.repHitBlacklistOnly(blStr);
    repTone = profile.isMobileCgnat ? 'warn' : 'leak';
    repBasis = profile.isMobileCgnat
      ? ld.repBasisMobilePool
      : ld.repBasisBlacklistCount(profile.blacklists.length);
  } else {
    repValue = ld.repHitProxyOnly(proxyStr);
    repTone = 'leak';
    repBasis = ld.repBasisProxyOnly;
  }

  const ratio = profile.humanRatio;
  const barColor =
    ratio === null
      ? 'var(--slate-600)'
      : ratio >= 40
        ? 'rgba(74, 222, 128, 0.78)'
        : 'rgba(148, 163, 184, 0.52)';

  const networkMobileBasis =
    profile.asnType !== profile.companyType &&
    profile.companyType !== 'unknown' &&
    profile.asnType !== 'unknown'
      ? networkBasis
      : '';
  const originCountryBadge = profile.origin === 'native' && geoCode ? geoCode : '';
  const originMobileBasis = profile.origin === 'broadcast' ? originBasis : '';
  const reputationMobileBasis =
    profile.isMobileCgnat || profile.reputationUnavailable ? repBasis : '';

  return {
    network: {
      value: networkValue,
      valueTone,
      tag,
      tagTone,
      basis: networkBasis,
      mobileBasis: networkMobileBasis,
    },
    origin: {
      value: originValue,
      tone: originTone,
      countryBadge: originCountryBadge,
      basis: originBasis,
      mobileBasis: originMobileBasis,
    },
    timezone: {
      value: timezoneValue,
      tone: timezoneTone,
      shortOffset: timezoneShortOffset,
      basis: timezoneBasis,
    },
    reputation: {
      value: repValue,
      tone: repTone,
      basis: repBasis,
      mobileBasis: reputationMobileBasis,
    },
    human: {
      ratio,
      tone: 'neutral',
      barColor,
      emptyText: m.home.identity.humanNoData,
      basis: ratio !== null ? ld.humanAsnBasis(profile.asn) : ld.humanNoDataBasis,
    },
  };
}

export function formatCheckedDate(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
