import { countryName, getLocaleConfig, getMessages, joinList, localePath, type Locale } from '../../i18n';
import type { IconName } from '../../lib/icons';
import { GRADE_THEME_COLOR } from '../radar';
import type { ReportModel, Severity } from '../../lib/report';
import { pickOwn } from '../../lib/recordLookup';
import type { ScanDiff } from '../../lib/scanHistory';
import type { RadarGrade } from '../../lib/types';

export const SPECIALIST_TOOL_LINKS: Record<string, string> = {
  'dns-leak': '/dns-leak-test/',
  'webrtc-leak': '/webrtc-leak-test/',
  'ipv6-leak': '/ipv6-leak-test/',
};

export const GUIDE_LINKS: Record<string, { path: string; kind: 'fix' | 'explain' }> = {
  'dns-leak': { path: '/guides/fix-dns-leak/', kind: 'fix' },
  'webrtc-leak': { path: '/guides/fix-webrtc-leak/', kind: 'fix' },
  'ipv6-leak': { path: '/guides/fix-ipv6-leak/', kind: 'fix' },
  'tz-mismatch': { path: '/guides/timezone-language-mismatch/', kind: 'fix' },
  'lang-mismatch': { path: '/guides/timezone-language-mismatch/', kind: 'fix' },
  datacenter: { path: '/guides/datacenter-vs-residential-ip/', kind: 'explain' },
  'high-auto-cloud': { path: '/guides/datacenter-vs-residential-ip/', kind: 'explain' },
  blacklist: { path: '/guides/dnsbl-ip-blacklist-check-explained/', kind: 'fix' },
  'proxy-flag': { path: '/guides/datacenter-vs-residential-ip/', kind: 'explain' },
  'tor-exit': { path: '/guides/datacenter-vs-residential-ip/', kind: 'explain' },
  'fraud-score': { path: '/guides/ip-quality-score-explained/', kind: 'explain' },
  'fp-hooked': { path: '/guides/understanding-score-and-modes/', kind: 'explain' },
  'webgl-mismatch': { path: '/guides/understanding-score-and-modes/', kind: 'explain' },
  webdriver: { path: '/guides/understanding-score-and-modes/', kind: 'explain' },
};

const ENV = import.meta.env;
const partnerEnabled =
  ENV.PUBLIC_PARTNER_ENABLED === true ||
  ENV.PUBLIC_PARTNER_ENABLED === 'true' ||
  ENV.PUBLIC_PARTNER_ENABLED === '1';
const IP_QUALITY_FINDINGS = new Set(['datacenter', 'blacklist', 'proxy-flag', 'fraud-score']);

function envText(key: string): string {
  const val = ENV[key];
  return typeof val === 'string' ? val.trim() : '';
}

function shortFindingName(shortMap: Record<string, string>, id: string): string {
  return pickOwn(shortMap, id, id);
}

function partnerSlug(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || 'partner';
  } catch {
    return 'partner';
  }
}

function prioritizeFindings(ids: string[]): string[] {
  return [...ids].sort((a, b) => (a.endsWith('-leak') ? 0 : 1) - (b.endsWith('-leak') ? 0 : 1));
}

function shortPlace(geo: string): string {
  if (!geo || geo === '—') return '';
  return geo.split('·')[0].trim();
}

export type DiagnosisDiffView =
  | { kind: 'same' }
  | { kind: 'transition'; strike: boolean; beforeText: string; afterText: string; afterColor: string; exitNote: string }
  | { kind: 'single'; text: string; color: string; exitNote: string };

export interface PartnerOffer {
  id: string;
  url: string;
  code: string;
  badge: string;
  title: string;
  cta: string;
}

export interface PersistedLeakHint {
  text: string;
  guideHref?: string;
  guideLabel?: string;
}

interface CleanCheckRow {
  icon: IconName;
  color: string;
  text: string;
}

export function buildSeverityMeta(locale: Locale): Record<Severity, { color: string; dot: string; soft: string; border: string; label: string; icon: IconName }> {
  const sev = getMessages(locale).home.diagnosis.sev;
  return {
    leak: { color: 'var(--leak-text)', dot: 'var(--leak)', soft: 'var(--leak-soft)', border: 'var(--leak-border)', label: sev.leak, icon: 'triangle-exclamation' },
    contradiction: { color: 'var(--warn-text)', dot: 'var(--warn)', soft: 'var(--warn-soft)', border: 'var(--warn-border)', label: sev.contradiction, icon: 'not-equal' },
    caution: { color: 'var(--warn-text)', dot: 'var(--warn)', soft: 'var(--warn-soft)', border: 'var(--warn-border)', label: sev.caution, icon: 'circle-exclamation' },
    info: { color: 'var(--text-secondary)', dot: 'var(--unknown)', soft: 'var(--unknown-soft)', border: 'var(--border-subtle)', label: sev.info, icon: 'circle-info' },
  };
}

export function buildDiffView(
  scanDiff: ScanDiff | null,
  report: ReportModel | null,
  locale: Locale,
): DiagnosisDiffView | null {
  if (!scanDiff || !report) return null;
  if (!scanDiff.hasMeaningfulChange) return { kind: 'same' };
  const msg = getMessages(locale);
  const d = msg.home.diagnosis;
  const h = msg.home.history;
  const shortMap = d.findingShort as Record<string, string>;
  const shortName = (id: string) => shortFindingName(shortMap, id);
  const formatList = (ids: string[]) => joinList(prioritizeFindings(ids).slice(0, 2).map(shortName), locale);

  const resolved = prioritizeFindings(scanDiff.resolvedFindings);
  const added = prioritizeFindings(scanDiff.newFindings);
  const activeSorted = report.findings
    .filter((f) => f.severity !== 'info')
    .sort((a, b) => (a.severity === 'leak' ? 0 : 1) - (b.severity === 'leak' ? 0 : 1));

  const prevPlace = shortPlace(scanDiff.prev.geo);
  const curPlace = shortPlace(report.identity.geo);
  const exitNote = scanDiff.ipChanged
    ? prevPlace && curPlace && prevPlace !== curPlace
      ? `${prevPlace} → ${curPlace}`
      : h.exitSwitched
    : '';

  if (resolved.length > 0 && added.length === 0) {
    let afterText = d.noIssues;
    let afterColor = 'var(--sig)';
    if (activeSorted.length === 1) {
      afterText = shortName(activeSorted[0].id);
      afterColor = activeSorted[0].severity === 'leak' ? 'var(--leak)' : 'var(--warn)';
    } else if (activeSorted.length > 1) {
      afterText = h.remainingMore(shortName(activeSorted[0].id), activeSorted.length);
      afterColor = activeSorted.some((f) => f.severity === 'leak') ? 'var(--leak)' : 'var(--warn)';
    }
    return { kind: 'transition', strike: true, beforeText: formatList(resolved), afterText, afterColor, exitNote: '' };
  }

  if (added.length > 0) {
    const addedHasLeak = added.some((id) => {
      const found = activeSorted.find((f) => f.id === id);
      return Boolean(found && found.severity === 'leak');
    });
    const addedColor = addedHasLeak ? 'var(--leak)' : 'var(--warn)';
    if (resolved.length > 0) {
      return { kind: 'transition', strike: true, beforeText: formatList(resolved), afterText: formatList(added), afterColor: addedColor, exitNote: '' };
    }
    if (scanDiff.prev.findingIds.length === 0) {
      return { kind: 'transition', strike: false, beforeText: d.noIssues, afterText: formatList(added), afterColor: addedColor, exitNote: '' };
    }
    return { kind: 'single', text: h.added(formatList(added)), color: addedColor, exitNote: '' };
  }

  if (scanDiff.gradeChanged) {
    const formatGrade = (g: RadarGrade) => (g === '?' ? msg.home.grade.titles.unknown : h.gradeLabel(g));
    return {
      kind: 'transition',
      strike: false,
      beforeText: formatGrade(scanDiff.prevGrade),
      afterText: formatGrade(scanDiff.currentGrade),
      afterColor: GRADE_THEME_COLOR[scanDiff.currentGrade],
      exitNote: '',
    };
  }
  if (exitNote) return { kind: 'single', text: exitNote, color: 'var(--text-secondary)', exitNote: '' };
  return { kind: 'same' };
}

export function resolvePartnerOffer(report: ReportModel | null, locale: Locale): PartnerOffer | null {
  if (!partnerEnabled || !report) return null;
  const d = getMessages(locale).home.diagnosis;
  const suffix = getLocaleConfig(locale).telemetrySuffix;
  const url = envText(`PUBLIC_PARTNER_URL_${suffix}`) || envText('PUBLIC_PARTNER_URL');
  if (!url) return null;
  const hasIPQualityIssue =
    report.findings.some((f) => IP_QUALITY_FINDINGS.has(f.id)) ||
    (typeof report.identity.humanRatio === 'number' && report.identity.humanRatio < 50);
  if (!hasIPQualityIssue) return null;
  return {
    id: envText(`PUBLIC_PARTNER_ID_${suffix}`) || envText('PUBLIC_PARTNER_ID') || partnerSlug(url),
    url,
    code: envText(`PUBLIC_PARTNER_CODE_${suffix}`) || envText('PUBLIC_PARTNER_CODE'),
    badge: envText(`PUBLIC_PARTNER_BADGE_${suffix}`) || envText('PUBLIC_PARTNER_BADGE') || d.partnerBadge,
    title: envText(`PUBLIC_PARTNER_TITLE_${suffix}`) || envText('PUBLIC_PARTNER_TITLE') || d.partnerTitle,
    cta: envText(`PUBLIC_PARTNER_CTA_${suffix}`) || envText('PUBLIC_PARTNER_CTA') || d.partnerCta,
  };
}

export function buildPersistedLeakHint(
  scanDiff: ScanDiff | null,
  report: ReportModel | null,
  locale: Locale,
): PersistedLeakHint | null {
  if (!scanDiff || scanDiff.persistedLeakFindings.length === 0) return null;
  const msg = getMessages(locale);
  const shortMap = msg.home.diagnosis.findingShort as Record<string, string>;
  const h = msg.home.history;
  const ordered = prioritizeFindings(scanDiff.persistedLeakFindings);
  const listText = joinList(ordered.map((id) => shortFindingName(shortMap, id)), locale);
  const guideEntry = GUIDE_LINKS[ordered[0]];
  const matched = report ? report.findings.find((f) => f.id === ordered[0]) : undefined;
  const guideHref = guideEntry
    ? `${localePath(guideEntry.path, locale)}${matched && matched.guideHash ? matched.guideHash : ''}`
    : undefined;
  return {
    text: scanDiff.ipChanged ? h.persistedLeakAfterSwitch(listText) : h.persistedLeakSameExit(listText),
    guideHref,
    guideLabel: guideHref ? h.persistedLeakGuideCta : undefined,
  };
}

export function buildCleanCheckRows(report: ReportModel | null, locale: Locale): CleanCheckRow[] {
  if (!report) return [];
  const cc = getMessages(locale).home.diagnosis.cleanChecks;
  const gr = report.radarSummary.grade;
  const blips = gr.blips;
  const rows: CleanCheckRow[] = [];

  const tlUnknowns = blips.filter((b) => b.quadrant === 'TL' && b.ring === 'outer_unknown').map((b) => b.label);
  if (tlUnknowns.length === 0) {
    rows.push({ icon: 'circle-check', color: 'var(--sig)', text: cc.leaks });
  } else {
    const clearLeaks = ['WebRTC', 'DNS', 'IPv6'].filter((name) => !tlUnknowns.includes(name));
    rows.push({
      icon: 'circle-info',
      color: 'var(--unknown)',
      text: clearLeaks.length > 0
        ? cc.leaksPartial(joinList(clearLeaks, locale), joinList(tlUnknowns, locale))
        : cc.leaksAllUnknown(joinList(tlUnknowns, locale)),
    });
  }

  rows.push({ icon: 'circle-check', color: 'var(--sig)', text: cc.reputation });

  const brTzUnknown = blips.some((b) => b.quadrant === 'BR' && b.ring === 'outer_unknown');
  const strictRegionMismatch =
    report.modes.strict.findingIds.includes('tz-mismatch') ||
    report.modes.strict.findingIds.includes('lang-mismatch');
  if (report.scenario === 'daily') {
    rows.push({ icon: 'circle-check', color: 'var(--sig)', text: strictRegionMismatch ? cc.envDailyRegionExempt : cc.envDaily });
  } else if (brTzUnknown) {
    rows.push({ icon: 'circle-info', color: 'var(--unknown)', text: cc.envStrictTzUnknown });
  } else {
    rows.push({ icon: 'circle-check', color: 'var(--sig)', text: cc.envStrict });
  }

  const exitLabel = pickOwn(cc.exitLabels, report.identity.ipType, cc.exitLabels.unknown);
  const connHint = blips.find((b) => b.id.startsWith('conn_'));
  const hasBroadcastHint = blips.some((b) => b.id === 'broadcast_ip');
  const hasDcHint = blips.some((b) => b.id === 'datacenter' && b.ring === 'outer_hint');
  const hasRelayHint = blips.some((b) => b.id === 'icloud_relay' && b.ring === 'outer_hint');
  const hasExitUnknown = blips.some((b) => b.id === 'exit_unknown');
  const origin = report.identity.ipOrigin;
  const originReg = origin && origin.registry_country ? countryName(origin.registry_country, locale) : '';
  const originGeo = origin && origin.geo_country ? countryName(origin.geo_country, locale) : '';

  if (gr.grade === 'SS') {
    rows.push({ icon: 'circle-check', color: 'var(--sig)', text: cc.exitSS(exitLabel) });
  } else if (report.scenario === 'daily') {
    if (hasRelayHint) rows.push({ icon: 'circle-info', color: 'var(--info)', text: cc.exitDailyRelay });
    else if (hasDcHint) rows.push({ icon: 'circle-info', color: 'var(--info)', text: cc.exitDailyDatacenter });
    else if (report.identity.ipType === 'unknown') rows.push({ icon: 'circle-info', color: 'var(--unknown)', text: cc.exitDailyUnknown });
    else rows.push({ icon: 'circle-check', color: 'var(--sig)', text: cc.exitDaily(exitLabel) });
  } else if (hasExitUnknown) {
    rows.push({
      icon: 'circle-info',
      color: connHint || hasBroadcastHint ? 'var(--info)' : 'var(--unknown)',
      text: connHint
        ? cc.exitUnknownConnHint(connHint.label)
        : hasBroadcastHint
          ? cc.exitUnknownBroadcast
          : cc.exitUnknown,
    });
  } else if (connHint && hasBroadcastHint) {
    rows.push({ icon: 'circle-info', color: 'var(--info)', text: cc.exitConnAndBroadcastHint(exitLabel, connHint.label) });
  } else if (connHint) {
    rows.push({ icon: 'circle-info', color: 'var(--info)', text: cc.exitConnHint(exitLabel, connHint.label) });
  } else if (hasBroadcastHint) {
    rows.push({
      icon: 'circle-info',
      color: 'var(--info)',
      text: gr.connClean
        ? cc.exitBroadcastHint(exitLabel, originReg, originGeo)
        : cc.exitBroadcastConnUnknown(exitLabel, originReg, originGeo),
    });
  } else if (!gr.connClean) {
    rows.push({ icon: 'circle-info', color: 'var(--unknown)', text: cc.exitConnUnknown(exitLabel) });
  } else {
    rows.push({ icon: 'circle-check', color: 'var(--sig)', text: cc.exitPlain(exitLabel) });
  }

  return rows;
}
