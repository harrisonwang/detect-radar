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
  if (row.state === 'leak') {
    const names = row.meta?.dnsVerdict?.networks?.map((n) => dnsProvider(n)).filter(Boolean);
    if (names && names.length > 0) {
      return s.dnsLeakWithNames(joinList(names, locale));
    }
    return s.dnsLeakFallback;
  }
  const dnsLabels = getDnsStatus(locale);
  const vState = row.meta?.dnsVerdict?.state;
  const statusLabel =
    vState && vState in dnsLabels
      ? dnsLabels[vState].title
      : row.state === 'coherent'
        ? dnsLabels.clear.title
        : dnsLabels.unknown.title;
  if (/dns/i.test(statusLabel)) return statusLabel;
  return s.dnsStatusLine(statusLabel);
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

function originSummaryLabel(report: ReportModel, locale: Locale): string {
  const status = report.identity.ipOrigin?.status;
  if (!status || status === 'unknown') return '';
  const oc = getMessages(locale).home.identity.ipOrigin;
  if (status === 'broadcast' || status === 'cloud_region') return oc.broadcast;
  if (status === 'native') return oc.native;
  if (status === 'anycast') return oc.anycast;
  return '';
}

function formatSecondaryExit(report: ReportModel, locale: Locale): string {
  const { secondaryIp, secondaryFamily, secondaryLeaked } = report.identity;
  if (!secondaryIp || !secondaryFamily) return '';
  const addr = maskIPText(secondaryIp);
  const leaked = secondaryLeaked ? wrapParen(getMessages(locale).home.shareText.leakedTag, locale) : '';
  return `${secondaryFamily} ${addr}${leaked}`;
}

function formatRadarGradeHeadline(report: ReportModel, locale: Locale, sep: string): string {
  const m = getMessages(locale);
  const gr = report.radarSummary.grade;
  const sc = m.home.grade.shareCount;
  const countParts: string[] = [];
  if (gr.grade === '?') {
    countParts.push(
      gr.outerUnknownCount > 0 ? sc.limitedCount(gr.outerUnknownCount) : sc.limitedExit,
    );
  } else {
    countParts.push(sc.anomalies(gr.anomalyCount));
    if (gr.outerHintCount > 0) countParts.push(sc.hints(gr.outerHintCount));
    if (gr.outerUnknownCount > 0) countParts.push(sc.limitedCount(gr.outerUnknownCount));
  }
  return `${gr.grade} · ${gr.title}${sep}${gr.emojiBar}${sep}${countParts.join(' · ')}`;
}

export function formatHomeShareText(
  report: ReportModel,
  locale: Locale = 'zh-CN',
  terminalCompare?: CompareSession | null,
): string {
  const m = getMessages(locale);
  const s = m.home.shareText;
  const localeCfg = getLocaleConfig(locale);
  const pipe = localeCfg.pipeSeparator;
  const modeTag = wrapParen(m.home.scenarios[report.scenario].label, locale);
  const titleLine = `${localeCfg.brandTitleSuffix} ${formatRadarGradeHeadline(report, locale, pipe)}${modeTag}`;
  const lines: string[] = [titleLine];

  const abnormalCount = report.findings.filter(
    (f) => f.severity === 'leak' || f.severity === 'contradiction' || f.severity === 'caution',
  ).length;
  const summary =
    report.radarSummary.verdictState === 'coherent' && abnormalCount === 0
      ? m.home.diagnosis.noIssues
      : report.radarSummary.headline;
  lines.push(kv(s.summaryLabel, summary, locale));

  if (report.identity.present) {
    const extraTags: string[] = [...report.identity.flags];
    const originTag = originSummaryLabel(report, locale);
    if (originTag) {
      extraTags.push(originTag);
    }
    if (report.identity.stackPreference) {
      extraTags.push(m.home.identity.stackPref[report.identity.stackPreference]);
    }
    if (report.identity.blacklist.length > 0) {
      extraTags.push(`${s.blacklistTag}: ${joinList(report.identity.blacklist, locale)}`);
    }
    const geo = report.identity.geo && report.identity.geo !== '—' ? report.identity.geo : '';
    const org = report.identity.org && report.identity.org !== '—' ? report.identity.org : '';
    const asn =
      report.identity.asn && report.identity.asn !== '—' && report.identity.asn !== org
        ? report.identity.asn
        : '';
    const usage = report.identity.status === 'ready' ? report.identity.usageLabel : '';
    const primaryExit = formatExitLine(report.identity.ip, [geo, org, asn, usage], extraTags, locale);
    const secondaryExit = formatSecondaryExit(report, locale);
    lines.push(kv(s.exitLabel, secondaryExit ? `${primaryExit}${pipe}${secondaryExit}` : primaryExit, locale));

    if (typeof report.identity.humanRatio === 'number' && Number.isFinite(report.identity.humanRatio)) {
      const pct = Math.round(Math.max(0, Math.min(100, report.identity.humanRatio)) * 10) / 10;
      const pctStr = Number.isInteger(pct) ? String(pct) : pct.toFixed(1);
      lines.push(kv(m.home.identity.humanTrafficShort, `${pctStr}%`, locale));
    }
  } else {
    lines.push(kv(s.exitLabel, m.common.unavailable, locale));
  }

  if (report.scenario === 'strict' && report.consistency.length > 0) {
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

  const colon = getLocaleConfig(locale).colonSeparator;
  const fpAbnormal = report.environment
    .filter((r) => r.key !== 'hardware' && (r.state === 'leak' || r.state === 'contradiction'))
    .map((r) => `${r.label}${colon}${r.value}`);
  lines.push(kv(s.fpLabel, fpAbnormal.length > 0 ? fpAbnormal.join(pipe) : m.home.diagnosis.noIssues, locale));

  const connHintBlip = report.radarSummary.grade.blips.find((b) => b.id.startsWith('conn_'));
  if (connHintBlip) {
    const rttParts: string[] = [];
    if (report.rtt?.clientMinMS != null) {
      rttParts.push(`${m.home.identity.rttLatency} ${report.rtt.clientMinMS.toFixed(1)} ms`);
    }
    if (report.rtt?.estMTU != null) {
      rttParts.push(`MTU ${report.rtt.estMTU}`);
    }
    const connVal =
      rttParts.length > 0
        ? `${connHintBlip.label}${wrapParen(rttParts.join(' · '), locale)}`
        : connHintBlip.label;
    lines.push(kv(m.home.identity.rttTitle, connVal, locale));
  }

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
  const pipe = ' · ';
  const title = report.scenario === 'daily' ? s.titleDaily : s.titleStrict;
  const rows: ForumRow[] = [];

  rows.push({
    label: s.gradeLabel,
    value: formatRadarGradeHeadline(report, locale, pipe),
  });

  const abnormalCount = report.findings.filter(
    (f) => f.severity === 'leak' || f.severity === 'contradiction' || f.severity === 'caution',
  ).length;
  const summary =
    report.radarSummary.verdictState === 'coherent' && abnormalCount === 0
      ? m.home.diagnosis.noIssues
      : report.radarSummary.headline;
  rows.push({ label: s.summaryLabel, value: summary });

  if (report.identity.present) {
    const extraTags: string[] = [...report.identity.flags];
    const originTag = originSummaryLabel(report, locale);
    if (originTag) {
      extraTags.push(originTag);
    }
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
      rows.push({
        label: idCopy.humanTrafficShort,
        value: `${pctStr}%${wrapParen('Cloudflare Radar', locale)}`,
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
    const connHintBlip = report.radarSummary.grade.blips.find((b) => b.id.startsWith('conn_'));
    if (connHintBlip) {
      netParts.push(connHintBlip.label);
    }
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

  const colon = getLocaleConfig(locale).colonSeparator;
  const fpAbnormal = report.environment
    .filter((r) => r.key !== 'hardware' && (r.state === 'leak' || r.state === 'contradiction'))
    .map((r) => `${r.label}${colon}${r.value}`);
  rows.push({
    label: s.fpLabel,
    value: fpAbnormal.length > 0 ? fpAbnormal.join(pipe) : m.home.diagnosis.noIssues,
  });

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
  const cliCmd = getLocaleConfig(locale).cliCmd;
  return { title, rows, pageUrl, cliCmd };
}

export function formatHomeForumMarkdown(
  report: ReportModel,
  locale: Locale = 'zh-CN',
  terminalCompare?: CompareSession | null,
): string {
  const s = getMessages(locale).home.shareText;
  const { rows, pageUrl, cliCmd } = buildHomeForumRows(report, locale, terminalCompare);
  const head = s.forumMdHeader;
  const body = rows.map((r) => `| ${escapeMdCell(r.label)} | ${escapeMdCell(r.value)} |`).join('\n');
  const footer = s.forumMdFooter(pageUrl, cliCmd);
  return maskIPsInPlainText(`${head}\n${body}\n\n${footer}`);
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
  const footer = s.forumBBCodeFooter(pageUrl, cliCmd);
  return maskIPsInPlainText(`[b]${title}[/b]\n${body}\n${footer}`);
}
