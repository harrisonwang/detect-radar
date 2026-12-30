import { countryName, formatTimezoneZone, getMessages, joinList, type Locale } from '../i18n';
import { isPublicGlobalIP, parseStrictIP } from './ip';
import type { IPBgpFootprint, IPCheckProfile, IPSideTagKind } from './ipCheck';
import { USAGE_KIND } from './types';

export type LedgerTone = 'neutral' | 'muted' | 'good' | 'warn' | 'leak' | 'info';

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

const PUBLIC_DNSBL_CHECKS = ['Spamhaus', 'SpamCop', 'Barracuda', 'DroneBL'] as const;

function formatShortUtcOffset(tz: string): string {
  const raw = tz.trim();
  if (!raw || raw === 'unknown' || raw === '-') return '';
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: raw, timeZoneName: 'shortOffset' })
      .formatToParts(new Date())
      .find((p) => p.type === 'timeZoneName');
    const val = part ? part.value : '';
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

export function formatRirLabel(rir?: string): string {
  const raw = (rir || '').trim();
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
  } else if (profile.anonymity.relay === 'icloud_private_relay') {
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

export function buildLedgerViewModel(profile: IPCheckProfile, locale: Locale): LedgerViewModel {
  const m = getMessages(locale);
  const ic = m.ipCheck;
  const ld = ic.ledger;
  const et = m.home.identity.exitTag;
  const sideTagMap: Record<IPSideTagKind, string> = {
    dual_isp: et.dualIsp, single_isp: et.singleIsp, warp: et.warp, icloud_private_relay: et.icloudRelay, cdn: et.cdn,
  };
  const u = m.common.usageType;
  const networkValue = profile.usageType === USAGE_KIND.RESIDENTIAL && profile.accessType === USAGE_KIND.SATELLITE
    ? u.satellite : u[profile.usageType] || u.unknown;
  const valueTone: LedgerTone = profile.usageType === USAGE_KIND.UNKNOWN || profile.usageType === USAGE_KIND.TRANSIT ? 'muted'
    : profile.usageType === USAGE_KIND.RESIDENTIAL && profile.verdictTone === 'clean' ? 'good' : 'neutral';
  const tag = profile.sideTag ? sideTagMap[profile.sideTag] : '';
  const tagTone: LedgerTone = profile.sideTag === 'single_isp' ? 'warn'
    : profile.sideTag === 'warp' || profile.sideTag === 'icloud_private_relay' ? 'info' : 'neutral';

  let networkBasis = '';
  if (profile.sideTag === 'dual_isp') networkBasis = ld.basisDualIsp;
  else if (profile.sideTag === 'warp' || profile.sideTag === 'icloud_private_relay') networkBasis = ld.basisRelay;
  else if (profile.usageType === USAGE_KIND.TRANSIT) networkBasis = ld.basisTransit;
  else if (profile.asnType === USAGE_KIND.ISP && profile.companyType === USAGE_KIND.HOSTING) networkBasis = ld.basisMixedIspHosting;
  else if (profile.asnType === USAGE_KIND.HOSTING && profile.companyType === USAGE_KIND.ISP) networkBasis = ld.basisMixedHostingIsp;
  else if (profile.usageType === USAGE_KIND.HOSTING || (profile.asnType === USAGE_KIND.HOSTING && profile.companyType === USAGE_KIND.HOSTING)) networkBasis = ld.basisHosting;
  else if (profile.usageType === USAGE_KIND.ISP) networkBasis = ld.basisIsp;
  else if (profile.usageType === USAGE_KIND.UNKNOWN) networkBasis = ld.basisUnknown;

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
    if (profile.reputationUnavailable) {
      repValue = m.common.unavailable; repTone = 'muted'; repBasis = ld.repUnavailableBasis;
    } else if (tag && (profile.anonymity.relay === 'warp' || profile.anonymity.relay === 'icloud_private_relay' || profile.anonymity.relay === 'cdn')) {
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
