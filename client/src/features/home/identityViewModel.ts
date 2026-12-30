import { countryName, getMessages, type Locale } from '../../i18n';
import { formatCompareLocation, formatCompareOperator } from '../../lib/comparePresentation';
import type { IconName } from '../../lib/icons';
import { formatRirLabel } from '../../lib/ipCheckView';
import type { IdentityReadout, RTTReadout } from '../../lib/report';
import { formatCompactProxyMode } from '../../lib/terminalRouteFormat';
import type {
  ChannelState,
  CompareEndpoint,
  CompareSession,
  ConnectionCharacteristic,
} from '../../lib/types';

interface BadgeInfo {
  label: string;
  tone: 'neutral' | 'hint' | 'muted';
  tip: string;
  note: string;
}

interface DiagSummary {
  modeTag: string;
  aiText: string;
  hasIssue: boolean;
}

export function ms(x: number): string {
  return x.toFixed(1);
}

export function pct(x: number): string {
  return Number.isInteger(x) ? String(x) : x.toFixed(1);
}

export function flagEmoji(code: string | undefined): string {
  if (!code || code.length !== 2) return '';
  const cc = code.toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return '';
  return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
}

export function usageTypeIcon(ipType: IdentityReadout['ipType']): IconName {
  switch (ipType) {
    case 'hosting':
    case 'datacenter': return 'server';
    case 'residential': return 'house';
    case 'isp': return 'globe';
    case 'cellular':
    case 'mobile': return 'mobile-screen';
    case 'business': return 'briefcase';
    case 'education': return 'graduation-cap';
    case 'government': return 'landmark';
    case 'satellite': return 'satellite-dish';
    case 'traveler': return 'globe';
    case 'relay': return 'shield-halved';
    default: return 'circle-question';
  }
}

export function formatPlaceOp(ep: CompareEndpoint, locale: Locale): string {
  const loc = formatCompareLocation(ep, locale);
  const op = formatCompareOperator(ep, locale);
  return `${loc} · ${op}${ep.asn ? ` ${ep.asn}` : ''}`;
}

export function formatAsnDisplay(rawAsn: string | undefined): string {
  const raw = rawAsn ? rawAsn.trim() : '';
  if (!raw || raw === '—') return '—';
  if (/^as\d+$/i.test(raw)) return raw.toUpperCase();
  if (/^\d+$/.test(raw)) return `AS${raw}`;
  return raw;
}

export function buildExitTagBadge(identity: IdentityReadout, locale: Locale): BadgeInfo | null {
  const tag = identity.exitTag;
  if (!tag) return null;
  const et = getMessages(locale).home.identity.exitTag;
  const fmtEntity = (raw?: string) => {
    if (!raw) return '';
    const key = raw.toLowerCase();
    return Object.hasOwn(et.entityType, key) ? et.entityType[key as keyof typeof et.entityType] : raw;
  };
  switch (tag.kind) {
    case 'icloud_relay':
      return { label: et.icloudRelay, tone: 'hint', tip: et.tipIcloudRelay, note: et.tipIcloudRelayNote };
    case 'warp':
      return { label: et.warp, tone: 'hint', tip: et.tipWarp, note: '' };
    case 'cdn':
      return { label: et.cdn, tone: 'neutral', tip: et.tipCdn, note: '' };
    case 'dual_isp': {
      const a = fmtEntity(tag.asnType);
      const c = fmtEntity(tag.companyType);
      return { label: et.dualIsp, tone: 'neutral', tip: a && c ? et.tipDualIsp(a, c) : et.tipDualIspDefault, note: '' };
    }
    case 'single_isp': {
      const a = fmtEntity(tag.asnType);
      const c = fmtEntity(tag.companyType);
      return { label: et.singleIsp, tone: 'hint', tip: a && c ? et.tipSingleIsp(a, c) : et.tipSingleIspDefault, note: '' };
    }
    default:
      return null;
  }
}

export function buildOriginBadge(identity: IdentityReadout, locale: Locale): BadgeInfo | null {
  const o = identity.ipOrigin;
  if (!o) return null;
  const oc = getMessages(locale).home.identity.ipOrigin;
  const regName = o.registry_country ? countryName(o.registry_country, locale) : '';
  const geoName = o.geo_country
    ? countryName(o.geo_country, locale)
    : identity.countryCode
      ? countryName(identity.countryCode, locale)
      : '';
  const asnName = o.asn_country ? countryName(o.asn_country, locale) : '';
  const rirLabel = formatRirLabel(o.rir);

  switch (o.status) {
    case 'native': {
      const note =
        o.asn_country && o.geo_country && o.asn_country !== o.geo_country && asnName
          ? oc.tipNativeOverseasAsn(asnName)
          : '';
      return { label: oc.native, tone: 'neutral', tip: oc.tipNative(geoName, rirLabel), note };
    }
    case 'broadcast':
      return { label: oc.broadcast, tone: 'hint', tip: oc.tipBroadcast(regName, geoName, rirLabel), note: oc.tipBroadcastNote };
    case 'cloud_region':
      return { label: oc.broadcast, tone: 'hint', tip: oc.tipCloudRegion(regName, geoName, rirLabel), note: oc.tipBroadcastNote };
    case 'anycast':
      return { label: oc.anycast, tone: 'neutral', tip: oc.tipAnycast, note: '' };
    case 'unknown':
      return { label: oc.unknown, tone: 'muted', tip: oc.tipUnknown, note: '' };
    default:
      return null;
  }
}

export function buildDiagSummary(diag: CompareSession['diagnostics'] | null | undefined, locale: Locale): DiagSummary | null {
  if (!diag) return null;
  const tcCopy = getMessages(locale).home.identity.terminalCompare;
  const probes = diag.ai_probes ? diag.ai_probes : [];
  const okCount = probes.filter((p) => p.status === 'available').length;
  const proxy = diag.proxy;
  return {
    modeTag: formatCompactProxyMode(proxy, locale),
    aiText: probes.length > 0 ? tcCopy.diagSummaryAI(okCount, probes.length) : '',
    hasIssue: probes.some((p) => p.status !== 'available') || Boolean(proxy && proxy.cli_mismatch),
  };
}

export function buildCompareTipNote(diff: CompareSession['comparison'] | null | undefined, locale: Locale): string {
  if (!diff) return '';
  const tcCopy = getMessages(locale).home.identity.terminalCompare;
  const base = Object.hasOwn(tcCopy.hint, diff.reason)
    ? tcCopy.hint[diff.reason as keyof typeof tcCopy.hint]
    : '';
  if (!base) return '';
  if (diff.mtu_asymmetry && diff.browser_est_mtu && diff.terminal_est_mtu) {
    return `${base}${tcCopy.mtuDiffSuffix(diff.browser_est_mtu, diff.terminal_est_mtu)}`;
  }
  return base;
}

export function buildReputationMeta(identity: IdentityReadout, classState: ChannelState, locale: Locale) {
  const idCopy = getMessages(locale).home.identity;
  const fraudWord =
    identity.fraudScore < 25
      ? idCopy.fraudLow
      : identity.fraudScore <= 50
        ? idCopy.fraudModLow
        : identity.fraudScore < 75
          ? idCopy.fraudHigh
          : idCopy.fraudCritical;
  const humanPct =
    typeof identity.humanRatio === 'number' && Number.isFinite(identity.humanRatio)
      ? Math.round(Math.max(0, Math.min(100, identity.humanRatio)) * 10) / 10
      : null;
  const botPct = humanPct !== null ? Math.round((100 - humanPct) * 10) / 10 : null;
  const highAuto = identity.humanTier === 'high_auto_cloud' && classState !== 'exempt';
  return {
    fraudWord,
    fraudColor: identity.fraudScore > 50 ? 'var(--warn)' : 'var(--slate-400)',
    humanPct,
    botPct,
    humanBarColor: highAuto ? 'var(--warn)' : 'rgba(148, 163, 184, 0.55)',
    humanValueColor: highAuto ? 'var(--warn)' : 'var(--slate-200)',
    colsClass: identity.fraudScoreAvailable
      ? 'sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4'
      : 'sm:grid-cols-[minmax(0,0.85fr)_minmax(0,0.85fr)_minmax(0,1.3fr)]',
  };
}

export function buildConnSummary(rtt: RTTReadout | undefined, locale: Locale) {
  const idCopy = getMessages(locale).home.identity;
  const rawChars = rtt && rtt.characteristics ? rtt.characteristics : [];
  const filtered = rawChars.filter((c) => c !== 'low_mtu' && c !== 'pppoe');
  const chars: ConnectionCharacteristic[] =
    filtered.length > 0 ? filtered : rawChars.length > 0 ? ['no_obvious_anomalies'] : [];
  const hasProxyRelay = chars.includes('suspected_proxy_relay');
  const hasTunneling = chars.includes('suspected_tunneling');
  if (chars.length === 0) return { summary: null, hasProxyRelay, hasTunneling };
  if (hasProxyRelay && hasTunneling) {
    return {
      summary: { label: idCopy.connChar.suspected_both, note: idCopy.connCharNote.suspected_both, tone: 'hint' as const },
      hasProxyRelay,
      hasTunneling,
    };
  }
  if (hasProxyRelay) {
    return {
      summary: { label: idCopy.connChar.suspected_proxy_relay, note: idCopy.connCharNote.suspected_proxy_relay, tone: 'hint' as const },
      hasProxyRelay,
      hasTunneling,
    };
  }
  if (hasTunneling) {
    return {
      summary: { label: idCopy.connChar.suspected_tunneling, note: idCopy.connCharNote.suspected_tunneling, tone: 'hint' as const },
      hasProxyRelay,
      hasTunneling,
    };
  }
  if (chars.includes('no_obvious_anomalies')) {
    return {
      summary: {
        label: idCopy.connChar.no_obvious_anomalies,
        note: rtt && rtt.mtuClamped && rtt.serverMTU ? idCopy.connCharNote.no_obvious_anomalies_clamped : idCopy.connCharNote.no_obvious_anomalies,
        tone: 'neutral' as const,
      },
      hasProxyRelay,
      hasTunneling,
    };
  }
  return {
    summary: { label: idCopy.connChar.inconclusive, note: idCopy.connCharNote.inconclusive, tone: 'muted' as const },
    hasProxyRelay,
    hasTunneling,
  };
}
