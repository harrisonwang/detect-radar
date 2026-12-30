import { getMessages, type Locale } from '../i18n';
import { dnsProvider, dnsRegion } from './dnsPresentation';
import { detectGreaterChinaCode, greaterChinaRegionLabel, resolveCountryBucket } from './geoRegion';
import type { IPv6Check, IPv6VerdictReason, IPv6VerdictState, StackExit } from './ipv6Check';
import { USAGE_KIND, type DNSExit } from './types';

export interface IPv6Verdict {
  state: IPv6VerdictState;
  reason: IPv6VerdictReason;
  note: string;
  leakedCarrier?: string;
}

export function getIPv6Status(locale: Locale = 'zh-CN'): Record<
  IPv6VerdictState,
  { title: string; color: string; soft: string }
> {
  const s = getMessages(locale).ipv6.status;
  return {
    leaked: { title: s.leaked, color: 'var(--leak)', soft: 'var(--leak-soft)' },
    clear: { title: s.clear, color: 'var(--sig)', soft: 'var(--sig-soft)' },
    unknown: { title: s.unknown, color: 'var(--unknown)', soft: 'var(--unknown-soft)' },
  };
}

export function stackRegionLabel(exit: StackExit | null | undefined, locale: Locale = 'zh-CN'): string {
  if (!exit) return getMessages(locale).common.unknownRegion;
  const code = exit.country ? exit.country.trim().toUpperCase() : '';
  if (code === 'CN') {
    return greaterChinaRegionLabel(detectGreaterChinaCode(exit.region, exit.countryName, exit.city), locale);
  }
  return dnsRegion(code, locale);
}

export function ipv6MTUAsymmetry(
  v4: StackExit | null | undefined,
  v6: StackExit | null | undefined,
): { v4MTU: number; v6MTU: number } | null {
  if (!v4 || !v6 || !v4.connection || !v6.connection) return null;
  const c4 = v4.connection;
  const c6 = v6.connection;
  if (!c4.est_mtu || !c6.est_mtu || c4.mtu_clamped || c6.mtu_clamped) return null;
  const v4Low = c4.est_mtu < 1492;
  const v6Low = c6.est_mtu < 1492;
  if (v4Low === v6Low || Math.abs(c4.est_mtu - c6.est_mtu) < 20) return null;
  return { v4MTU: c4.est_mtu, v6MTU: c6.est_mtu };
}

function stackGeoBucket(exit: StackExit | null | undefined): string {
  if (!exit) return '';
  return resolveCountryBucket(exit.country, exit.region, exit.countryName, exit.city);
}

function isProxyOrHostingStack(exit: StackExit): boolean {
  return Boolean(exit.isHosting || exit.type === USAGE_KIND.HOSTING || exit.type === 'proxy' || exit.usageType === USAGE_KIND.HOSTING);
}

function isAccessStack(exit: StackExit): boolean {
  if (isProxyOrHostingStack(exit)) return false;
  return Boolean(exit.type === 'access' || exit.usageType === USAGE_KIND.ISP);
}

function carrierNameOf(verdict: Pick<IPv6Verdict, 'leakedCarrier'>, v6: StackExit | null): string {
  if (verdict.leakedCarrier) return dnsProvider(verdict.leakedCarrier);
  return v6 && v6.network ? dnsProvider(v6.network) : '';
}

export function ipv6VerdictNote(
  verdict: Pick<IPv6Verdict, 'reason' | 'leakedCarrier'>,
  v4: StackExit | null,
  v6: StackExit | null,
  locale: Locale = 'zh-CN',
): string {
  const n = getMessages(locale).ipv6.verdictNote;
  switch (verdict.reason) {
    case 'both-failed': return n.bothFailed;
    case 'v4-only': return n.v4Only;
    case 'v6-only': return n.v6Only;
    case 'isp-bypass':
    case 'mainland-bypass': {
      const carrier = carrierNameOf(verdict, v6);
      return n.ispBypass(stackRegionLabel(v4, locale), stackRegionLabel(v6, locale), carrier || undefined);
    }
    case 'proxy-isp-bypass': {
      const carrier = carrierNameOf(verdict, v6);
      const v4ExitType: DNSExit['type'] = !v4
        ? undefined
        : v4.type === 'proxy'
          ? 'proxy'
          : v4.type === USAGE_KIND.HOSTING || v4.isHosting || v4.usageType === USAGE_KIND.HOSTING
            ? USAGE_KIND.HOSTING
            : undefined;
      return n.proxyBypass(carrier || undefined, v4ExitType);
    }
    case 'domestic-dual': return n.domesticDual;
    case 'matched-dual': return n.matchedDual(stackRegionLabel(v4, locale));
    case 'overseas-split': return n.overseasSplit(stackRegionLabel(v4, locale), stackRegionLabel(v6, locale));
    case 'unclassified-dual': return n.unclassifiedDual(stackRegionLabel(v4, locale), stackRegionLabel(v6, locale));
    case 'missing-geo': return n.missingGeo;
    default: return '';
  }
}

export function evaluateIPv6(v4: StackExit | null, v6: StackExit | null, locale: Locale = 'zh-CN'): IPv6Verdict {
  if (!v4 && !v6) {
    return { state: 'unknown', reason: 'both-failed', note: ipv6VerdictNote({ reason: 'both-failed' }, v4, v6, locale) };
  }
  if (v4 && !v6) {
    return { state: 'clear', reason: 'v4-only', note: ipv6VerdictNote({ reason: 'v4-only' }, v4, v6, locale) };
  }
  if (!v4 && v6) {
    return { state: 'clear', reason: 'v6-only', note: ipv6VerdictNote({ reason: 'v6-only' }, v4, v6, locale) };
  }

  const ipv4 = v4!;
  const ipv6 = v6!;
  const v4Geo = stackGeoBucket(ipv4);
  const v6Geo = stackGeoBucket(ipv6);
  const v4ASN = ipv4.asn ? ipv4.asn.trim().toUpperCase() : '';
  const v6ASN = ipv6.asn ? ipv6.asn.trim().toUpperCase() : '';
  const sameASN = Boolean(v4ASN && v6ASN && v4ASN === v6ASN);
  const v6Access = isAccessStack(ipv6);
  const v6ProxyOrHosting = isProxyOrHostingStack(ipv6);
  const v4ProxyOrHosting = isProxyOrHostingStack(ipv4);

  if (!v4Geo || !v6Geo) {
    if (v4ProxyOrHosting && v6Access && !sameASN) {
      const leakedCarrier = dnsProvider(ipv6.network) || undefined;
      return {
        state: 'leaked',
        reason: 'proxy-isp-bypass',
        note: ipv6VerdictNote({ reason: 'proxy-isp-bypass', leakedCarrier }, ipv4, ipv6, locale),
        ...(leakedCarrier ? { leakedCarrier } : {}),
      };
    }
    return { state: 'unknown', reason: 'missing-geo', note: ipv6VerdictNote({ reason: 'missing-geo' }, ipv4, ipv6, locale) };
  }

  const crossRegion = v4Geo !== v6Geo;
  const sameRegionProxyBypass = v4Geo === v6Geo && v4ProxyOrHosting && !sameASN;

  if (v6Access && (crossRegion || sameRegionProxyBypass)) {
    const leakedCarrier = dnsProvider(ipv6.network) || undefined;
    const reason: IPv6VerdictReason = crossRegion ? 'isp-bypass' : 'proxy-isp-bypass';
    return {
      state: 'leaked',
      reason,
      note: ipv6VerdictNote({ reason, leakedCarrier }, ipv4, ipv6, locale),
      ...(leakedCarrier ? { leakedCarrier } : {}),
    };
  }

  if (!v6Access && !v6ProxyOrHosting && (crossRegion || sameRegionProxyBypass)) {
    return { state: 'unknown', reason: 'unclassified-dual', note: ipv6VerdictNote({ reason: 'unclassified-dual' }, ipv4, ipv6, locale) };
  }
  if (v4Geo === v6Geo) {
    return { state: 'clear', reason: 'matched-dual', note: ipv6VerdictNote({ reason: 'matched-dual' }, ipv4, ipv6, locale) };
  }
  return { state: 'clear', reason: 'overseas-split', note: ipv6VerdictNote({ reason: 'overseas-split' }, ipv4, ipv6, locale) };
}

const STATE_RANK: Record<IPv6VerdictState, number> = { clear: 0, unknown: 1, leaked: 2 };

function formatStackChange(prev: StackExit | null, cur: StackExit | null, locale: Locale): string {
  const m = getMessages(locale);
  const c = m.ipv6.compare;
  const prevIp = prev ? prev.ip : '';
  const curIp = cur ? cur.ip : '';
  if (!prevIp && !curIp) return c.bothUnreachable;
  if (!prevIp && curIp) return c.nowConnected(curIp);
  if (prevIp && !curIp) return c.nowDisconnected;
  if (prevIp.toLowerCase() === curIp.toLowerCase()) return m.common.unchanged;
  return c.changed(prevIp, curIp);
}

function stackUnchanged(prev: StackExit | null, cur: StackExit | null): boolean {
  const prevIp = prev ? prev.ip : '';
  const curIp = cur ? cur.ip : '';
  if (!prevIp && !curIp) return true;
  if (!prevIp || !curIp) return false;
  return prevIp.toLowerCase() === curIp.toLowerCase();
}

export function compareIPv6(previous: IPv6Check, current: IPv6Check, locale: Locale = 'zh-CN') {
  const c = getMessages(locale).ipv6.compare;
  const previousVerdict = previous.verdict.state !== current.verdict.state ? previous.verdict.state : undefined;
  const improved = STATE_RANK[current.verdict.state] < STATE_RANK[previous.verdict.state];
  const unchanged = !previousVerdict && stackUnchanged(previous.v4, current.v4) && stackUnchanged(previous.v6, current.v6);
  return {
    improved,
    previousVerdict,
    v4Change: formatStackChange(previous.v4, current.v4, locale),
    v6Change: formatStackChange(previous.v6, current.v6, locale),
    summary: unchanged ? c.identical : null,
  };
}
