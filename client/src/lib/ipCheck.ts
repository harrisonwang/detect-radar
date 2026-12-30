import { countryName, formatTimezoneZone, getLocaleConfig, getMessages, joinList, type Locale } from '../i18n';
import {
  normalizeIPIntel,
  normalizeIPLookupResponse,
  normalizeUsageType,
  type NormalizedBgpDetail,
  type NormalizedPrivacyFlags,
  type NormalizedRegistrant,
} from './apiNormalize';
import { isIPv6Address, isPublicGlobalIP, parseStrictIP } from './ip';
import type { AccessType, IPIntel, IPLookupResponse, IPOrigin } from './types';

export type IPCheckTone = 'clean' | 'neutral' | 'caution' | 'flagged';
export type LedgerTone = 'neutral' | 'muted' | 'good' | 'warn' | 'leak' | 'info';
type IPOriginKind = 'native' | 'broadcast' | 'leased' | 'anycast' | 'unknown';
type IPSideTagKind = 'dual_isp' | 'single_isp' | 'warp' | 'icloud_relay' | 'cdn';
type IPEntityKind = 'isp' | 'hosting' | 'business' | 'education' | 'government' | 'unknown';
type IPRelayFlagKind = '' | 'warp' | 'icloud_relay' | 'cdn' | 'relay';

interface IPAnonymityMatrix {
  proxy: boolean;
  residentialProxy?: boolean;
  vpn: boolean;
  tor: boolean;
  relay: IPRelayFlagKind;
}

type IPCheckUsageType =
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

interface IPCheckNote {
  text: string;
  guidePath?: string;
  guideLabel?: string;
}

type IPASNRole = 'access' | 'hosting' | 'transit' | 'content' | 'enterprise' | 'mixed' | 'unknown';

interface IPRegistrantInfo {
  name: string;
  domain?: string;
  country?: string;
  sameAsAsn?: boolean;
}

interface IPBgpFootprint {
  v4Prefixes?: number;
  v6Prefixes?: number;
  customers?: number;
}

interface IPReputationAuditItem {
  id: string;
  label: string;
  value: string;
  tone: LedgerTone;
}

interface IPReputationAudit {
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

interface LedgerViewModel {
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

interface ParsedIPInput {
  ip: string;
  isPublic: boolean;
}

export function extractIPFromInput(raw: string): ParsedIPInput | null {
  let s = raw.trim();
  if (!s) return null;
  s = s.replace(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//, '');
  const slashIdx = s.search(/[/?#]/);
  if (slashIdx !== -1) s = s.slice(0, slashIdx);
  const atIdx = s.lastIndexOf('@');
  if (atIdx !== -1) s = s.slice(atIdx + 1);
  s = s.trim();

  const direct = parseStrictIP(s);
  if (direct) return { ip: direct, isPublic: isPublicGlobalIP(direct) };
  for (const tok of s.split(/[\s,;()<>]+/)) {
    const parsed = parseStrictIP(tok);
    if (parsed) return { ip: parsed, isPublic: isPublicGlobalIP(parsed) };
  }
  return null;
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
  const rawTok = (opts.usageTypeRaw ?? '').toLowerCase();
  if (opts.isHosting || usageTok === 'hosting' || rawTok === 'hosting' || rawTok === 'datacenter') {
    return 'hosting';
  }
  const direct = pickConcreteUsage(usageTok) ?? pickConcreteUsage(rawTok);
  if (direct) return direct;
  if (rawTok === 'satellite' || opts.accessType === 'satellite') return 'residential';
  if (opts.accessType === 'mobile' || opts.isMobile) return 'cellular';
  if ((opts.asnRole ?? '').toLowerCase() === 'transit') return 'transit';
  if ((opts.asnType ?? '').toLowerCase() === 'isp' || usageTok === 'isp' || rawTok === 'isp') return 'isp';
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
  const geoCountry = (o?.geo_country || country).trim().toUpperCase();
  if (!o) return { origin: 'unknown', registryCountry: '', geoCountry };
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
  if (tags.has('warp') || service === 'cloudflare_warp' || extra?.isWarp) return 'warp';
  if (tags.has('cdn') || extra?.isCdn) return 'cdn';
  if (tags.has('dual_isp') || extra?.ispClass === 'dual_isp') return 'dual_isp';
  if (tags.has('single_isp') || extra?.ispClass === 'single_isp') return 'single_isp';
  if (extra && (extra.usageType === 'residential' || extra.usageType === 'isp' || extra.usageType === 'cellular')) {
    const a = (extra.asnType ?? '').toLowerCase();
    const c = (extra.companyType ?? '').toLowerCase();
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

function formatShortUtcOffset(tz: string): string {
  const raw = tz.trim();
  if (!raw || raw === 'unknown' || raw === '-') return '';
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: raw, timeZoneName: 'shortOffset' })
      .formatToParts(new Date())
      .find((p) => p.type === 'timeZoneName');
    const val = part?.value ?? '';
    if (!val) return '';
    return val === 'GMT' || val === 'UTC' ? 'UTC+0' : val.replace(/^GMT/, 'UTC');
  } catch {
    /* code-guard: allow-empty-catch -- Intl rejects unknown IANA timezone */
    return '';
  }
}

function formatTimezoneSubline(tz: string, locale: Locale): string {
  const raw = tz.trim();
  if (!raw) return '';
  const m = getMessages(locale);
  const zone = formatTimezoneZone(raw, locale);
  const offset = formatShortUtcOffset(raw);
  const hasZone = Boolean(zone && zone !== m.common.unknown && zone !== raw);
  if (hasZone && offset) {
    return zone === offset || (zone === 'UTC' && offset === 'UTC+0') ? offset : `${zone} · ${offset}`;
  }
  return offset || (hasZone ? zone : '');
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

export function formatRirLabel(rir?: string): string {
  const raw = (rir ?? '').trim();
  const norm = raw.toLowerCase().replace(/[\s_-]+/g, '');
  if (norm === 'arin') return 'ARIN';
  if (norm === 'ripencc' || norm === 'ripe') return 'RIPE NCC';
  if (norm === 'apnic') return 'APNIC';
  if (norm === 'lacnic') return 'LACNIC';
  if (norm === 'afrinic') return 'AFRINIC';
  return raw.toUpperCase();
}

export function formatCoordinates(lat?: number, lon?: number): string {
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon) || (lat === 0 && lon === 0)) {
    return '';
  }
  return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(2)}°${lon >= 0 ? 'E' : 'W'}`;
}

export function formatLocalTime(tz: string): string {
  const raw = tz.trim();
  if (!raw || raw === '-' || raw.toLowerCase() === 'unknown') return '';
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: raw, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
  } catch {
    /* code-guard: allow-empty-catch -- Intl rejects unknown IANA timezone */
    return '';
  }
}

export function formatBgpFootprint(bgp: IPBgpFootprint | undefined, locale: Locale): string {
  if (!bgp) return '';
  const d = getMessages(locale).ipCheck.detail;
  const parts: string[] = [];
  if (typeof bgp.v4Prefixes === 'number' && bgp.v4Prefixes > 0) parts.push(`${bgp.v4Prefixes.toLocaleString('en-US')} ${d.bgpV4Suffix}`);
  if (typeof bgp.v6Prefixes === 'number' && bgp.v6Prefixes > 0) parts.push(`${bgp.v6Prefixes.toLocaleString('en-US')} ${d.bgpV6Suffix}`);
  return parts.length === 0 ? '' : `${parts.join(' · ')} ${d.bgpPrefixUnit}`;
}

const PUBLIC_DNSBL_CHECKS = ['Spamhaus', 'SpamCop', 'Barracuda', 'DroneBL'] as const;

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

export function buildReputationChecklist(profile: IPCheckProfile, locale: Locale): IPReputationAudit {
  const m = getMessages(locale);
  const d = m.ipCheck.detail;
  const et = m.home.identity.exitTag;
  const hitSet = new Set(profile.blacklists.map((b) => b.trim().toLowerCase()));
  const unavailable = Boolean(profile.reputationUnavailable);

  let flaggedCount = 0;
  const items: IPReputationAuditItem[] = PUBLIC_DNSBL_CHECKS.map((source) => {
    const isHit = [...hitSet].some((h) => h.includes(source.toLowerCase()));
    if (unavailable && !isHit) return { id: source.toLowerCase(), label: source, value: d.repUnavailable, tone: 'muted' };
    if (isHit) {
      flaggedCount += 1;
      return { id: source.toLowerCase(), label: source, value: d.repHit, tone: profile.isMobileCgnat ? 'warn' : 'leak' };
    }
    return { id: source.toLowerCase(), label: source, value: d.repUnlisted, tone: 'muted' };
  });

  if (profile.anonymity.tor) {
    flaggedCount += 1;
    items.push({ id: 'tor', label: d.repTorLabel, value: d.repHit, tone: 'leak' });
  } else {
    items.push({ id: 'tor', label: d.repTorLabel, value: unavailable ? d.repUnavailable : d.repNotFlagged, tone: 'muted' });
  }

  const anonHitFlags: string[] = [];
  if (profile.anonymity.vpn) anonHitFlags.push(m.common.privacyFlags.vpn);
  if (profile.anonymity.residentialProxy) anonHitFlags.push(m.common.privacyFlags.residentialProxy);
  else if (profile.anonymity.proxy) anonHitFlags.push(m.common.privacyFlags.proxy);

  if (anonHitFlags.length > 0) {
    flaggedCount += 1;
    items.push({ id: 'anon', label: d.repAnonLabel, value: joinList(anonHitFlags, locale), tone: 'leak' });
  } else if (profile.anonymity.relay === 'warp') {
    items.push({ id: 'anon', label: d.repAnonLabel, value: et.warp, tone: 'info' });
  } else if (profile.anonymity.relay === 'icloud_relay') {
    items.push({ id: 'anon', label: d.repAnonLabel, value: et.icloudRelay, tone: 'info' });
  } else {
    items.push({ id: 'anon', label: d.repAnonLabel, value: unavailable ? d.repUnavailable : d.repNotFlagged, tone: 'muted' });
  }

  if (flaggedCount > 0) {
    return { items, summaryText: d.repFlaggedCount(flaggedCount), summaryTone: profile.isMobileCgnat && !profile.proxyFlags.length ? 'warn' : 'leak' };
  }
  if (unavailable) return { items, summaryText: d.repUnavailable, summaryTone: 'muted' };
  return { items, summaryText: d.repAllClear(items.length), summaryTone: 'good' };
}

export function profileFromLiveExit(rawIntel: IPIntel, locale: Locale): IPCheckProfile {
  const m = getMessages(locale);
  const intel = normalizeIPIntel(rawIntel);
  const accessType = intel.access_type;
  const usageType = resolveIPCheckUsageType({
    usageType: intel.usage_type,
    usageTypeRaw: intel.usage_type_raw,
    accessType,
    isHosting: intel.is_hosting,
    isMobile: intel.is_mobile,
    asnType: intel.asn_type,
    asnRole: intel.asn_role,
  });
  const sideTag = resolveSideTag(intel.side_tags, intel.relay_provider, {
    isWarp: intel.is_warp, isCdn: intel.is_cdn, ispClass: intel.isp_class, usageType, asnType: intel.asn_type, companyType: intel.company_type,
  });
  const asnTypeNorm = normalizeEntityKind(intel.asn_type);
  const asnType = asnTypeNorm !== 'unknown' ? asnTypeNorm : defaultEntityFromUsage(usageType);
  const compNorm = normalizeEntityKind(intel.company_type);
  const companyType = compNorm !== 'unknown' ? compNorm : (sideTag === 'dual_isp' || usageType === 'hosting' ? asnType : 'unknown');
  const { origin, registryCountry, geoCountry } = resolveOriginInfo(intel.ip_origin, intel.country);
  const { anonymity, proxyFlags } = resolveAnonymityAndFlags(
    intel.privacy, intel.relay_provider, sideTag,
    { isWarp: intel.is_warp, isCdn: intel.is_cdn, isRelay: intel.is_relay, isResProxy: intel.is_residential_proxy, isProxy: intel.is_proxy, isVpn: intel.is_vpn, isTor: intel.is_tor || intel.is_tor_exit },
    locale,
  );
  const rawBl = intel.blacklist_hits.length > 0 ? intel.blacklist_hits : intel.blacklist_sources;
  const blacklists = normalizeBlacklistLabels(rawBl);
  const isMobileCgnat = usageType === 'cellular' && blacklists.length === 1 && proxyFlags.length === 0;
  const orgName = intel.org || intel.isp;
  const { verdictTone, verdictTitle } = buildVerdict({ origin, isMobileCgnat, proxyFlags, blacklists, usageType, accessType, sideTag }, locale);

  return {
    ip: intel.ip, ipVersion: isIPv6Address(intel.ip) ? 'IPv6' : 'IPv4', isSelf: true, checkedAt: Date.now(),
    country: intel.country, location: formatLocation(intel.country, intel.country_name, intel.region, intel.city, locale),
    timezone: intel.timezone, latitude: intel.latitude, longitude: intel.longitude, postal: intel.postal || undefined,
    asn: intel.asn, asnRole: normalizeAsnRole(intel.asn_role, usageType), asnDomain: intel.asn_domain || undefined,
    cidr: intel.cidr || undefined, rir: formatRirLabel(intel.ip_origin?.rir || intel.rir) || undefined,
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
  const asnStr = asnObj && asnObj.number > 0 ? `AS${asnObj.number}` : '';
  const rawAsnTypeStr = asnObj?.type ?? '';
  const rawAsnRoleStr = asnObj?.role ?? '';
  const accessType = res.access_type;
  const usageType = resolveIPCheckUsageType({
    usageType: res.usage_type,
    accessType,
    asnType: rawAsnTypeStr,
    asnRole: rawAsnRoleStr,
  });
  const priv = res.privacy;
  const service = priv.service;
  const sideTag = resolveSideTag(res.side_tags, service);
  const asnTypeNorm = normalizeEntityKind(rawAsnTypeStr);
  const asnType = asnTypeNorm !== 'unknown' ? asnTypeNorm : defaultEntityFromUsage(usageType);
  const regTypeNorm = normalizeEntityKind(res.registrant?.type ?? '');
  const companyType =
    regTypeNorm !== 'unknown' ? regTypeNorm
      : res.registrant?.same_as_asn ? asnType
      : sideTag === 'dual_isp' || usageType === 'hosting' ? asnType : 'unknown';

  const { anonymity, proxyFlags } = resolveAnonymityAndFlags(
    priv, service, sideTag,
    { isWarp: false, isCdn: false, isRelay: false, isResProxy: false, isProxy: false, isVpn: false, isTor: false },
    locale,
  );
  const blacklists = normalizeBlacklistLabels(res.blacklist_hits);
  const isMobileCgnat = usageType === 'cellular' && blacklists.length === 1 && proxyFlags.length === 0;
  const { origin, registryCountry, geoCountry } = resolveOriginInfo(res.ip_origin, res.country);
  const { verdictTone, verdictTitle } = buildVerdict({ origin, isMobileCgnat, proxyFlags, blacklists, usageType, accessType, sideTag }, locale);
  const orgName = res.org || asnObj?.org || asnObj?.name || res.isp;
  const operator = res.isp || orgName || m.common.unknownNetwork;
  const bgp = toBgpFootprint(asnObj);
  const rirSrc = res.ip_origin?.rir || asnObj?.rir || '';

  return {
    ip: res.ip, ipVersion: res.ip_version === 6 || isIPv6Address(res.ip) ? 'IPv6' : 'IPv4',
    isSelf: Boolean(res.is_self), checkedAt: res.checked_at || Date.now(), country: res.country.toUpperCase(),
    location: formatLocation(res.country, res.country_name, res.region, res.city, locale),
    timezone: res.timezone, latitude: res.latitude, longitude: res.longitude, postal: res.postal || undefined,
    asn: asnStr, asnRole: normalizeAsnRole(rawAsnRoleStr, usageType),
    asnDomain: asnObj?.domain || undefined,
    cidr: res.cidr || undefined, rir: formatRirLabel(rirSrc) || undefined,
    registrant: toRegistrantInfo(res.registrant), bgp,
    operator, orgName, rdns: res.rdns, usageType, accessType, sideTag, asnType, companyType,
    origin, registryCountry, geoCountry, blacklists, reputationUnavailable: res.reputation_unavailable,
    isMobileCgnat, proxyFlags, anonymity, humanRatio: normalizeHumanRatio(res.human_ratio),
    verdictTone, verdictTitle, notes: buildNotes(origin, blacklists, isMobileCgnat, usageType, proxyFlags, locale),
  };
}

export function buildLedgerViewModel(profile: IPCheckProfile, locale: Locale): LedgerViewModel {
  const m = getMessages(locale);
  const ic = m.ipCheck;
  const ld = ic.ledger;
  const et = m.home.identity.exitTag;
  const sideTagMap: Record<IPSideTagKind, string> = {
    dual_isp: et.dualIsp, single_isp: et.singleIsp, warp: et.warp, icloud_relay: et.icloudRelay, cdn: et.cdn,
  };
  const networkValue = profile.usageType === 'residential' && profile.accessType === 'satellite'
    ? ic.usage.satellite : ic.usage[profile.usageType] || ic.usage.unknown;
  const valueTone: LedgerTone = profile.usageType === 'unknown' || profile.usageType === 'transit' ? 'muted'
    : profile.usageType === 'residential' && profile.verdictTone === 'clean' ? 'good' : 'neutral';
  const tag = profile.sideTag ? sideTagMap[profile.sideTag] : '';
  const tagTone: LedgerTone = profile.sideTag === 'single_isp' ? 'warn'
    : profile.sideTag === 'warp' || profile.sideTag === 'icloud_relay' ? 'info' : 'neutral';

  let networkBasis = '';
  if (profile.sideTag === 'dual_isp') networkBasis = ld.basisDualIsp;
  else if (profile.sideTag === 'warp' || profile.sideTag === 'icloud_relay') networkBasis = ld.basisRelay;
  else if (profile.usageType === 'transit') networkBasis = ld.basisTransit;
  else if (profile.asnType === 'isp' && profile.companyType === 'hosting') networkBasis = ld.basisMixedIspHosting;
  else if (profile.asnType === 'hosting' && profile.companyType === 'isp') networkBasis = ld.basisMixedHostingIsp;
  else if (profile.usageType === 'hosting' || (profile.asnType === 'hosting' && profile.companyType === 'hosting')) networkBasis = ld.basisHosting;
  else if (profile.usageType === 'isp') networkBasis = ld.basisIsp;
  else if (profile.usageType === 'unknown') networkBasis = ld.basisUnknown;

  const originValue = ic.origin[profile.origin] || ic.origin.unknown;
  const originTone: LedgerTone = profile.origin === 'leased' ? 'leak' : profile.origin === 'unknown' ? 'muted' : 'neutral';
  const geoCode = (profile.geoCountry || profile.country).toUpperCase();
  const regCode = profile.registryCountry.toUpperCase();
  let originBasis = ld.originUnknownBasis;
  if (profile.origin === 'native') originBasis = ld.originNativeBasis(geoCode);
  else if (profile.origin === 'broadcast') {
    originBasis = regCode && geoCode && regCode !== geoCode
      ? ld.originBroadcastPair(countryName(regCode, locale), countryName(geoCode, locale))
      : ld.originBroadcastFallback;
  } else if (profile.origin === 'leased') originBasis = ld.originLeasedBasis;
  else if (profile.origin === 'anycast') originBasis = ld.originAnycastBasis;

  const rawTz = profile.timezone.trim();
  const hasTz = Boolean(rawTz && rawTz !== '-' && rawTz.toLowerCase() !== 'unknown');
  const hasBl = profile.blacklists.length > 0;
  const hasProxy = profile.proxyFlags.length > 0;
  const blStr = joinList(profile.blacklists, locale);
  const proxyStr = joinList(profile.proxyFlags, locale);
  let repValue = ld.repCleanValue;
  let repTone: LedgerTone = 'neutral';
  let repBasis = ld.repCleanBasis;

  if (!hasBl && !hasProxy) {
    if (profile.reputationUnavailable) { repValue = m.common.unavailable; repTone = 'muted'; repBasis = ld.repUnavailableBasis; }
    else if (tag && (profile.anonymity.relay === 'warp' || profile.anonymity.relay === 'icloud_relay' || profile.anonymity.relay === 'cdn')) {
      repBasis = ld.repCleanRelayBasis(tag);
    }
  } else if (hasBl && hasProxy) {
    repValue = ld.repHitBlacklistAndProxy(blStr, proxyStr); repTone = 'leak'; repBasis = ld.repBasisBothCount(profile.blacklists.length);
  } else if (hasBl) {
    repValue = ld.repHitBlacklistOnly(blStr); repTone = profile.isMobileCgnat ? 'warn' : 'leak';
    repBasis = profile.isMobileCgnat ? ld.repBasisMobilePool : ld.repBasisBlacklistCount(profile.blacklists.length);
  } else {
    repValue = ld.repHitProxyOnly(proxyStr); repTone = 'leak'; repBasis = ld.repBasisProxyOnly;
  }

  const ratio = profile.humanRatio;
  const barColor = ratio === null ? 'var(--slate-600)' : ratio >= 40 ? 'rgba(74, 222, 128, 0.78)' : 'rgba(148, 163, 184, 0.52)';

  return {
    network: {
      value: networkValue, valueTone, tag, tagTone, basis: networkBasis,
      mobileBasis: profile.asnType !== profile.companyType && profile.companyType !== 'unknown' && profile.asnType !== 'unknown' ? networkBasis : '',
    },
    origin: {
      value: originValue, tone: originTone, countryBadge: profile.origin === 'native' && geoCode ? geoCode : '',
      basis: originBasis, mobileBasis: profile.origin === 'broadcast' ? originBasis : '',
    },
    timezone: {
      value: hasTz ? rawTz : '—', tone: hasTz ? 'neutral' : 'muted',
      shortOffset: hasTz ? formatShortUtcOffset(rawTz) : '',
      basis: hasTz ? formatTimezoneSubline(rawTz, locale) : '',
    },
    reputation: { value: repValue, tone: repTone, basis: repBasis, mobileBasis: profile.isMobileCgnat || profile.reputationUnavailable ? repBasis : '' },
    human: {
      ratio, tone: 'neutral', barColor, emptyText: m.home.identity.humanNoData,
      basis: ratio !== null ? ld.humanAsnBasis(profile.asn) : ld.humanNoDataBasis,
    },
  };
}

export function formatCheckedDate(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
