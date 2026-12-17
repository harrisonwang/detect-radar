import { getLocaleConfig, getMessages, joinList, localePath, type Locale } from '../i18n';
import { countryFlag } from './countryFlag';
import { dnsProvider } from './dnsPresentation';
import { canonicalIP, sameIP, sameIPv6Prefix64 } from './ip';
import { ipv6MTUAsymmetry, type IPv6VerdictReason, type IPv6VerdictState, type StackExit } from './ipv6Check';
import {
  cleanPeriod,
  formatExitLine,
  formatVerdictWithNote,
  kv,
  maskIPsInPlainText,
  maskIPText,
  SITE_ORIGIN,
  wrapParen,
} from './shareSummaryFormat';
import type { SplitView } from './splitRoute';
import type { AIProbeID, DNSExit, DNSVerdict, TerminalDiagnostics } from './types';
import type { WebRTCVerdictReason, WebRTCVerdictState } from './webrtcCheck';

export interface DNSShareTextInput {
  verdictState: 'suspected' | 'clear' | 'unknown' | 'unobserved';
  verdictTitle: string;
  verdict?: DNSVerdict;
  note: string;
  exit: DNSExit | null;
  exitNetworkName: string;
  exitRegion: string;
  exitTypeLabel: string;
  providers: {
    name: string;
    regions: string;
    type?: 'public' | 'access' | 'hosting';
    suspect: boolean;
  }[];
  comparisonSummary?: string | null;
}

export function formatDNSShareText(data: DNSShareTextInput, locale: Locale = 'zh-CN'): string {
  const m = getMessages(locale);
  const s = m.dns.share;
  const lines: string[] = [s.textTitle];

  let reasonText = cleanPeriod(data.note);
  if (data.verdict?.reason === 'cross-region-isp' || data.verdict?.reason === 'mainland-carrier') {
    const names = data.verdict.networks?.map((n) => dnsProvider(n)).filter(Boolean) ?? [];
    if (names.length) reasonText = s.crossRegionShort(joinList(names, locale));
  } else if (data.verdict?.reason === 'proxy-isp-bypass') {
    const names = data.verdict.networks?.map((n) => dnsProvider(n)).filter(Boolean) ?? [];
    if (names.length) reasonText = s.proxyBypassShort(joinList(names, locale));
  } else if (data.verdict?.reason === 'ecs-cross-region-isp' || data.verdict?.reason === 'ecs-proxy-isp-bypass') {
    const names = data.verdict.networks?.map((n) => dnsProvider(n)).filter(Boolean) ?? [];
    if (names.length) reasonText = s.ecsLeakShort(joinList(names, locale));
  }
  lines.push(kv(s.verdictLabel, formatVerdictWithNote(data.verdictTitle, reasonText, locale), locale));

  const exitParts = data.exit?.ip
    ? [
        data.exitRegion,
        data.exit.network ? data.exitNetworkName : '',
        data.exit.asn,
        data.exitTypeLabel,
      ]
    : [];
  lines.push(kv(s.exitLabel, formatExitLine(data.exit?.ip, exitParts, [], locale), locale));

  if (data.providers.length > 0) {
    const sep = getLocaleConfig(locale).commaSeparator;
    const providerText = joinList(
      data.providers.map((p) => {
        const typeTag =
          p.type === 'public'
            ? m.dns.page.tagPublic
            : p.type === 'access'
              ? m.dns.page.tagAccess
              : '';
        const meta = [p.regions, typeTag].filter(Boolean).join(sep);
        return meta ? `${p.name}${wrapParen(meta, locale)}` : p.name;
      }),
      locale,
    );
    lines.push(kv(s.dnsLabel, providerText, locale));
  } else {
    lines.push(kv(s.dnsLabel, s.dnsNone, locale));
  }

  if (data.comparisonSummary) {
    lines.push(kv(s.changeLabel, cleanPeriod(data.comparisonSummary), locale));
  }

  lines.push(kv(s.retestLabel, `${SITE_ORIGIN}${localePath('/dns-leak-test/', locale)}`, locale));
  return maskIPsInPlainText(lines.join('\n'));
}

export interface WebRTCShareTextInput {
  verdictState: WebRTCVerdictState;
  verdictTitle: string;
  verdictReason: WebRTCVerdictReason;
  verdictNote: string;
  exit: DNSExit | null;
  exitNetworkName: string;
  exitRegion: string;
  exitTypeLabel: string;
  apiSupported: boolean;
  publicIPs: string[];
  suspectIPs: string[];
  localIPs: { ip: string; scope: string }[];
  mdnsCount: number;
  ipv6Global: string | null;
  comparisonSummary?: string | null;
}

export function formatWebRTCShareText(data: WebRTCShareTextInput, locale: Locale = 'zh-CN'): string {
  const m = getMessages(locale);
  const p = m.webrtc.page;
  const s = m.webrtc.share;
  const pipe = getLocaleConfig(locale).pipeSeparator;
  const lines: string[] = [s.textTitle];

  const cleanNote = cleanPeriod(data.verdictNote);
  lines.push(kv(s.verdictLabel, formatVerdictWithNote(data.verdictTitle, cleanNote, locale), locale));

  const exitParts = data.exit?.ip
    ? [
        data.exitRegion,
        data.exit.network ? data.exitNetworkName : '',
        data.exit.asn,
        data.exitTypeLabel,
      ]
    : [];
  lines.push(kv(s.exitLabel, formatExitLine(data.exit?.ip, exitParts, [], locale), locale));

  if (!data.apiSupported) {
    lines.push(kv(s.publicLabel, s.publicDisabled, locale));
  } else if (data.publicIPs.length === 0) {
    lines.push(kv(s.publicLabel, s.publicNone, locale));
  } else {
    const suspectSet = new Set(data.suspectIPs.map((ip) => canonicalIP(ip)));
    const exitIP = data.exit?.ip ?? '';
    const pubText = joinList(
      data.publicIPs.map((ip) => {
        const canon = canonicalIP(ip);
        const masked = maskIPText(canon);
        if (suspectSet.has(canon)) return `${masked}${wrapParen(p.tagDifferent, locale)}`;
        if (sameIP(canon, exitIP)) return `${masked}${wrapParen(p.tagMatch, locale)}`;
        if (sameIPv6Prefix64(canon, exitIP)) return `${masked}${wrapParen(p.tagSamePrefix, locale)}`;
        if (data.verdictReason === 'dual-stack') return `${masked}${wrapParen(p.tagSameISP, locale)}`;
        if (data.verdictReason === 'same-network') return `${masked}${wrapParen(p.tagSharedExit, locale)}`;
        return masked;
      }),
      locale,
    );
    lines.push(kv(s.publicLabel, pubText, locale));
  }

  const localText = !data.apiSupported
    ? p.apiDisabled
    : data.localIPs.length > 0
      ? joinList(data.localIPs.map((item) => `${maskIPText(item.ip)}${wrapParen(item.scope, locale)}`), locale)
      : data.mdnsCount > 0
        ? p.mdnsHidden
        : s.localNone;
  const ipv6Text = !data.apiSupported
    ? s.ipv6SkippedText
    : data.ipv6Global
      ? s.ipv6Found(maskIPText(data.ipv6Global))
      : p.ipv6None;
  lines.push(kv(s.localAndV6Label, `${localText}${pipe}${ipv6Text}`, locale));

  if (data.comparisonSummary) {
    lines.push(kv(s.changeLabel, cleanPeriod(data.comparisonSummary), locale));
  }

  lines.push(kv(s.retestLabel, `${SITE_ORIGIN}${localePath('/webrtc-leak-test/', locale)}`, locale));
  return maskIPsInPlainText(lines.join('\n'));
}

export interface IPv6ShareTextInput {
  verdictState: IPv6VerdictState;
  verdictTitle: string;
  verdictReason: IPv6VerdictReason;
  verdictNote: string;
  v4: StackExit | null;
  v4NetworkName: string;
  v4Region: string;
  v4TypeLabel: string;
  v6: StackExit | null;
  v6NetworkName: string;
  v6Region: string;
  v6TypeLabel: string;
  comparisonSummary?: string | null;
}

export function formatIPv6ShareText(data: IPv6ShareTextInput, locale: Locale = 'zh-CN'): string {
  const m = getMessages(locale);
  const p = m.ipv6.page;
  const s = m.ipv6.share;
  const lines: string[] = [s.textTitle];

  const cleanNote = cleanPeriod(data.verdictNote);
  lines.push(kv(s.verdictLabel, formatVerdictWithNote(data.verdictTitle, cleanNote, locale), locale));

  const v4Parts = data.v4?.ip
    ? [
        data.v4Region,
        data.v4.network ? data.v4NetworkName : '',
        data.v4.asn,
        data.v4TypeLabel,
        data.v4.connection?.est_mtu ? `MTU ${data.v4.connection.est_mtu}` : '',
      ]
    : [];
  lines.push(kv(s.v4Label, data.v4?.ip ? formatExitLine(data.v4.ip, v4Parts, [], locale) : p.unreachableShort, locale));

  if (data.v6?.ip) {
    const v6Parts = [
      data.v6Region,
      data.v6.network ? data.v6NetworkName : '',
      data.v6.asn,
      data.v6TypeLabel,
      data.v6.connection?.est_mtu ? `MTU ${data.v6.connection.est_mtu}` : '',
    ];
    lines.push(kv(s.v6Label, formatExitLine(data.v6.ip, v6Parts, [], locale), locale));
  } else {
    lines.push(kv(s.v6Label, data.v4?.ip ? p.v6Unreachable : p.unreachableShort, locale));
  }

  const mtuAsym = ipv6MTUAsymmetry(data.v4, data.v6);
  if (mtuAsym) {
    lines.push(`- ${cleanPeriod(p.mtuAsymmetryNote(mtuAsym.v4MTU, mtuAsym.v6MTU))}`);
  }

  if (data.comparisonSummary) {
    lines.push(kv(s.changeLabel, cleanPeriod(data.comparisonSummary), locale));
  }

  lines.push(kv(s.retestLabel, `${SITE_ORIGIN}${localePath('/ipv6-leak-test/', locale)}`, locale));
  return maskIPsInPlainText(lines.join('\n'));
}

export interface SplitShareTextInput {
  headline: string;
  view: SplitView;
  baselineSummary?: string | null;
  diffSummary?: string | null;
  terminalDiagnostics?: TerminalDiagnostics | null;
}

const SPLIT_TEXT_AI_ORDER: readonly AIProbeID[] = [
  'claude_code',
  'codex',
  'antigravity',
  'claude_api',
  'gpt_api',
  'gemini_api',
];

export function formatSplitShareText(data: SplitShareTextInput, locale: Locale = 'zh-CN'): string {
  const m = getMessages(locale);
  const sh = m.split.share;
  const tc = m.home.identity.terminalCompare;
  const lines: string[] = [sh.textTitle];

  lines.push(kv(sh.summaryLabel, data.headline, locale));

  const allGroups = [...data.view.groups, ...(data.view.terminalGroup ? [data.view.terminalGroup] : [])];
  for (const g of allGroups) {
    const flag = countryFlag(g.countryCode);
    const meta = [
      `${flag ? `${flag} ` : ''}${g.place}`.trim(),
      g.asn || undefined,
      g.isWarp ? 'WARP' : undefined,
      typeof g.avgLatencyMs === 'number' ? `${g.avgLatencyMs}ms` : undefined,
      g.isIPv6 ? 'IPv6' : undefined,
    ];
    const head = formatExitLine(g.ip, meta, [], locale);
    const sites = joinList(g.leaves.map((l) => l.label), locale);
    const bypassText =
      g.bypassLeaves.length > 0
        ? `${m.split.h3BypassLabel}${getLocaleConfig(locale).colonSeparator}${joinList(
            g.bypassLeaves.map((l) => `${l.label} (HTTP/3)`),
            locale,
          )}`
        : '';
    const detail = [sites, bypassText].filter(Boolean).join(getLocaleConfig(locale).pipeSeparator);
    lines.push(
      detail
        ? `  • ${head}${getLocaleConfig(locale).colonSeparator}${detail}`
        : `  • ${head}`,
    );
  }

  const diag = data.terminalDiagnostics;
  if (diag?.proxy) {
    const modeLabel = tc.diagProxyMode[diag.proxy.mode] ?? tc.diagProxyMode.unknown;
    const parts = [modeLabel];
    if (diag.proxy.fake_ip_dns) parts.push(tc.diagFakeIP);
    if (!diag.proxy.tun_active && diag.proxy.mode !== 'direct') parts.push(tc.diagTunOff);
    lines.push(kv(tc.diagRouteRow, parts.join(' · '), locale));
  }
  if (diag?.ai_probes?.length) {
    const byId = new Map(diag.ai_probes.map((item) => [item.id, item]));
    const items = SPLIT_TEXT_AI_ORDER.map((id) => byId.get(id))
      .filter((item): item is NonNullable<typeof item> => Boolean(item))
      .map((item) => {
        const name = tc.diagProbeName[item.id] ?? item.id;
        const status = tc.aiShortStatus[item.status] ?? item.status;
        const lat =
          typeof item.latency_ms === 'number' && item.latency_ms > 0
            ? item.latency_ms >= 1000
              ? `${(item.latency_ms / 1000).toFixed(1)}s`
              : `${item.latency_ms}ms`
            : '';
        if (item.status === 'available') return `${name} ${lat || status}`;
        return lat && item.status !== 'timeout' && item.status !== 'unreachable'
          ? `${name} ${status} (${lat})`
          : `${name} ${status}`;
      });
    if (items.length > 0) {
      lines.push(kv(sh.aiTlsLabel, items.join(' · '), locale));
    }
  }

  if (data.view.failed.length > 0) {
    lines.push(kv(sh.unreachableLabel, joinList(data.view.failed.map((l) => l.label), locale), locale));
  }
  if (data.baselineSummary) {
    lines.push(kv(sh.baselineLabel, cleanPeriod(data.baselineSummary), locale));
  }
  if (data.diffSummary) {
    lines.push(kv(sh.diffLabel, cleanPeriod(data.diffSummary), locale));
  }

  lines.push(kv(sh.retestLabel, `${SITE_ORIGIN}${localePath('/split-routing-test/', locale)}`, locale));
  return maskIPsInPlainText(lines.join('\n'));
}
