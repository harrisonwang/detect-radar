import { getLocaleConfig, getMessages, joinList, localePath, type Locale } from '../i18n';
import { formatCompareLocation, formatCompareOperator, formatCompareUsageType } from './comparePresentation';
import { dnsProvider, getDnsStatus } from './dnsPresentation';
import type { ReadoutRow, ReportModel } from './report';
import {
  copyShareText,
  formatExitLine,
  kv,
  maskIPsInPlainText,
  maskIPText,
  SITE_ORIGIN,
  wrapParen,
} from './shareSummaryFormat';
import {
  formatDNSShareText,
  formatIPv6ShareText,
  formatSplitShareText,
  formatWebRTCShareText,
  type DNSShareTextInput,
  type IPv6ShareTextInput,
  type SplitShareTextInput,
  type WebRTCShareTextInput,
} from './shareSummaryTools';
import type { CompareSession } from './types';

export {
  copyShareText,
  formatDNSShareText,
  formatIPv6ShareText,
  formatSplitShareText,
  formatWebRTCShareText,
  maskIPsInPlainText,
  maskIPText,
  type DNSShareTextInput,
  type IPv6ShareTextInput,
  type SplitShareTextInput,
  type WebRTCShareTextInput,
};

function formatConsistencyRow(row: ReadoutRow, locale: Locale): string {
  const m = getMessages(locale);
  const s = m.home.shareText;
  if (row.state === 'coherent') return s.consistencyOk(row.label);
  if (row.compare && row.compare.ip !== m.common.unknown) {
    return s.consistencyMismatch(row.label, row.compare.browser, row.compare.ip);
  }
  const cfg = getLocaleConfig(locale);
  return `${row.label}${cfg.isChinese ? ' ' : cfg.colonSeparator}${m.common.unknown}`;
}

function formatHomeDNSLeak(row: ReadoutRow, locale: Locale): string {
  const s = getMessages(locale).home.shareText;
  const verdict = row.meta ? row.meta.dnsVerdict : undefined;
  if (row.state === 'leak') {
    const rawNets = verdict && verdict.networks ? verdict.networks : [];
    const names = rawNets.map((n) => dnsProvider(n)).filter(Boolean);
    return names.length > 0 ? s.dnsLeakWithNames(joinList(names, locale)) : s.dnsLeakFallback;
  }
  const dnsLabels = getDnsStatus(locale);
  const vState = verdict ? verdict.state : '';
  const statusLabel =
    vState && vState in dnsLabels
      ? dnsLabels[vState].title
      : row.state === 'coherent'
        ? dnsLabels.clear.title
        : dnsLabels.unknown.title;
  return /dns/i.test(statusLabel) ? statusLabel : s.dnsStatusLine(statusLabel);
}

function formatHomeWebRTCLeak(row: ReadoutRow, locale: Locale): string {
  const s = getMessages(locale).home.shareText;
  if (row.state === 'leak') return s.webrtcLeak;
  return row.state === 'coherent' ? s.webrtcClear : s.webrtcUnknown;
}

function formatHomeIPv6Leak(row: ReadoutRow, locale: Locale): string {
  const s = getMessages(locale).home.shareText;
  const kind = row.meta ? row.meta.ipv6Kind : undefined;
  if (row.state === 'leak' || kind === 'leaked') return s.ipv6Leak;
  if (kind === 'unknown') return s.ipv6Unknown;
  if (kind === 'dual-stack') return s.ipv6Dual;
  if (kind === 'matches-exit') return s.ipv6Match;
  return s.ipv6None;
}

function originSummaryLabel(report: ReportModel, locale: Locale): string {
  const origin = report.identity.ipOrigin;
  if (!origin || origin.status === 'unknown') return '';
  const oc = getMessages(locale).home.identity.ipOrigin;
  if (origin.status === 'broadcast' || origin.status === 'cloud_region') return oc.broadcast;
  if (origin.status === 'native') return oc.native;
  return origin.status === 'anycast' ? oc.anycast : '';
}

function formatSecondaryExit(report: ReportModel, locale: Locale): string {
  const { secondaryIp, secondaryFamily, secondaryLeaked } = report.identity;
  if (!secondaryIp || !secondaryFamily) return '';
  const leaked = secondaryLeaked ? wrapParen(getMessages(locale).home.shareText.leakedTag, locale) : '';
  return `${secondaryFamily} ${maskIPText(secondaryIp)}${leaked}`;
}

function formatRadarGradeHeadline(report: ReportModel, locale: Locale, sep: string): string {
  const gr = report.radarSummary.grade;
  const sc = getMessages(locale).home.grade.shareCount;
  const countParts: string[] = [];
  if (gr.grade === '?') {
    countParts.push(gr.outerUnknownCount > 0 ? sc.limitedCount(gr.outerUnknownCount) : sc.limitedExit);
  } else {
    countParts.push(sc.anomalies(gr.anomalyCount));
    if (gr.outerHintCount > 0) countParts.push(sc.hints(gr.outerHintCount));
    if (gr.outerUnknownCount > 0) countParts.push(sc.limitedCount(gr.outerUnknownCount));
  }
  return `${gr.grade} · ${gr.title}${sep}${gr.emojiBar}${sep}${countParts.join(' · ')}`;
}

function buildHomeParts(report: ReportModel, locale: Locale, terminalCompare?: CompareSession | null) {
  const m = getMessages(locale);
  const s = m.home.shareText;
  const idCopy = m.home.identity;
  const id = report.identity;
  const abnormalCount = report.findings.filter(
    (f) => f.severity === 'leak' || f.severity === 'contradiction' || f.severity === 'caution',
  ).length;
  const summary =
    report.radarSummary.verdictState === 'coherent' && abnormalCount === 0
      ? m.home.diagnosis.noIssues
      : report.radarSummary.headline;

  const extraTags: string[] = [...id.flags];
  const originTag = originSummaryLabel(report, locale);
  if (originTag) extraTags.push(originTag);
  if (id.stackPreference) extraTags.push(idCopy.stackPref[id.stackPreference]);
  const geo = id.geo && id.geo !== '—' ? id.geo : '';
  const org = id.org && id.org !== '—' ? id.org : '';
  const asn = id.asn && id.asn !== '—' ? id.asn : '';
  const usage = id.status === 'ready' ? id.usageLabel : '';
  const secondaryExit = formatSecondaryExit(report, locale);
  const humanPct =
    typeof id.humanRatio === 'number' && Number.isFinite(id.humanRatio)
      ? Math.round(Math.max(0, Math.min(100, id.humanRatio)) * 10) / 10
      : null;
  const humanPctStr = humanPct !== null ? (Number.isInteger(humanPct) ? String(humanPct) : humanPct.toFixed(1)) : '';

  const leakParts: string[] = [];
  const dnsRow = report.leaks.find((r) => r.key === 'dns');
  const webrtcRow = report.leaks.find((r) => r.key === 'webrtc');
  const ipv6Row = report.leaks.find((r) => r.key === 'ipv6');
  if (dnsRow) leakParts.push(formatHomeDNSLeak(dnsRow, locale));
  if (webrtcRow) leakParts.push(formatHomeWebRTCLeak(webrtcRow, locale));
  if (ipv6Row) leakParts.push(formatHomeIPv6Leak(ipv6Row, locale));

  const colon = getLocaleConfig(locale).colonSeparator;
  const fpAbnormal = report.environment
    .filter((r) => r.key !== 'hardware' && (r.state === 'leak' || r.state === 'contradiction'))
    .map((r) => `${r.label}${colon}${r.value}`);
  const consistencyAllOk = report.consistency.every((r) => r.state === 'coherent');

  const connHintBlip = report.radarSummary.grade.blips.find((b) => b.id.startsWith('conn_'));
  const rttParts: string[] = [];
  if (report.rtt) {
    if (report.rtt.clientMinMS !== undefined) rttParts.push(`${idCopy.rttLatency} ${report.rtt.clientMinMS.toFixed(1)} ms`);
    if (report.rtt.estMTU !== undefined) rttParts.push(`MTU ${report.rtt.estMTU}`);
  }

  let terminalVerdict = '';
  let terminalSummary = '';
  if (terminalCompare && terminalCompare.status === 'completed' && terminalCompare.terminal && terminalCompare.comparison) {
    const tc = idCopy.terminalCompare;
    const reasonKey = terminalCompare.comparison.reason as keyof typeof tc.verdict;
    terminalVerdict = tc.verdict[reasonKey] || tc.verdict.missing_endpoint;
    const term = terminalCompare.terminal;
    const estMtu = term.connection && term.connection.est_mtu ? `MTU ${term.connection.est_mtu}` : undefined;
    const termParts = [
      formatCompareLocation(term, locale),
      formatCompareOperator(term, locale),
      term.asn,
      formatCompareUsageType(term, locale),
      estMtu,
    ];
    terminalSummary = `${s.terminalSidePrefix} ${formatExitLine(term.ip, termParts, [], locale)}`;
  }

  return {
    m, s, idCopy, id, summary, extraTags, geo, org, asn, usage, secondaryExit,
    humanPctStr, leakParts, fpAbnormal, consistencyAllOk, connHintBlip, rttParts,
    terminalVerdict, terminalSummary,
  };
}

export function formatHomeShareText(
  report: ReportModel,
  locale: Locale = 'zh-CN',
  terminalCompare?: CompareSession | null,
): string {
  const p = buildHomeParts(report, locale, terminalCompare);
  const localeCfg = getLocaleConfig(locale);
  const pipe = localeCfg.pipeSeparator;
  const modeTag = wrapParen(p.m.home.scenarios[report.scenario].label, locale);
  const lines: string[] = [
    `${localeCfg.brandTitleSuffix} ${formatRadarGradeHeadline(report, locale, pipe)}${modeTag}`,
    kv(p.s.summaryLabel, p.summary, locale),
  ];

  if (p.id.present) {
    const tags = p.id.blacklist.length > 0
      ? [...p.extraTags, `${p.s.blacklistTag}: ${joinList(p.id.blacklist, locale)}`]
      : p.extraTags;
    const asnText = p.asn && p.asn !== p.org ? p.asn : '';
    const primaryExit = formatExitLine(p.id.ip, [p.geo, p.org, asnText, p.usage], tags, locale);
    lines.push(kv(p.s.exitLabel, p.secondaryExit ? `${primaryExit}${pipe}${p.secondaryExit}` : primaryExit, locale));
    if (p.humanPctStr) lines.push(kv(p.idCopy.humanTrafficShort, `${p.humanPctStr}%`, locale));
  } else {
    lines.push(kv(p.s.exitLabel, p.m.common.unavailable, locale));
  }

  if (report.scenario === 'strict' && report.consistency.length > 0) {
    lines.push(kv(p.s.consistencyLabel, p.consistencyAllOk ? p.s.consistencyAllOk : report.consistency.map((r) => formatConsistencyRow(r, locale)).join(pipe), locale));
  }
  if (p.leakParts.length > 0) lines.push(kv(p.s.leaksLabel, p.leakParts.join(pipe), locale));
  lines.push(kv(p.s.fpLabel, p.fpAbnormal.length > 0 ? p.fpAbnormal.join(pipe) : p.m.home.diagnosis.noIssues, locale));

  if (p.connHintBlip) {
    const connVal = p.rttParts.length > 0 ? `${p.connHintBlip.label}${wrapParen(p.rttParts.join(' · '), locale)}` : p.connHintBlip.label;
    lines.push(kv(p.idCopy.rttTitle, connVal, locale));
  }
  if (p.terminalVerdict) lines.push(kv(p.s.terminalCompareLabel, `${p.terminalVerdict}${pipe}${p.terminalSummary}`, locale));
  lines.push(kv(p.s.retestLabel, `${SITE_ORIGIN}${localePath('/', locale)}`, locale));
  return maskIPsInPlainText(lines.join('\n'));
}

interface ForumRow {
  label: string;
  value: string;
}

function escapeMdCell(raw: string): string {
  return raw.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function buildHomeForumRows(report: ReportModel, locale: Locale, terminalCompare?: CompareSession | null) {
  const p = buildHomeParts(report, locale, terminalCompare);
  const pipe = ' · ';
  const title = report.scenario === 'daily' ? p.s.titleDaily : p.s.titleStrict;
  const rows: ForumRow[] = [
    { label: p.s.gradeLabel, value: formatRadarGradeHeadline(report, locale, pipe) },
    { label: p.s.summaryLabel, value: p.summary },
  ];

  if (p.id.present) {
    const primaryExit = formatExitLine(p.id.ip, [p.geo, p.org, p.asn, p.usage], p.extraTags, locale);
    rows.push({ label: p.s.exitLabel, value: p.secondaryExit ? `${primaryExit}${pipe}${p.secondaryExit}` : primaryExit });
    if (p.humanPctStr) rows.push({ label: p.idCopy.humanTrafficShort, value: `${p.humanPctStr}%${wrapParen('Cloudflare Radar', locale)}` });
    const blVal = p.id.blacklist.length > 0
      ? `${p.idCopy.blacklistHit(p.id.blacklist.length)}${wrapParen(joinList(p.id.blacklist, locale), locale)}`
      : p.idCopy.blacklistClean;
    rows.push({ label: p.idCopy.blacklist, value: blVal });
  } else {
    rows.push({ label: p.s.exitLabel, value: p.m.common.unavailable });
  }

  if (p.leakParts.length > 0) rows.push({ label: p.s.leaksLabel, value: p.leakParts.join(pipe) });
  if (p.rttParts.length > 0) {
    const netParts = p.connHintBlip ? [p.connHintBlip.label, ...p.rttParts] : p.rttParts;
    rows.push({ label: p.idCopy.rttTitle, value: netParts.join(pipe) });
  }
  if (report.scenario === 'strict' && report.consistency.length > 0) {
    rows.push({ label: p.s.consistencyLabel, value: p.consistencyAllOk ? p.s.consistencyAllOk : report.consistency.map((r) => formatConsistencyRow(r, locale)).join(pipe) });
  }
  rows.push({ label: p.s.fpLabel, value: p.fpAbnormal.length > 0 ? p.fpAbnormal.join(pipe) : p.m.home.diagnosis.noIssues });
  if (p.terminalVerdict) rows.push({ label: p.s.terminalCompareLabel, value: `${p.terminalVerdict}${pipe}${p.terminalSummary}` });

  return { title, rows, pageUrl: `${SITE_ORIGIN}${localePath('/', locale)}`, cliCmd: getLocaleConfig(locale).cliCmd };
}

export function formatHomeForumMarkdown(
  report: ReportModel,
  locale: Locale = 'zh-CN',
  terminalCompare?: CompareSession | null,
): string {
  const s = getMessages(locale).home.shareText;
  const { rows, pageUrl, cliCmd } = buildHomeForumRows(report, locale, terminalCompare);
  const body = rows.map((r) => `| ${escapeMdCell(r.label)} | ${escapeMdCell(r.value)} |`).join('\n');
  return maskIPsInPlainText(`${s.forumMdHeader}\n${body}\n\n${s.forumMdFooter(pageUrl, cliCmd)}`);
}

export function formatHomeForumBBCode(
  report: ReportModel,
  locale: Locale = 'zh-CN',
  terminalCompare?: CompareSession | null,
): string {
  const s = getMessages(locale).home.shareText;
  const { title, rows, pageUrl, cliCmd } = buildHomeForumRows(report, locale, terminalCompare);
  const sep = getLocaleConfig(locale).colonSeparator;
  const body = rows.map((r) => `${r.label}${sep}${r.value}`).join('\n');
  return maskIPsInPlainText(`[b]${title}[/b]\n${body}\n${s.forumBBCodeFooter(pageUrl, cliCmd)}`);
}
