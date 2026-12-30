import { countryName, getLocaleConfig, getMessages, type Locale } from '../../i18n';
import { displayIP } from '../../lib/ipDisplay';
import {
  CATEGORY_ORDER,
  countryFlag,
  type SplitCategory,
  type SplitCategoryRow,
  type SplitDrift,
  type SplitGroup,
  type SplitLeaf,
  type SplitView,
} from '../../lib/splitRoute';
import {
  AI_API_ORDER,
  AI_TOOL_ORDER,
  formatAILatency,
  formatCompactProxyMode,
  isAIFail,
  isSplitDomesticOnly,
  sortSplitGroups,
} from '../../lib/terminalRouteFormat';
import type {
  AIProbeItem,
  PlatformRegionID,
  PlatformRegionItem,
  TerminalDiagnostics,
  TerminalProxyInfo,
} from '../../lib/types';

export { formatAILatency, isAIFail };

export interface SplitActiveFocus {
  id: string;
  branchKey: string;
  origin: 'browser' | 'terminal';
  linkedBranchKey?: string;
  headline: string;
  ip: string;
  meta: string;
  explain?: string;
  subNote?: string;
  driftNote?: string;
}

export interface SplitConnectorLine {
  key: string;
  branchKey: string;
  origin: 'browser' | 'terminal';
  dashed: boolean;
  d: string;
  arrow: string;
}

interface MobileRow {
  key: string;
  label: string;
  kind: 'bypass' | 'category' | 'site';
  leaves: SplitLeaf[];
  isPinned: boolean;
}

export interface SplitStageModel {
  aiProbeGroups: { key: 'tools' | 'api'; label: string; probes: AIProbeItem[] }[];
  platformRegions: PlatformRegionItem[];
  hasAIProbes: boolean;
  terminalMatchedGroup: SplitGroup | null;
  terminalExitGroup: SplitGroup | null;
  hasBrowserExits: boolean;
  terminalSameExit: boolean;
  browserBranchCount: number;
  failedRows: SplitCategoryRow[];
  mobileGroups: SplitGroup[];
}

const PLATFORM_REGION_ORDER: readonly PlatformRegionID[] = ['google', 'apple', 'cloudflare'];
const MOBILE_CATEGORY_ORDER: readonly SplitCategory[] = [
  'ai', 'social', 'community', 'dev', 'payment', 'crypto', 'prediction', 'domestic',
];

export function deriveSplitStageModel(
  view: SplitView,
  hasTerminal: boolean,
  terminalDiagnostics: TerminalDiagnostics | null,
  locale: Locale,
): SplitStageModel {
  const m = getMessages(locale);
  const s = m.split;
  const tc = m.home.identity.terminalCompare;
  const aiItems = terminalDiagnostics && terminalDiagnostics.ai_probes ? terminalDiagnostics.ai_probes : [];
  const aiById = new Map(aiItems.map((i) => [i.id, i]));
  const aiToolProbes = AI_TOOL_ORDER.map((id) => aiById.get(id)).filter((x): x is AIProbeItem => Boolean(x));
  const aiApiProbes = AI_API_ORDER.map((id) => aiById.get(id)).filter((x): x is AIProbeItem => Boolean(x));
  const aiProbeGroups = (
    [
      { key: 'tools', label: tc.aiRowTools, probes: aiToolProbes },
      { key: 'api', label: tc.aiRowApi, probes: aiApiProbes },
    ] as const
  ).filter((g) => g.probes.length > 0);

  const regItems = terminalDiagnostics && terminalDiagnostics.platform_regions ? terminalDiagnostics.platform_regions : [];
  const regById = new Map(regItems.map((i) => [i.id, i]));
  const platformRegions = PLATFORM_REGION_ORDER.map((id) => regById.get(id)).filter((x): x is PlatformRegionItem => Boolean(x));

  const terminalMatchedGroup = hasTerminal ? (view.groups.find((g) => g.terminalJoined) || null) : null;
  const terminalExitGroup = hasTerminal ? (view.terminalGroup || terminalMatchedGroup) : null;
  const hasBrowserExits = view.groups.length > 0;
  const hasNonDomesticBrowserExit = view.groups.some((g) => !isSplitDomesticOnly(g));
  const terminalSameExit = Boolean(terminalMatchedGroup && (!hasNonDomesticBrowserExit || !isSplitDomesticOnly(terminalMatchedGroup)));
  const browserBranchCount = view.groups.length + (view.failed.length > 0 ? 1 : 0);

  const failedRows: SplitCategoryRow[] = [];
  for (const cat of CATEGORY_ORDER) {
    const hits = view.failed.filter((l) => l.category === cat);
    if (hits.length > 0) failedRows.push({ key: cat, label: s.cat[cat], leaves: hits });
  }

  return {
    aiProbeGroups: [...aiProbeGroups],
    platformRegions,
    hasAIProbes: aiProbeGroups.length > 0 || platformRegions.length > 0,
    terminalMatchedGroup,
    terminalExitGroup,
    hasBrowserExits,
    terminalSameExit,
    browserBranchCount,
    failedRows,
    mobileGroups: sortSplitGroups(view.groups, true),
  };
}

export function buildMobileGroupLayout(
  g: SplitGroup,
  locale: Locale,
  drifts: Map<string, SplitDrift>,
  expandedMobileGroups: Record<string, boolean>,
) {
  const s = getMessages(locale).split;
  const ext = g.leaves.filter((l) => l.kind === 'site');
  const allRows: MobileRow[] = [];
  if (g.bypassLeaves.length > 0) {
    allRows.push({ key: 'bypass', label: s.mobileCat.bypass, kind: 'bypass', leaves: g.bypassLeaves, isPinned: true });
  }
  const byCat = new Map<SplitCategory, SplitLeaf[]>();
  for (const leaf of ext) {
    if (!leaf.category) continue;
    const list = byCat.get(leaf.category) || [];
    list.push(leaf);
    byCat.set(leaf.category, list);
  }
  for (const cat of MOBILE_CATEGORY_ORDER) {
    const leaves = byCat.get(cat);
    if (!leaves || leaves.length === 0) continue;
    allRows.push({ key: cat, label: s.mobileCat[cat], kind: 'category', leaves, isPinned: leaves.some((l) => drifts.has(l.key)) });
  }
  if (ext.length <= 6 || allRows.length <= 3) {
    return { visibleRows: allRows, hiddenRows: [] as MobileRow[], hiddenSiteCount: 0, canFold: false, expanded: false };
  }
  const visibleKeys = new Set<string>();
  for (const r of allRows) if (r.isPinned) visibleKeys.add(r.key);
  for (const r of allRows) {
    if (visibleKeys.size >= 3) break;
    visibleKeys.add(r.key);
  }
  const visibleRows = allRows.filter((r) => visibleKeys.has(r.key));
  const hiddenRows = allRows.filter((r) => !visibleKeys.has(r.key));
  const hiddenSiteCount = hiddenRows.reduce((sum, r) => sum + r.leaves.length, 0);
  if (hiddenRows.length < 2 || hiddenSiteCount < 3) {
    return { visibleRows: allRows, hiddenRows: [] as MobileRow[], hiddenSiteCount: 0, canFold: false, expanded: false };
  }
  const expanded = Boolean(expandedMobileGroups[g.key]);
  return { visibleRows: expanded ? allRows : visibleRows, hiddenRows, hiddenSiteCount, canFold: true, expanded };
}

export function formatDriftTag(d: SplitDrift): string {
  const pf = countryFlag(d.prevCountry);
  const cf = countryFlag(d.currCountry);
  if (d.kind === 'failed') return `${pf || d.prevCountry || '?'}→×`;
  if (d.kind === 'recovered') return `×→${cf || d.currCountry || '?'}`;
  if (pf && cf && d.prevCountry !== d.currCountry) return `${pf}→${cf}`;
  return '≠';
}

function formatDriftNote(d: SplitDrift, locale: Locale): string {
  const s = getMessages(locale).split;
  const pf = countryFlag(d.prevCountry);
  const cf = countryFlag(d.currCountry);
  const prevLabel = `${pf ? `${pf} ` : ''}${d.prevPlace || d.prevIp}`.trim();
  const currLabel = `${cf ? `${cf} ` : ''}${d.currPlace || d.currIp}`.trim();
  if (d.kind === 'failed') return s.baselineFailedNote(prevLabel);
  if (d.kind === 'recovered') return s.baselineRecoveredNote(currLabel);
  return s.baselineChangeNote(prevLabel, currLabel);
}

export function shortRouteTag(p: TerminalProxyInfo | null | undefined, locale: Locale): string {
  return formatCompactProxyMode(p, locale, { includeAddr: true });
}

function fullRouteSummary(diag: TerminalDiagnostics | null | undefined, locale: Locale): string {
  const p = diag ? diag.proxy : undefined;
  if (!p) return '';
  const tc = getMessages(locale).home.identity.terminalCompare;
  const parts: string[] = [];
  const modeLabel = tc.diagProxyMode[p.mode] || tc.diagProxyMode.unknown;
  if (p.mode === 'system_proxy' && p.system_host) parts.push(`${modeLabel} ${p.system_host}`);
  else if (p.mode === 'pac' && p.pac_host) parts.push(`${modeLabel} ${p.pac_host}`);
  else if (p.mode === 'tun_and_proxy' && (p.system_host || p.pac_host)) parts.push(`${modeLabel} (${p.system_host || p.pac_host})`);
  else parts.push(modeLabel);
  if (p.fake_ip_dns) parts.push(tc.diagFakeIP);
  if (!p.tun_active && p.mode !== 'direct') parts.push(tc.diagTunOff);
  if (p.env_proxy) parts.push(`HTTPS_PROXY=${p.env_proxy}`);
  else if (diag && diag.source !== 'bar') parts.push(tc.diagEnvUnset);
  return parts.join(' · ');
}

export function createSplitFocusBuilders(opts: {
  locale: Locale;
  view: SplitView;
  hasTerminal: boolean;
  terminalDiagnostics: TerminalDiagnostics | null;
  terminalMatchedGroup: SplitGroup | null;
  terminalSameExit: boolean;
  hasBrowserExits: boolean;
  revealed: boolean;
  drifts: Map<string, SplitDrift>;
}) {
  const { locale, view, hasTerminal, terminalDiagnostics, terminalMatchedGroup, terminalSameExit, hasBrowserExits, revealed, drifts } = opts;
  const s = getMessages(locale).split;
  const tc = getMessages(locale).home.identity.terminalCompare;
  const proxyInfo = terminalDiagnostics ? terminalDiagnostics.proxy : undefined;

  const buildGroupMeta = (g: SplitGroup, latencyMs?: number): string => {
    const flag = countryFlag(g.countryCode);
    const parts = [`${flag ? `${flag} ` : ''}${g.place}${g.asn ? ` (${g.asn})` : ''}`.trim()];
    if (typeof latencyMs === 'number') parts.push(`${latencyMs}ms`);
    else if (typeof g.avgLatencyMs === 'number') parts.push(`${g.avgLatencyMs}ms`);
    if (g.isIPv6) parts.push('IPv6');
    return parts.filter(Boolean).join(' · ');
  };

  return {
    browserGroup(g: SplitGroup): SplitActiveFocus {
      return {
        id: `browser-group:${g.key}`, branchKey: `browser:${g.key}`, origin: 'browser',
        linkedBranchKey: hasTerminal && g.terminalJoined ? `terminal:${g.key}` : undefined,
        headline: '', ip: g.ip, meta: buildGroupMeta(g),
      };
    },
    terminalGroup(g: SplitGroup): SplitActiveFocus {
      const flag = countryFlag(g.countryCode);
      const parts = [`${flag ? `${flag} ` : ''}${g.place}${g.asn ? ` (${g.asn})` : ''}`.trim()];
      if (g.isIPv6) parts.push('IPv6');
      if (terminalSameExit) parts.push(s.terminalSameExit);
      else if (hasBrowserExits) parts.push(s.terminalSplitExit);
      let subNote: string | undefined;
      if (proxyInfo) {
        const sep = getLocaleConfig(locale).colonSeparator;
        const routeSummary = fullRouteSummary(terminalDiagnostics, locale);
        const linesOut = [routeSummary ? `${tc.diagRouteRow}${sep}${routeSummary}` : '', proxyInfo.cli_mismatch ? tc.diagCliMismatch : ''].filter(Boolean);
        if (linesOut.length > 0) subNote = linesOut.join('\n');
      }
      return {
        id: `terminal-group:${g.key}`, branchKey: `terminal:${g.key}`, origin: 'terminal',
        linkedBranchKey: terminalMatchedGroup ? `browser:${g.key}` : undefined,
        headline: '', ip: g.ip, meta: parts.filter(Boolean).join(' · '), subNote,
      };
    },
    ai(g: SplitGroup, item: AIProbeItem): SplitActiveFocus {
      const flag = countryFlag(g.countryCode);
      const name = tc.diagProbeName[item.id] || item.id;
      const statusText = tc.aiShortStatus[item.status] || item.status;
      return {
        id: `ai:${g.key}:${item.id}`, branchKey: `terminal:${g.key}`, origin: 'terminal',
        headline: `${name} · ${statusText}`, ip: g.ip,
        meta: [`${flag ? `${flag} ` : ''}${g.place}`.trim(), formatAILatency(item.latency_ms), shortRouteTag(proxyInfo, locale)].filter(Boolean).join(' · '),
        explain: tc.aiTipExplain[item.status],
        subNote: proxyInfo && proxyInfo.cli_mismatch ? tc.diagCliMismatch : undefined,
      };
    },
    region(g: SplitGroup, item: PlatformRegionItem): SplitActiveFocus {
      const name = tc.platformRegionName[item.id] || item.id;
      const regionLabel = item.country ? countryName(item.country, locale) : tc.platformRegionUnavailable;
      const exitLabel = g.countryCode ? countryName(g.countryCode, locale) : g.place;
      const statusText = item.status === 'mismatch' ? tc.platformRegionMismatch : item.status === 'ok' ? tc.platformRegionMatch : '';
      const explain = item.status === 'mismatch' && item.id === 'google'
        ? tc.platformRegionGoogleMismatchHint(regionLabel)
        : item.id === 'google' ? tc.platformRegionGoogleExplain : tc.platformRegionOtherExplain;
      return {
        id: `region:${g.key}:${item.id}`, branchKey: `terminal:${g.key}`, origin: 'terminal',
        headline: `${name} · ${regionLabel}`, ip: g.ip,
        meta: [statusText, exitLabel].filter(Boolean).join(' · '), explain,
      };
    },
    leaf(g: SplitGroup, leaf: SplitLeaf): SplitActiveFocus {
      const d = drifts.get(leaf.key);
      return {
        id: `leaf:${g.key}:${leaf.key}`, branchKey: `browser:${g.key}`, origin: 'browser',
        headline: s.sees(leaf.label), ip: g.ip, meta: buildGroupMeta(g, leaf.latencyMs),
        driftNote: d ? formatDriftNote(d, locale) : undefined,
      };
    },
    mobileLeaf(g: SplitGroup, leaf: SplitLeaf): SplitActiveFocus {
      const d = drifts.get(leaf.key);
      const meta = [typeof leaf.latencyMs === 'number' ? s.mobileRttDetail(leaf.latencyMs) : g.place, g.ip ? displayIP(g.ip, revealed) : ''].filter(Boolean).join(' · ');
      return {
        id: `leaf:${g.key}:${leaf.key}`, branchKey: `browser:${g.key}`, origin: 'browser',
        headline: leaf.label, ip: '', meta, driftNote: d ? formatDriftNote(d, locale) : undefined,
      };
    },
    bypassLeaf(g: SplitGroup, leaf: SplitLeaf): SplitActiveFocus {
      const info = leaf.h3Bypass;
      const tcpIp = info ? info.tcpIp : '';
      const tcpGroup = tcpIp ? view.groups.find((x) => x.ip === tcpIp) : undefined;
      const tcpCC = (tcpGroup ? tcpGroup.countryCode : '') || (info && info.tcpCountry ? info.tcpCountry : '');
      const tcpFlag = countryFlag(tcpCC);
      const tcpPlace = (tcpGroup ? tcpGroup.place : '') || (tcpCC ? (/^[A-Z]{2}$/i.test(tcpCC) ? countryName(tcpCC, locale) : tcpCC) : '');
      const tcpLine = tcpIp ? s.h3TipTcpLine(`${tcpFlag ? `${tcpFlag} ` : ''}${tcpPlace}`.trim(), tcpIp) : '';
      const h3Flag = countryFlag(g.countryCode || (info && info.h3Country ? info.h3Country : ''));
      const h3Line = s.h3TipH3Line(`${h3Flag ? `${h3Flag} ` : ''}${g.place}`.trim(), g.ip);
      return {
        id: `bypass:${g.key}:${leaf.key}`, branchKey: `browser:${g.key}`, origin: 'browser',
        headline: s.h3TipHeadline(leaf.label), ip: '', meta: [tcpLine, h3Line].filter(Boolean).join('\n'), subNote: s.h3TipAdvice,
      };
    },
    failed(leaf: SplitLeaf): SplitActiveFocus {
      const d = drifts.get(leaf.key);
      return {
        id: `failed:${leaf.key}`, branchKey: 'browser:__failed__', origin: 'browser',
        headline: leaf.label, ip: '', meta: s.unreachableHint, driftNote: d ? formatDriftNote(d, locale) : undefined,
      };
    },
  };
}

function orthogonalPath(x0: number, y0: number, x1: number, y1: number, midX: number): string {
  const dy = y1 - y0;
  if (Math.abs(dy) < 2) return `M ${x0} ${y0} L ${x1} ${y1}`;
  const r = Math.min(6, Math.abs(dy) / 2, Math.max(2, (midX - x0) / 2), Math.max(2, (x1 - midX) / 2));
  const sy = dy > 0 ? 1 : -1;
  return [`M ${x0} ${y0}`, `L ${midX - r} ${y0}`, `Q ${midX} ${y0} ${midX} ${y0 + sy * r}`, `L ${midX} ${y1 - sy * r}`, `Q ${midX} ${y1} ${midX + r} ${y1}`, `L ${x1} ${y1}`].join(' ');
}

export function measureSplitConnectorLines(
  graphEl: HTMLElement | null,
  browserOriginEl: HTMLElement | null,
  terminalOriginEl: HTMLElement | null,
  browserBranchCount: number,
): { svgW: number; svgH: number; lines: SplitConnectorLine[] } {
  if (!graphEl || !browserOriginEl) return { svgW: 0, svgH: 0, lines: [] };
  const gRect = graphEl.getBoundingClientRect();
  if (gRect.width <= 0 || gRect.height <= 0) return { svgW: 0, svgH: 0, lines: [] };
  const bRect = browserOriginEl.getBoundingClientRect();
  const bx = Math.round(bRect.right - gRect.left + 4);
  const by = Math.round(bRect.top + bRect.height / 2 - gRect.top);
  const tRect = terminalOriginEl ? terminalOriginEl.getBoundingClientRect() : null;
  const tx = tRect ? Math.round(tRect.right - gRect.left + 4) : bx;
  const ty = tRect ? Math.round(tRect.top + tRect.height / 2 - gRect.top) : by;
  const originRight = Math.max(bx, tx);
  const nextLines: SplitConnectorLine[] = [];

  graphEl.querySelectorAll<HTMLElement>('[data-sr-head]').forEach((headEl) => {
    const bKey = headEl.dataset.srHead || '';
    const origin = headEl.dataset.srOrigin === 'terminal' ? 'terminal' : 'browser';
    const dashed = headEl.dataset.srDashed === 'true';
    const hRect = headEl.getBoundingClientRect();
    const hx = Math.round(hRect.left - gRect.left - 5);
    const hy = Math.round(hRect.top + hRect.height / 2 - gRect.top);
    const arrow = `M ${hx - 5} ${hy - 3.5} L ${hx} ${hy} L ${hx - 5} ${hy + 3.5}`;
    if (origin === 'browser') {
      const trunkX = Math.round(originRight + Math.max(36, hx - originRight) * 0.52);
      const d = browserBranchCount <= 1 && Math.abs(hy - by) <= 3 ? `M ${bx} ${hy} L ${hx} ${hy}` : orthogonalPath(bx, by, hx, hy, trunkX);
      nextLines.push({ key: `b:${bKey}`, branchKey: bKey, origin: 'browser', dashed, d, arrow });
    } else if (tRect) {
      const trunkX = Math.round(tx + Math.max(24, hx - tx) * 0.5);
      const d = Math.abs(hy - ty) <= 3 ? `M ${tx} ${hy} L ${hx} ${hy}` : orthogonalPath(tx, ty, hx, hy, trunkX);
      nextLines.push({ key: `t:${bKey}`, branchKey: bKey, origin: 'terminal', dashed: false, d, arrow });
    }
  });
  return { svgW: Math.round(gRect.width), svgH: Math.round(gRect.height), lines: nextLines };
}
