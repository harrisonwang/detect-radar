import { getMessages, joinList, localePath, type Locale } from '../i18n';
import { formatCompareLocation, formatCompareOperator, formatCompareUsageType } from './comparePresentation';
import { dnsProvider } from './dnsPresentation';
import { canonicalIP, sameIP, sameIPv6Prefix64 } from './ip';
import { maskIP, maskIPsInText } from './ipDisplay';
import type { ReportModel, ReadoutRow } from './report';
import type { CompareSession, DNSExit, DNSVerdict } from './types';
import type { WebRTCVerdictReason, WebRTCVerdictState } from './webrtcCheck';
import { ipv6MTUAsymmetry, type IPv6VerdictReason, type IPv6VerdictState, type StackExit } from './ipv6Check';
import { countryFlag } from './countryFlag';
import type { SplitView } from './splitRoute';

const SITE_ORIGIN = 'https://detectradar.com';

export function maskIPText(ip: string): string {
  return maskIP(ip, 'star');
}

export function maskIPsInPlainText(text: string): string {
  return maskIPsInText(text, 'star');
}

function cleanPeriod(text: string): string {
  return text.trim().replace(/[。；.;]+$/, '');
}

function wrapParen(text: string, locale: Locale): string {
  return locale === 'en' ? ` (${text})` : `（${text}）`;
}

function kv(label: string, value: string, locale: Locale): string {
  return locale === 'en' ? `- ${label}: ${value}` : `- ${label}：${value}`;
}

function formatExitLine(
  ip: string | undefined,
  parts: (string | undefined)[],
  extraTags: string[] = [],
  locale: Locale = 'zh-CN',
): string {
  const masked = ip ? maskIPText(ip) : '';
  const meta = [...parts, ...extraTags].map((s) => s?.trim()).filter(Boolean);
  if (!masked && meta.length === 0) return getMessages(locale).common.unavailable;
  if (!masked) return meta.join(' · ');
  if (meta.length === 0) return masked;
  return `${masked}${wrapParen(meta.join(' · '), locale)}`;
}

function formatVerdictWithNote(title: string, note: string, locale: Locale): string {
  if (!note) return title;
  return locale === 'en' ? `${title} — ${note}` : `${title}${wrapParen(note, locale)}`;
}

function formatConsistencyRow(row: ReadoutRow, locale: Locale): string {
  const m = getMessages(locale);
  const s = m.home.shareText;
  if (row.state === 'coherent') return s.consistencyOk(row.label);
  if (row.compare && row.compare.ip !== m.common.unknown) {
    return s.consistencyMismatch(row.label, row.compare.browser, row.compare.ip);
  }
  return `${row.label}${locale === 'en' ? ': ' : '：'}${row.value}`;
}

function formatHomeDNSLeak(row: ReadoutRow, locale: Locale): string {
  const s = getMessages(locale).home.shareText;
  if (row.state === 'leak') {
    const names = row.meta?.dnsVerdict?.networks?.map((n) => dnsProvider(n)).filter(Boolean);
    if (names && names.length > 0) {
      return s.dnsLeakWithNames(joinList(names, locale));
    }
    return s.dnsLeakFallback;
  }
  return s.dnsStatusLine(row.value);
}

function formatHomeWebRTCLeak(row: ReadoutRow, locale: Locale): string {
  const s = getMessages(locale).home.shareText;
  if (row.state === 'leak') return s.webrtcLeak;
  if (row.state === 'coherent') return s.webrtcClear;
  return s.webrtcUnknown;
}

function formatHomeIPv6Leak(row: ReadoutRow, locale: Locale): string {
  const s = getMessages(locale).home.shareText;
  if (row.state === 'leak' || row.meta?.ipv6Kind === 'leaked') return s.ipv6Leak;
  if (row.meta?.ipv6Kind === 'unknown') return s.ipv6Unknown;
  if (row.meta?.ipv6Kind === 'dual-stack') return s.ipv6Dual;
  if (row.meta?.ipv6Kind === 'matches-exit') return s.ipv6Match;
  return s.ipv6None;
}

function formatSecondaryExit(report: ReportModel, locale: Locale): string {
  const { secondaryIp, secondaryFamily, secondaryLeaked } = report.identity;
  if (!secondaryIp || !secondaryFamily) return '';
  const addr = maskIPText(secondaryIp);
  const leaked = secondaryLeaked ? wrapParen(getMessages(locale).home.shareText.leakedTag, locale) : '';
  return `${secondaryFamily} ${addr}${leaked}`;
}

export function formatHomeShareText(
  report: ReportModel,
  locale: Locale = 'zh-CN',
  terminalCompare?: CompareSession | null,
): string {
  const m = getMessages(locale);
  const s = m.home.shareText;
  const pipe = locale === 'en' ? ' | ' : '｜';
  const titleLine = report.scenario === 'daily' ? s.titleDaily : s.titleStrict;
  const lines: string[] = [titleLine];

  const abnormalCount = report.findings.filter(
    (f) => f.severity === 'leak' || f.severity === 'contradiction' || f.severity === 'caution',
  ).length;
  const summary =
    report.verdict.state === 'coherent' && abnormalCount === 0
      ? m.home.diagnosis.noIssues
      : abnormalCount > 0
        ? s.summaryWithCount(report.verdict.headline, abnormalCount)
        : report.verdict.headline;
  lines.push(kv(s.summaryLabel, summary, locale));

  if (report.identity.present) {
    const extraTags: string[] = [...report.identity.flags];
    if (report.identity.stackPreference) {
      extraTags.push(m.home.identity.stackPref[report.identity.stackPreference]);
    }
    if (report.identity.blacklist.length > 0) extraTags.push(s.blacklistTag);
    const geo = report.identity.geo && report.identity.geo !== '—' ? report.identity.geo : '';
    const asn = report.identity.asn && report.identity.asn !== '—' ? report.identity.asn : '';
    const usage = report.identity.status === 'ready' ? report.identity.usageLabel : '';
    const primaryExit = formatExitLine(report.identity.ip, [geo, asn, usage], extraTags, locale);
    const secondaryExit = formatSecondaryExit(report, locale);
    lines.push(kv(s.exitLabel, secondaryExit ? `${primaryExit}${pipe}${secondaryExit}` : primaryExit, locale));
  } else {
    lines.push(kv(s.exitLabel, m.common.unavailable, locale));
  }

  if (report.consistency.length > 0) {
    const allCoherent = report.consistency.every((r) => r.state === 'coherent');
    lines.push(
      kv(
        s.consistencyLabel,
        allCoherent ? s.consistencyAllOk : report.consistency.map((r) => formatConsistencyRow(r, locale)).join(pipe),
        locale,
      ),
    );
  }

  if (report.leaks.length > 0) {
    const leakParts: string[] = [];
    const dnsRow = report.leaks.find((r) => r.key === 'dns');
    const webrtcRow = report.leaks.find((r) => r.key === 'webrtc');
    const ipv6Row = report.leaks.find((r) => r.key === 'ipv6');
    if (dnsRow) leakParts.push(formatHomeDNSLeak(dnsRow, locale));
    if (webrtcRow) leakParts.push(formatHomeWebRTCLeak(webrtcRow, locale));
    if (ipv6Row) leakParts.push(formatHomeIPv6Leak(ipv6Row, locale));
    if (leakParts.length > 0) {
      lines.push(kv(s.leaksLabel, leakParts.join(pipe), locale));
    }
  }

  const fpAbnormal = report.environment
    .filter((r) => r.key !== 'hardware' && r.state !== 'coherent')
    .map((r) => `${r.label}${locale === 'en' ? ': ' : ''}${r.value}`);
  lines.push(kv(s.fpLabel, fpAbnormal.length > 0 ? fpAbnormal.join(pipe) : m.home.diagnosis.noIssues, locale));

  if (terminalCompare?.status === 'completed' && terminalCompare.terminal && terminalCompare.comparison) {
    const tc = m.home.identity.terminalCompare;
    const reasonKey = terminalCompare.comparison.reason as keyof typeof tc.verdict;
    const verdictText = tc.verdict[reasonKey] ?? tc.verdict.missing_endpoint;
    const term = terminalCompare.terminal;
    const termParts = [
      formatCompareLocation(term, locale),
      formatCompareOperator(term, locale),
      term.asn,
      formatCompareUsageType(term, locale),
      term.connection?.est_mtu ? `MTU ${term.connection.est_mtu}` : undefined,
    ];
    const termSummary = `${s.terminalSidePrefix} ${formatExitLine(term.ip, termParts, [], locale)}`;
    lines.push(kv(s.terminalCompareLabel, `${verdictText}${pipe}${termSummary}`, locale));
  }

  lines.push(kv(s.retestLabel, `${SITE_ORIGIN}${localePath('/', locale)}`, locale));
  return maskIPsInPlainText(lines.join('\n'));
}

interface ForumRow {
  label: string;
  value: string;
}

function escapeMdCell(raw: string): string {
  return raw.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function buildHomeForumRows(
  report: ReportModel,
  locale: Locale,
  terminalCompare?: CompareSession | null,
): { title: string; rows: ForumRow[]; pageUrl: string; cliCmd: string } {
  const m = getMessages(locale);
  const s = m.home.shareText;
  const idCopy = m.home.identity;
  const pipe = locale === 'en' ? ' · ' : ' · ';
  const title = report.scenario === 'daily' ? s.titleDaily : s.titleStrict;
  const rows: ForumRow[] = [];

  const abnormalCount = report.findings.filter(
    (f) => f.severity === 'leak' || f.severity === 'contradiction' || f.severity === 'caution',
  ).length;
  const summary =
    report.verdict.state === 'coherent' && abnormalCount === 0
      ? m.home.diagnosis.noIssues
      : abnormalCount > 0
        ? s.summaryWithCount(report.verdict.headline, abnormalCount)
        : report.verdict.headline;
  rows.push({ label: s.summaryLabel, value: summary });

  if (report.identity.present) {
    const extraTags: string[] = [...report.identity.flags];
    if (report.identity.stackPreference) {
      extraTags.push(idCopy.stackPref[report.identity.stackPreference]);
    }
    const geo = report.identity.geo && report.identity.geo !== '—' ? report.identity.geo : '';
    const org = report.identity.org && report.identity.org !== '—' ? report.identity.org : '';
    const asn = report.identity.asn && report.identity.asn !== '—' ? report.identity.asn : '';
    const usage = report.identity.status === 'ready' ? report.identity.usageLabel : '';
    const primaryExit = formatExitLine(report.identity.ip, [geo, org, asn, usage], extraTags, locale);
    const secondaryExit = formatSecondaryExit(report, locale);
    rows.push({
      label: s.exitLabel,
      value: secondaryExit ? `${primaryExit}${pipe}${secondaryExit}` : primaryExit,
    });

    if (typeof report.identity.humanRatio === 'number' && Number.isFinite(report.identity.humanRatio)) {
      const pct = Math.round(Math.max(0, Math.min(100, report.identity.humanRatio)) * 10) / 10;
      const pctStr = Number.isInteger(pct) ? String(pct) : pct.toFixed(1);
      const tag = pct >= 70 ? idCopy.humanHigh : pct >= 40 ? idCopy.humanMid : idCopy.humanLow;
      rows.push({
        label: idCopy.humanTrafficShort,
        value: `${pctStr}%${wrapParen(`${tag} · Cloudflare Radar`, locale)}`,
      });
    }

    const blVal =
      report.identity.blacklist.length > 0
        ? `${idCopy.blacklistHit(report.identity.blacklist.length)}${wrapParen(joinList(report.identity.blacklist, locale), locale)}`
        : idCopy.blacklistClean;
    rows.push({ label: idCopy.blacklist, value: blVal });
  } else {
    rows.push({ label: s.exitLabel, value: m.common.unavailable });
  }

  if (report.leaks.length > 0) {
    const leakParts: string[] = [];
    const dnsRow = report.leaks.find((r) => r.key === 'dns');
    const webrtcRow = report.leaks.find((r) => r.key === 'webrtc');
    const ipv6Row = report.leaks.find((r) => r.key === 'ipv6');
    if (dnsRow) leakParts.push(formatHomeDNSLeak(dnsRow, locale));
    if (webrtcRow) leakParts.push(formatHomeWebRTCLeak(webrtcRow, locale));
    if (ipv6Row) leakParts.push(formatHomeIPv6Leak(ipv6Row, locale));
    if (leakParts.length > 0) {
      rows.push({ label: s.leaksLabel, value: leakParts.join(pipe) });
    }
  }

  if (report.rtt && (report.rtt.clientMinMS != null || report.rtt.estMTU != null)) {
    const netParts: string[] = [];
    if (report.rtt.clientMinMS != null) netParts.push(`${idCopy.rttLatency} ${report.rtt.clientMinMS.toFixed(1)} ms`);
    if (report.rtt.estMTU != null) netParts.push(`MTU ${report.rtt.estMTU}`);
    if (netParts.length > 0) {
      rows.push({ label: idCopy.rttTitle, value: netParts.join(pipe) });
    }
  }

  if (report.scenario === 'strict' && report.consistency.length > 0) {
    const allCoherent = report.consistency.every((r) => r.state === 'coherent');
    rows.push({
      label: s.consistencyLabel,
      value: allCoherent ? s.consistencyAllOk : report.consistency.map((r) => formatConsistencyRow(r, locale)).join(pipe),
    });
  }

  if (terminalCompare?.status === 'completed' && terminalCompare.terminal && terminalCompare.comparison) {
    const tc = idCopy.terminalCompare;
    const reasonKey = terminalCompare.comparison.reason as keyof typeof tc.verdict;
    const verdictText = tc.verdict[reasonKey] ?? tc.verdict.missing_endpoint;
    const term = terminalCompare.terminal;
    const termParts = [
      formatCompareLocation(term, locale),
      formatCompareOperator(term, locale),
      term.asn,
      formatCompareUsageType(term, locale),
      term.connection?.est_mtu ? `MTU ${term.connection.est_mtu}` : undefined,
    ];
    const termSummary = `${s.terminalSidePrefix} ${formatExitLine(term.ip, termParts, [], locale)}`;
    rows.push({ label: s.terminalCompareLabel, value: `${verdictText}${pipe}${termSummary}` });
  }

  const pageUrl = `${SITE_ORIGIN}${localePath('/', locale)}`;
  const cliCmd = locale === 'en' ? 'curl -sL detectradar.com/en/' : 'curl -sL detectradar.com';
  return { title, rows, pageUrl, cliCmd };
}

export function formatHomeForumMarkdown(
  report: ReportModel,
  locale: Locale = 'zh-CN',
  terminalCompare?: CompareSession | null,
): string {
  const { rows, pageUrl, cliCmd } = buildHomeForumRows(report, locale, terminalCompare);
  const head = locale === 'en' ? '| Field | Result |\n| --- | --- |' : '| 项目 | 结果 |\n| --- | --- |';
  const body = rows.map((r) => `| ${escapeMdCell(r.label)} | ${escapeMdCell(r.value)} |`).join('\n');
  const footer =
    locale === 'en'
      ? `> Checked via [DetectRadar](${pageUrl}) · CLI: \`${cliCmd}\``
      : `> 检测来源：[DetectRadar](${pageUrl}) · 终端复测：\`${cliCmd}\``;
  return maskIPsInPlainText(`${head}\n${body}\n\n${footer}`);
}

export function formatHomeForumBBCode(
  report: ReportModel,
  locale: Locale = 'zh-CN',
  terminalCompare?: CompareSession | null,
): string {
  const { title, rows, pageUrl, cliCmd } = buildHomeForumRows(report, locale, terminalCompare);
  const sep = locale === 'en' ? ': ' : '：';
  const body = rows.map((r) => `${r.label}${sep}${r.value}`).join('\n');
  const footer =
    locale === 'en'
      ? `Checked via [url=${pageUrl}]DetectRadar[/url] (CLI: ${cliCmd})`
      : `检测来源：[url=${pageUrl}]DetectRadar[/url]（终端：${cliCmd}）`;
  return maskIPsInPlainText(`[b]${title}[/b]\n${body}\n${footer}`);
}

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
    type: 'public' | 'access' | 'hosting';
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
    const sep = locale === 'en' ? ', ' : '，';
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
  const pipe = locale === 'en' ? ' | ' : '｜';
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
}

export function formatSplitShareText(data: SplitShareTextInput, locale: Locale = 'zh-CN'): string {
  const m = getMessages(locale);
  const sh = m.split.share;
  const lines: string[] = [sh.textTitle];

  lines.push(kv(sh.summaryLabel, data.headline, locale));

  const allGroups = [...data.view.groups, ...(data.view.terminalGroup ? [data.view.terminalGroup] : [])];
  for (const g of allGroups) {
    const flag = countryFlag(g.countryCode);
    const meta = [
      `${flag ? `${flag} ` : ''}${g.place}`.trim(),
      g.asn || undefined,
      typeof g.avgLatencyMs === 'number' ? `${g.avgLatencyMs}ms` : undefined,
      g.isIPv6 ? 'IPv6' : undefined,
    ];
    const head = formatExitLine(g.ip, meta, [], locale);
    const sites = joinList(g.leaves.map((l) => l.label), locale);
    lines.push(locale === 'en' ? `  • ${head}: ${sites}` : `  • ${head}：${sites}`);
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

export async function copyShareText(
  text: string,
  locale: Locale = 'zh-CN',
  successMessage?: string,
): Promise<string> {
  const c = getMessages(locale).common;
  const okMsg = successMessage ?? c.textCopied;
  try {
    await navigator.clipboard.writeText(text);
    return okMsg;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', '');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      textarea.style.pointerEvents = 'none';
      document.body.appendChild(textarea);
      textarea.select();
      const copied = document.execCommand('copy');
      textarea.remove();
      if (copied) return okMsg;
    } catch {
    }
    return c.copyFailed;
  }
}
