<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { countryName, getLocaleConfig, getMessages, type Locale } from '../../i18n';
  import { displayIP, displayIPsInText } from '../../lib/ipDisplay';
  import {
    CATEGORY_ORDER,
    countryFlag,
    type SplitCategory,
    type SplitCategoryRow,
    type SplitDrift,
    type SplitGroup,
    type SplitLeaf,
    type SplitStatus,
    type SplitView,
  } from '../../lib/splitRoute';
  import type {
    AIProbeID,
    AIProbeItem,
    AIProbeStatus,
    PlatformRegionID,
    PlatformRegionItem,
    TerminalDiagnostics,
    TerminalProxyInfo,
  } from '../../lib/types';
  import Icon from '../Icon.svelte';

  interface Props {
    locale?: Locale;
    status: SplitStatus;
    view: SplitView;
    hasTerminal?: boolean;
    terminalDiagnostics?: TerminalDiagnostics | null;
    revealed?: boolean;
    drifts?: Map<string, SplitDrift>;
    onCopyIP?: (ip: string) => void;
    onUpgradeAI?: () => void;
  }

  let {
    locale = 'zh-CN',
    status,
    view,
    hasTerminal = false,
    terminalDiagnostics = null,
    revealed = true,
    drifts = new Map(),
    onCopyIP,
    onUpgradeAI,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let s = $derived(m.split);
  let tc = $derived(m.home.identity.terminalCompare);

  const AI_TOOL_ORDER: readonly AIProbeID[] = ['claude_code', 'codex', 'antigravity'];
  const AI_API_ORDER: readonly AIProbeID[] = ['claude_api', 'gpt_api', 'gemini_api'];
  const PLATFORM_REGION_ORDER: readonly PlatformRegionID[] = ['google', 'apple', 'cloudflare'];

  let aiToolProbes = $derived.by<AIProbeItem[]>(() => {
    const items = terminalDiagnostics?.ai_probes ?? [];
    const byId = new Map(items.map((i) => [i.id, i]));
    return AI_TOOL_ORDER.map((id) => byId.get(id)).filter((x): x is AIProbeItem => Boolean(x));
  });

  let aiApiProbes = $derived.by<AIProbeItem[]>(() => {
    const items = terminalDiagnostics?.ai_probes ?? [];
    const byId = new Map(items.map((i) => [i.id, i]));
    return AI_API_ORDER.map((id) => byId.get(id)).filter((x): x is AIProbeItem => Boolean(x));
  });

  let platformRegions = $derived.by<PlatformRegionItem[]>(() => {
    const items = terminalDiagnostics?.platform_regions ?? [];
    const byId = new Map(items.map((i) => [i.id, i]));
    return PLATFORM_REGION_ORDER.map((id) => byId.get(id)).filter((x): x is PlatformRegionItem => Boolean(x));
  });

  let hasAIProbes = $derived(aiToolProbes.length > 0 || aiApiProbes.length > 0 || platformRegions.length > 0);

  let terminalMatchedGroup = $derived<SplitGroup | null>(
    hasTerminal ? (view.groups.find((g) => g.terminalJoined) ?? null) : null,
  );
  let terminalExitGroup = $derived<SplitGroup | null>(
    hasTerminal ? (view.terminalGroup ?? terminalMatchedGroup) : null,
  );
  function isMobileDomesticOnly(g: SplitGroup): boolean {
    if (g.bypassLeaves.length > 0) return false;
    const ext = g.leaves.filter((l) => l.kind === 'site');
    return ext.length > 0 && ext.every((l) => l.category === 'domestic');
  }

  let hasBrowserExits = $derived(view.groups.length > 0);
  let hasNonDomesticBrowserExit = $derived(view.groups.some((g) => !isMobileDomesticOnly(g)));
  let terminalSameExit = $derived(
    Boolean(
      terminalMatchedGroup &&
        (!hasNonDomesticBrowserExit || !isMobileDomesticOnly(terminalMatchedGroup)),
    ),
  );
  let browserBranchCount = $derived(view.groups.length + (view.failed.length > 0 ? 1 : 0));

  let failedRows = $derived.by<SplitCategoryRow[]>(() => {
    const out: SplitCategoryRow[] = [];
    for (const cat of CATEGORY_ORDER) {
      const hits = view.failed.filter((l) => l.category === cat);
      if (hits.length > 0) {
        out.push({ key: cat, label: s.cat[cat], leaves: hits });
      }
    }
    return out;
  });

  interface ActiveFocus {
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

  let hoveredFocus = $state<ActiveFocus | null>(null);
  let pinnedFocus = $state<ActiveFocus | null>(null);
  let activeFocus = $derived(pinnedFocus ?? hoveredFocus);
  let expandedMobileGroups = $state<Record<string, boolean>>({});

  const MOBILE_CATEGORY_ORDER: readonly SplitCategory[] = [
    'ai',
    'social',
    'community',
    'dev',
    'payment',
    'crypto',
    'prediction',
    'domestic',
  ];

  interface MobileRow {
    key: string;
    label: string;
    kind: 'bypass' | 'category' | 'site';
    leaves: SplitLeaf[];
    isPinned: boolean;
  }

  let mobileGroups = $derived.by<SplitGroup[]>(() => {
    return [...view.groups].sort((a, b) => {
      const aBypass = a.bypassLeaves.length > 0 ? 1 : 0;
      const bBypass = b.bypassLeaves.length > 0 ? 1 : 0;
      if (aBypass !== bBypass) return bBypass - aBypass;

      const aDom = isMobileDomesticOnly(a) ? 1 : 0;
      const bDom = isMobileDomesticOnly(b) ? 1 : 0;
      if (aDom !== bDom) return aDom - bDom;

      const aExt = a.leaves.filter((l) => l.kind === 'site').length;
      const bExt = b.leaves.filter((l) => l.kind === 'site').length;
      if (aExt !== bExt) return bExt - aExt;

      if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
      return a.key.localeCompare(b.key);
    });
  });

  function buildMobileGroupLayout(g: SplitGroup): {
    visibleRows: MobileRow[];
    hiddenRows: MobileRow[];
    hiddenSiteCount: number;
    canFold: boolean;
    expanded: boolean;
  } {
    const ext = g.leaves.filter((l) => l.kind === 'site');
    const allRows: MobileRow[] = [];

    if (g.bypassLeaves.length > 0) {
      allRows.push({
        key: 'bypass',
        label: s.mobileCat.bypass,
        kind: 'bypass',
        leaves: g.bypassLeaves,
        isPinned: true,
      });
    }

    const byCat = new Map<SplitCategory, SplitLeaf[]>();
    for (const leaf of ext) {
      if (!leaf.category) continue;
      const list = byCat.get(leaf.category) ?? [];
      list.push(leaf);
      byCat.set(leaf.category, list);
    }

    for (const cat of MOBILE_CATEGORY_ORDER) {
      const leaves = byCat.get(cat);
      if (!leaves || leaves.length === 0) continue;
      allRows.push({
        key: cat,
        label: s.mobileCat[cat],
        kind: 'category',
        leaves,
        isPinned: leaves.some((l) => drifts.has(l.key)),
      });
    }

    if (ext.length <= 6 || allRows.length <= 3) {
      return { visibleRows: allRows, hiddenRows: [], hiddenSiteCount: 0, canFold: false, expanded: false };
    }

    const visibleKeys = new Set<string>();
    for (const r of allRows) {
      if (r.isPinned) visibleKeys.add(r.key);
    }
    for (const r of allRows) {
      if (visibleKeys.size >= 3) break;
      visibleKeys.add(r.key);
    }

    const visibleRows = allRows.filter((r) => visibleKeys.has(r.key));
    const hiddenRows = allRows.filter((r) => !visibleKeys.has(r.key));
    const hiddenSiteCount = hiddenRows.reduce((sum, r) => sum + r.leaves.length, 0);

    if (hiddenRows.length < 2 || hiddenSiteCount < 3) {
      return { visibleRows: allRows, hiddenRows: [], hiddenSiteCount: 0, canFold: false, expanded: false };
    }

    const expanded = Boolean(expandedMobileGroups[g.key]);
    return {
      visibleRows: expanded ? allRows : visibleRows,
      hiddenRows,
      hiddenSiteCount,
      canFold: true,
      expanded,
    };
  }

  function toggleMobileExpand(groupKey: string) {
    expandedMobileGroups = {
      ...expandedMobileGroups,
      [groupKey]: !expandedMobileGroups[groupKey],
    };
  }

  function toggleMobileFocus(f: ActiveFocus, e: MouseEvent) {
    e.stopPropagation();
    if (pinnedFocus?.id === f.id) {
      pinnedFocus = null;
      hoveredFocus = null;
      return;
    }
    pinnedFocus = f;
  }

  function mobileFocusForLeaf(g: SplitGroup, leaf: SplitLeaf): ActiveFocus {
    const d = drifts.get(leaf.key);
    const detailMeta = [
      typeof leaf.latencyMs === 'number' ? s.mobileRttDetail(leaf.latencyMs) : g.place,
      g.ip ? formatDisplayIP(g.ip) : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return {
      id: `leaf:${g.key}:${leaf.key}`,
      branchKey: `browser:${g.key}`,
      origin: 'browser',
      headline: leaf.label,
      ip: '',
      meta: detailMeta,
      driftNote: d ? formatDriftNote(d) : undefined,
    };
  }

  let stageEl = $state<HTMLDivElement | null>(null);
  let graphEl = $state<HTMLDivElement | null>(null);
  let browserOriginEl = $state<HTMLDivElement | null>(null);
  let terminalOriginEl = $state<HTMLDivElement | null>(null);
  let tipStyle = $state('left: 0px; top: 0px;');

  interface ConnectorLine {
    key: string;
    branchKey: string;
    origin: 'browser' | 'terminal';
    dashed: boolean;
    d: string;
    arrow: string;
  }

  let svgW = $state(0);
  let svgH = $state(0);
  let lines = $state<ConnectorLine[]>([]);
  let measureRafId = 0;

  function scheduleMeasureLines() {
    if (typeof window === 'undefined') return;
    if (measureRafId) return;
    measureRafId = window.requestAnimationFrame(() => {
      measureRafId = 0;
      measureLines();
    });
  }

  onDestroy(() => {
    if (measureRafId) {
      window.cancelAnimationFrame(measureRafId);
      measureRafId = 0;
    }
  });

  function formatDisplayIP(ip: string): string {
    if (!ip) return '';
    return displayIP(ip, revealed);
  }

  function formatDriftTag(d: SplitDrift): string {
    const pf = countryFlag(d.prevCountry);
    const cf = countryFlag(d.currCountry);
    if (d.kind === 'failed') return `${pf || d.prevCountry || '?'}→×`;
    if (d.kind === 'recovered') return `×→${cf || d.currCountry || '?'}`;
    if (pf && cf && d.prevCountry !== d.currCountry) return `${pf}→${cf}`;
    return '≠';
  }

  function formatDriftNote(d: SplitDrift): string {
    const prevLabel = `${countryFlag(d.prevCountry) ? `${countryFlag(d.prevCountry)} ` : ''}${d.prevPlace || d.prevIp}`.trim();
    const currLabel = `${countryFlag(d.currCountry) ? `${countryFlag(d.currCountry)} ` : ''}${d.currPlace || d.currIp}`.trim();
    if (d.kind === 'failed') return s.baselineFailedNote(prevLabel);
    if (d.kind === 'recovered') return s.baselineRecoveredNote(currLabel);
    return s.baselineChangeNote(prevLabel, currLabel);
  }

  function buildGroupMeta(g: SplitGroup, latencyMs?: number): string {
    const flag = countryFlag(g.countryCode);
    const placePart = `${flag ? `${flag} ` : ''}${g.place}`.trim();
    const asnPart = g.asn ? ` (${g.asn})` : '';
    const parts = [`${placePart}${asnPart}`.trim()];
    if (typeof latencyMs === 'number') parts.push(`${latencyMs}ms`);
    else if (typeof g.avgLatencyMs === 'number') parts.push(`${g.avgLatencyMs}ms`);
    if (g.isIPv6) parts.push('IPv6');
    return parts.filter(Boolean).join(' · ');
  }

  function compactProxyAddr(host?: string): string {
    if (!host) return '';
    const matched = host.match(/^(?:127\.0\.0\.1|localhost|\[::1\]):(\d+)$/i);
    return matched ? `:${matched[1]}` : host;
  }

  function shortRouteTag(p?: TerminalProxyInfo | null): string {
    if (!p) return '';
    switch (p.mode) {
      case 'tun':
        return p.fake_ip_dns ? tc.routeTunFakeIPShort : tc.routeTunShort;
      case 'tun_and_proxy': {
        const addr = compactProxyAddr(p.system_host || p.pac_host);
        return addr ? `${tc.routeTunProxyShort} ${addr}` : tc.routeTunProxyShort;
      }
      case 'system_proxy': {
        const addr = compactProxyAddr(p.system_host);
        return addr ? `${tc.routeSysProxyShort} ${addr}` : tc.routeSysProxyShort;
      }
      case 'pac': {
        const addr = compactProxyAddr(p.pac_host);
        return addr ? `${tc.routePacShort} ${addr}` : tc.routePacShort;
      }
      case 'env_proxy': {
        const addr = compactProxyAddr(p.env_proxy);
        return addr ? `${tc.routeEnvShort} ${addr}` : tc.routeEnvShort;
      }
      case 'direct':
        return tc.routeDirectShort;
      default:
        return '';
    }
  }

  function fullRouteSummary(diag?: TerminalDiagnostics | null): string {
    const p = diag?.proxy;
    if (!p) return '';
    const parts: string[] = [];
    const modeLabel = tc.diagProxyMode[p.mode] ?? tc.diagProxyMode.unknown;
    if (p.mode === 'system_proxy' && p.system_host) parts.push(`${modeLabel} ${p.system_host}`);
    else if (p.mode === 'pac' && p.pac_host) parts.push(`${modeLabel} ${p.pac_host}`);
    else if (p.mode === 'tun_and_proxy' && (p.system_host || p.pac_host)) {
      parts.push(`${modeLabel} (${p.system_host || p.pac_host})`);
    } else {
      parts.push(modeLabel);
    }
    if (p.fake_ip_dns) parts.push(tc.diagFakeIP);
    if (!p.tun_active && p.mode !== 'direct') parts.push(tc.diagTunOff);
    if (p.env_proxy) parts.push(`HTTPS_PROXY=${p.env_proxy}`);
    else if (diag?.source !== 'bar') parts.push(tc.diagEnvUnset);
    return parts.join(' · ');
  }

  function formatAILatency(ms?: number): string {
    if (!ms || ms <= 0) return '';
    return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${ms}ms`;
  }

  function isAIFail(st: AIProbeStatus): boolean {
    return st === 'geo_blocked' || st === 'restricted' || st === 'timeout' || st === 'unreachable';
  }

  function buildTerminalMeta(g: SplitGroup): string {
    const flag = countryFlag(g.countryCode);
    const placePart = `${flag ? `${flag} ` : ''}${g.place}`.trim();
    const asnPart = g.asn ? ` (${g.asn})` : '';
    const parts = [`${placePart}${asnPart}`.trim()];
    if (g.isIPv6) parts.push('IPv6');
    if (terminalSameExit) parts.push(s.terminalSameExit);
    else if (hasBrowserExits) parts.push(s.terminalSplitExit);
    return parts.filter(Boolean).join(' · ');
  }

  function focusForBrowserGroup(g: SplitGroup): ActiveFocus {
    return {
      id: `browser-group:${g.key}`,
      branchKey: `browser:${g.key}`,
      origin: 'browser',
      linkedBranchKey: hasTerminal && g.terminalJoined ? `terminal:${g.key}` : undefined,
      headline: '',
      ip: g.ip,
      meta: buildGroupMeta(g),
    };
  }

  function focusForTerminalGroup(g: SplitGroup): ActiveFocus {
    let subNote: string | undefined;
    if (terminalDiagnostics?.proxy) {
      const sep = getLocaleConfig(locale).colonSeparator;
      const routeSummary = fullRouteSummary(terminalDiagnostics);
      const linesOut = [
        routeSummary ? `${tc.diagRouteRow}${sep}${routeSummary}` : '',
        terminalDiagnostics.proxy.cli_mismatch ? tc.diagCliMismatch : '',
      ].filter(Boolean);
      if (linesOut.length > 0) subNote = linesOut.join('\n');
    }
    return {
      id: `terminal-group:${g.key}`,
      branchKey: `terminal:${g.key}`,
      origin: 'terminal',
      linkedBranchKey: terminalMatchedGroup ? `browser:${g.key}` : undefined,
      headline: '',
      ip: g.ip,
      meta: buildTerminalMeta(g),
      subNote,
    };
  }

  function focusForAI(g: SplitGroup, item: AIProbeItem): ActiveFocus {
    const name = tc.diagProbeName[item.id] ?? item.id;
    const statusText = tc.aiShortStatus[item.status] ?? item.status;
    const flag = countryFlag(g.countryCode);
    const placePart = `${flag ? `${flag} ` : ''}${g.place}`.trim();
    const latPart = formatAILatency(item.latency_ms);
    const routeTag = shortRouteTag(terminalDiagnostics?.proxy);
    return {
      id: `ai:${g.key}:${item.id}`,
      branchKey: `terminal:${g.key}`,
      origin: 'terminal',
      headline: `${name} · ${statusText}`,
      ip: g.ip,
      meta: [placePart, latPart, routeTag].filter(Boolean).join(' · '),
      explain: tc.aiTipExplain[item.status],
      subNote: terminalDiagnostics?.proxy?.cli_mismatch ? tc.diagCliMismatch : undefined,
    };
  }

  function focusForRegion(g: SplitGroup, item: PlatformRegionItem): ActiveFocus {
    const name = tc.platformRegionName[item.id] ?? item.id;
    const regionLabel = item.country ? countryName(item.country, locale) : tc.platformRegionUnavailable;
    const exitCountryLabel = g.countryCode ? countryName(g.countryCode, locale) : g.place;
    const statusText =
      item.status === 'mismatch'
        ? tc.platformRegionMismatch
        : item.status === 'ok'
          ? tc.platformRegionMatch
          : '';
    const explain =
      item.status === 'mismatch' && item.id === 'google'
        ? tc.platformRegionGoogleMismatchHint(regionLabel)
        : item.id === 'google'
          ? tc.platformRegionGoogleExplain
          : tc.platformRegionOtherExplain;
    return {
      id: `region:${g.key}:${item.id}`,
      branchKey: `terminal:${g.key}`,
      origin: 'terminal',
      headline: `${name} · ${regionLabel}`,
      ip: g.ip,
      meta: [statusText, exitCountryLabel].filter(Boolean).join(' · '),
      explain,
    };
  }

  function focusForLeaf(g: SplitGroup, leaf: SplitLeaf): ActiveFocus {
    const d = drifts.get(leaf.key);
    return {
      id: `leaf:${g.key}:${leaf.key}`,
      branchKey: `browser:${g.key}`,
      origin: 'browser',
      headline: s.sees(leaf.label),
      ip: g.ip,
      meta: buildGroupMeta(g, leaf.latencyMs),
      driftNote: d ? formatDriftNote(d) : undefined,
    };
  }

  function focusForBypassLeaf(g: SplitGroup, leaf: SplitLeaf): ActiveFocus {
    const info = leaf.h3Bypass;
    const tcpGroup = info?.tcpIp ? view.groups.find((x) => x.ip === info.tcpIp) : undefined;
    const tcpFlag = countryFlag(tcpGroup?.countryCode || info?.tcpCountry || '');
    const tcpPlace =
      tcpGroup?.place ||
      (info?.tcpCountry
        ? /^[A-Z]{2}$/i.test(info.tcpCountry)
          ? countryName(info.tcpCountry, locale)
          : info.tcpCountry
        : '');
    const tcpLine = info?.tcpIp
      ? s.h3TipTcpLine(
          `${tcpFlag ? `${tcpFlag} ` : ''}${tcpPlace}`.trim(),
          info.tcpIp,
        )
      : '';
    const h3Flag = countryFlag(g.countryCode || info?.h3Country || '');
    const h3Line = s.h3TipH3Line(
      `${h3Flag ? `${h3Flag} ` : ''}${g.place}`.trim(),
      g.ip,
    );
    return {
      id: `bypass:${g.key}:${leaf.key}`,
      branchKey: `browser:${g.key}`,
      origin: 'browser',
      headline: s.h3TipHeadline(leaf.label),
      ip: '',
      meta: [tcpLine, h3Line].filter(Boolean).join('\n'),
      subNote: s.h3TipAdvice,
    };
  }

  function focusForFailed(leaf: SplitLeaf): ActiveFocus {
    const d = drifts.get(leaf.key);
    return {
      id: `failed:${leaf.key}`,
      branchKey: 'browser:__failed__',
      origin: 'browser',
      headline: leaf.label,
      ip: '',
      meta: s.unreachableHint,
      driftNote: d ? formatDriftNote(d) : undefined,
    };
  }

  function positionTip(anchor: HTMLElement | null) {
    if (!anchor || !stageEl) return;
    const sRect = stageEl.getBoundingClientRect();
    const aRect = anchor.getBoundingClientRect();
    const tipWidthEst = Math.min(384, sRect.width);
    const maxLeft = Math.max(0, sRect.width - tipWidthEst);
    const left = Math.max(0, Math.min(aRect.left - sRect.left, maxLeft));
    const top = aRect.bottom - sRect.top + 6;
    tipStyle = `left: ${Math.round(left)}px; top: ${Math.round(top)}px;`;
  }

  function enterFocus(f: ActiveFocus, el: HTMLElement, pointerType?: string) {
    if (pointerType === 'touch') return;
    hoveredFocus = f;
    if (!pinnedFocus) positionTip(el);
  }

  function leaveFocus(f: ActiveFocus, pointerType?: string) {
    if (pointerType === 'touch') return;
    if (hoveredFocus?.id === f.id) hoveredFocus = null;
  }

  function togglePin(f: ActiveFocus, el: HTMLElement, e: MouseEvent) {
    e.stopPropagation();
    if (pinnedFocus?.id === f.id) {
      pinnedFocus = null;
      hoveredFocus = null;
      return;
    }
    pinnedFocus = f;
    positionTip(el);
  }

  function orthogonalPath(x0: number, y0: number, x1: number, y1: number, midX: number): string {
    const dy = y1 - y0;
    if (Math.abs(dy) < 2) {
      return `M ${x0} ${y0} L ${x1} ${y1}`;
    }
    const r = Math.min(6, Math.abs(dy) / 2, Math.max(2, (midX - x0) / 2), Math.max(2, (x1 - midX) / 2));
    const sy = dy > 0 ? 1 : -1;
    return [
      `M ${x0} ${y0}`,
      `L ${midX - r} ${y0}`,
      `Q ${midX} ${y0} ${midX} ${y0 + sy * r}`,
      `L ${midX} ${y1 - sy * r}`,
      `Q ${midX} ${y1} ${midX + r} ${y1}`,
      `L ${x1} ${y1}`,
    ].join(' ');
  }

  function arrowPath(x1: number, y1: number): string {
    return `M ${x1 - 5} ${y1 - 3.5} L ${x1} ${y1} L ${x1 - 5} ${y1 + 3.5}`;
  }

  function measureLines() {
    if (!graphEl || !browserOriginEl) {
      lines = [];
      return;
    }
    const gRect = graphEl.getBoundingClientRect();
    if (gRect.width <= 0 || gRect.height <= 0) {
      lines = [];
      return;
    }
    svgW = Math.round(gRect.width);
    svgH = Math.round(gRect.height);

    const bRect = browserOriginEl.getBoundingClientRect();
    const bx = Math.round(bRect.right - gRect.left + 4);
    const by = Math.round(bRect.top + bRect.height / 2 - gRect.top);

    const tRect = terminalOriginEl?.getBoundingClientRect() ?? null;
    const tx = tRect ? Math.round(tRect.right - gRect.left + 4) : bx;
    const ty = tRect ? Math.round(tRect.top + tRect.height / 2 - gRect.top) : by;

    const originRight = Math.max(bx, tx);
    const headEls = graphEl.querySelectorAll<HTMLElement>('[data-sr-head]');
    const nextLines: ConnectorLine[] = [];

    headEls.forEach((headEl) => {
      const bKey = headEl.dataset.srHead ?? '';
      const origin = headEl.dataset.srOrigin === 'terminal' ? 'terminal' : 'browser';
      const isDashed = headEl.dataset.srDashed === 'true';

      const hRect = headEl.getBoundingClientRect();
      const hx = Math.round(hRect.left - gRect.left - 5);
      const hy = Math.round(hRect.top + hRect.height / 2 - gRect.top);

      if (origin === 'browser') {
        const gap = Math.max(36, hx - originRight);
        const trunkX = Math.round(originRight + gap * 0.52);
        const d =
          browserBranchCount <= 1 && Math.abs(hy - by) <= 3
            ? `M ${bx} ${hy} L ${hx} ${hy}`
            : orthogonalPath(bx, by, hx, hy, trunkX);
        nextLines.push({
          key: `b:${bKey}`,
          branchKey: bKey,
          origin: 'browser',
          dashed: isDashed,
          d,
          arrow: arrowPath(hx, hy),
        });
      } else if (tRect) {
        const gap = Math.max(24, hx - tx);
        const trunkX = Math.round(tx + gap * 0.5);
        const d =
          Math.abs(hy - ty) <= 3
            ? `M ${tx} ${hy} L ${hx} ${hy}`
            : orthogonalPath(tx, ty, hx, hy, trunkX);
        nextLines.push({
          key: `t:${bKey}`,
          branchKey: bKey,
          origin: 'terminal',
          dashed: false,
          d,
          arrow: arrowPath(hx, hy),
        });
      }
    });

    lines = nextLines;
  }

  function isLineHighlighted(line: ConnectorLine): boolean {
    if (!activeFocus) return false;
    return activeFocus.branchKey === line.branchKey && activeFocus.origin === line.origin;
  }

  let highlightBrowser = $derived(activeFocus?.origin === 'browser');
  let highlightTerminal = $derived(activeFocus?.origin === 'terminal');

  let orderedLines = $derived(
    [...lines].sort((a, b) => Number(isLineHighlighted(a)) - Number(isLineHighlighted(b))),
  );

  $effect(() => {
    void view;
    void status;
    void hasTerminal;
    void terminalDiagnostics;
    void revealed;
    void drifts;
    if (status === 'idle') {
      pinnedFocus = null;
      hoveredFocus = null;
      expandedMobileGroups = {};
    }
    void tick().then(scheduleMeasureLines);
  });

  $effect(() => {
    if (!graphEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => scheduleMeasureLines());
    ro.observe(graphEl);
    return () => ro.disconnect();
  });
</script>

<svelte:window
  onclick={(e) => {
    const target = e.target as Node;
    if (pinnedFocus && stageEl && !stageEl.contains(target)) {
      pinnedFocus = null;
    }
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape' && (pinnedFocus || hoveredFocus)) {
      pinnedFocus = null;
      hoveredFocus = null;
    }
  }}
/>

{#snippet siteMark(leaf: SplitLeaf)}
  {#if leaf.kind === 'self'}
    <span class="sr-self-dot" aria-hidden="true"></span>
  {:else if leaf.kind === 'terminal'}
    <span class="tc-charm-prompt text-[10px]" aria-hidden="true">&gt;_</span>
  {:else if leaf.targetId === 'chatgpt'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true">
      <circle cx="8" cy="8" r="5.2" />
      <path d="M8 2.8v10.4M3.5 5.4l9 5.2M12.5 5.4l-9 5.2" />
    </svg>
  {:else if leaf.targetId === 'claude'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" aria-hidden="true">
      <path d="M8 2.3v11.4M2.3 8h11.4M4 4l8 8M12 4l-8 8" />
    </svg>
  {:else if leaf.targetId === 'grok'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" aria-hidden="true">
      <circle cx="8" cy="8" r="5" />
      <path d="M3.2 12.8 12.8 3.2" />
    </svg>
  {:else if leaf.targetId === 'perplexity'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 2.2v11.6M3.2 4.5L8 8l4.8-3.5v7L8 8l-4.8 3.5z" />
    </svg>
  {:else if leaf.targetId === 'openrouter'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="3.5" cy="8" r="1.4" />
      <circle cx="12.5" cy="4.2" r="1.4" />
      <circle cx="12.5" cy="11.8" r="1.4" />
      <path d="M4.9 7.4 11.1 4.8M4.9 8.6l6.2 2.6" />
    </svg>
  {:else if leaf.targetId === 'midjourney'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M3 11.8c2-4.6 4.2-7.5 7.4-8.8-.8 3.1-.5 6 .6 8.8M2.4 12.2c2.5-.8 8.7-.8 11.2 0" />
    </svg>
  {:else if leaf.targetId === 'tencent'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="8" cy="7.2" r="4.5" />
      <path d="M5.2 12.4c1.7.7 3.9.7 5.6 0M6.4 6.6h.1M9.6 6.6h.1M7 8.7h2" />
    </svg>
  {:else if leaf.targetId === 'bytedance'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
      <path d="M3.2 5.2v6.6M6.4 3.4v9.2M9.6 6.2v5.4M12.8 4.2v8.2" />
    </svg>
  {:else if leaf.targetId === 'netease'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" aria-hidden="true">
      <circle cx="8" cy="8" r="5.3" />
      <path d="M6.2 9.8a2.1 2.1 0 1 1 3.3-1.7c0 1.4-1.1 2.4-2.4 2.4" />
    </svg>
  {:else if leaf.targetId === 'npm'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <rect x="2.5" y="4.2" width="11" height="7.6" rx="1" />
      <path d="M6 11.8V7h2.5v4.8" />
    </svg>
  {:else if leaf.targetId === 'aws'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 2.4 13 5.2v5.6L8 13.6 3 10.8V5.2L8 2.4Z" />
      <path d="M3 5.2 8 8l5-2.8M8 8v5.6" />
    </svg>
  {:else if leaf.targetId === 'gitlab'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 13.4 2.4 9.2l1.5-5.8L5.8 7h4.4l1.9-3.6 1.5 5.8L8 13.4Z" />
    </svg>
  {:else if leaf.targetId === 'docker'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2.4 8.6h9.6c.4 0 1.2-.2 1.6-.8-.2 2.8-2.2 4.8-5.4 4.8-3.4 0-5.4-1.6-5.8-4Z" />
      <path d="M5 8.6V6.2h2.2v2.4M7.2 8.6V6.2h2.2v2.4M7.2 6.2V4h2.2v2.2" />
    </svg>
  {:else if leaf.targetId === 'cloudflare'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M4.6 11.4h7.2a2.2 2.2 0 0 0 .3-4.4A3.4 3.4 0 0 0 5.6 6a2.6 2.6 0 0 0-1 5.4Z" />
    </svg>
  {:else if leaf.targetId === 'notion'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="2.6" width="10" height="10.8" rx="1.5" />
      <path d="M6 10.8V5.2l4 5.6V5.2" />
    </svg>
  {:else if leaf.targetId === 'linuxdo' || leaf.targetId === 'nodeseek' || leaf.targetId === 'v2ex' || leaf.targetId === 'stackoverflow'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="2.3" y="3" width="11.4" height="10" rx="2" />
      <path d="m5.2 6.4 1.9 1.6-1.9 1.6M8.6 9.8h2.2" />
    </svg>
  {:else if leaf.targetId === 'producthunt'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="8" cy="8" r="5.5" />
      <path d="M6.4 10.8V5.3h2.1a1.65 1.65 0 0 1 0 3.3H6.4" />
    </svg>
  {:else if leaf.targetId === 'wise' || leaf.targetId === 'revolut' || leaf.targetId === 'lemonsqueezy' || leaf.targetId === 'polar'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="2.2" y="3.8" width="11.6" height="8.4" rx="1.6" />
      <path d="M2.2 6.8h11.6M5 9.8h2.4" />
    </svg>
  {:else if leaf.targetId === 'okx' || leaf.targetId === 'coinbase' || leaf.targetId === 'kraken' || leaf.targetId === 'bitget'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 2.3 13.2 8 8 13.7 2.8 8 8 2.3Z" />
      <circle cx="8" cy="8" r="1.6" />
    </svg>
  {:else if leaf.targetId === 'polymarket' || leaf.targetId === 'metaculus'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M2.6 11.8 6.2 8.2l2.6 2.2 4.6-5.8" />
      <path d="M10.4 4.6h3v3" />
    </svg>
  {:else if leaf.targetId === 'medium' || leaf.targetId === 'substack'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="2.6" y="3" width="10.8" height="10" rx="1.5" />
      <path d="M5.2 6.2h5.6M5.2 8.5h5.6M5.2 10.8h3.6" />
    </svg>
  {:else if leaf.targetId === 'x'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
      <path d="M9.3 6.9 13.5 2h-1L8.8 6.2 5.9 2H2.5l4.4 6.4L2.5 13.5h1l3.9-4.5 3.1 4.5h3.4L9.3 6.9Zm-1.4 1.6-.4-.6L4 2.8h1.5l2.9 4.1.4.6 3.7 5.3H11L7.9 8.5Z" />
    </svg>
  {:else if leaf.targetId === 'discord'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <path d="M4.2 4.4c2.4-1 5.2-1 7.6 0 .9 2.1 1.2 4.3.9 6.6-1 .8-2.1 1.3-3.2 1.6l-.6-1.1c-.6.1-1.2.1-1.8 0l-.6 1.1c-1.1-.3-2.2-.8-3.2-1.6-.3-2.3 0-4.5.9-6.6Z" />
      <circle cx="6.3" cy="8.2" r="0.8" fill="currentColor" stroke="none" />
      <circle cx="9.7" cy="8.2" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  {:else}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true">
      <circle cx="8" cy="8" r="5.5" />
      <path d="M2.6 8h10.8M8 2.5c1.7 1.6 1.7 9.4 0 11M8 2.5c-1.7 1.6-1.7 9.4 0 11" />
    </svg>
  {/if}
{/snippet}

{#snippet aiMark(id: AIProbeID)}
  {#if id === 'claude_code' || id === 'claude_api'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" aria-hidden="true">
      <path d="M8 2.3v11.4M2.3 8h11.4M4 4l8 8M12 4l-8 8" />
    </svg>
  {:else if id === 'codex' || id === 'gpt_api'}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" aria-hidden="true">
      <circle cx="8" cy="8" r="5.2" />
      <path d="M8 2.8v10.4M3.5 5.4l9 5.2M12.5 5.4l-9 5.2" />
    </svg>
  {:else}
    <svg class="sr-brand-svg" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round" aria-hidden="true">
      <path d="M8 2.2C8.5 5.4 10.6 7.5 13.8 8 10.6 8.5 8.5 10.6 8 13.8 7.5 10.6 5.4 8.5 2.2 8 5.4 7.5 7.5 5.4 8 2.2Z" />
    </svg>
  {/if}
{/snippet}

{#snippet browserExitHeaderContent(g: SplitGroup)}
  <span class="inline-flex items-center gap-1.5 min-w-0">
    {#if countryFlag(g.countryCode)}
      <span class="emoji shrink-0">{countryFlag(g.countryCode)}</span>
    {/if}
    <span class="font-medium text-(--slate-100) truncate">{g.place}</span>
  </span>
  {#if g.ip}
    <span class="sr-exit-ip font-mono">{formatDisplayIP(g.ip)}</span>
  {/if}
  {#if g.isIPv6}
    <span class="sr-exit-tag">IPv6</span>
  {/if}
  {#if g.isWarp}
    <span class="sr-exit-tag is-warp" title={s.warpTooltip}>WARP</span>
  {/if}
  {#if g.bypassLeaves.length > 0 && !g.leaves.some((l) => l.kind !== 'terminal')}
    <span class="sr-exit-tag is-leak">{s.h3BypassLabel}</span>
  {/if}
  {#if typeof g.avgLatencyMs === 'number'}
    <span class="sr-exit-latency font-mono tnum">{s.page.latencyLabel(g.avgLatencyMs)}</span>
  {/if}
{/snippet}

{#snippet terminalExitHeaderContent(g: SplitGroup)}
  <span class="inline-flex items-center gap-1.5 min-w-0">
    {#if countryFlag(g.countryCode)}
      <span class="emoji shrink-0">{countryFlag(g.countryCode)}</span>
    {/if}
    <span class="font-medium text-(--slate-100) truncate">{g.place}</span>
  </span>
  {#if g.ip}
    <span class="sr-exit-ip font-mono">{formatDisplayIP(g.ip)}</span>
  {/if}
  {#if g.isIPv6}
    <span class="sr-exit-tag">IPv6</span>
  {/if}
  {#if terminalSameExit}
    <span class="sr-exit-tag is-same">{s.terminalSameExit}</span>
  {:else if hasBrowserExits}
    <span class="sr-exit-tag is-warn">{s.terminalSplitExit}</span>
  {/if}
  {#if terminalDiagnostics?.proxy}
    {@const rTag = shortRouteTag(terminalDiagnostics.proxy)}
    {#if rTag}
      <span class="sr-exit-tag is-route">{rTag}</span>
    {/if}
    {#if terminalDiagnostics.proxy.cli_mismatch}
      <span class="sr-exit-tag is-warn">{tc.cliMismatchTag}</span>
    {/if}
  {/if}
{/snippet}

{#snippet aiProbeRows(g: SplitGroup)}
  {#if aiToolProbes.length > 0}
    <div class="sr-cat-row">
      <span class="sr-cat-label">{tc.aiRowTools}</span>
      <div class="sr-leaves">
        {#each aiToolProbes as item (item.id)}
          {@const af = focusForAI(g, item)}
          {@const selected = activeFocus?.id === af.id || activeFocus?.id === `terminal-group:${g.key}`}
          <button
            type="button"
            class="sr-leaf-pill"
            class:is-active={selected}
            class:is-ai-fail={isAIFail(item.status)}
            class:is-ai-warn={item.status === 'tls_error'}
            class:is-muted={item.status === 'unknown'}
            onpointerenter={(e) => enterFocus(af, e.currentTarget, e.pointerType)}
            onpointerleave={(e) => leaveFocus(af, e.pointerType)}
            onclick={(e) => togglePin(af, e.currentTarget, e)}
          >
            {@render aiMark(item.id)}
            <span>{tc.diagProbeName[item.id] ?? item.id}</span>
            {#if item.status === 'available'}
              {#if item.latency_ms}
                <span class="sr-ai-lat font-mono tnum">{formatAILatency(item.latency_ms)}</span>
              {/if}
            {:else}
              <span class="sr-ai-status">· {tc.aiShortStatus[item.status] ?? item.status}</span>
            {/if}
          </button>
        {/each}
      </div>
    </div>
  {/if}
  {#if aiApiProbes.length > 0}
    <div class="sr-cat-row">
      <span class="sr-cat-label">{tc.aiRowApi}</span>
      <div class="sr-leaves">
        {#each aiApiProbes as item (item.id)}
          {@const af = focusForAI(g, item)}
          {@const selected = activeFocus?.id === af.id || activeFocus?.id === `terminal-group:${g.key}`}
          <button
            type="button"
            class="sr-leaf-pill"
            class:is-active={selected}
            class:is-ai-fail={isAIFail(item.status)}
            class:is-ai-warn={item.status === 'tls_error'}
            class:is-muted={item.status === 'unknown'}
            onpointerenter={(e) => enterFocus(af, e.currentTarget, e.pointerType)}
            onpointerleave={(e) => leaveFocus(af, e.pointerType)}
            onclick={(e) => togglePin(af, e.currentTarget, e)}
          >
            {@render aiMark(item.id)}
            <span>{tc.diagProbeName[item.id] ?? item.id}</span>
            {#if item.status === 'available'}
              {#if item.latency_ms}
                <span class="sr-ai-lat font-mono tnum">{formatAILatency(item.latency_ms)}</span>
              {/if}
            {:else}
              <span class="sr-ai-status">· {tc.aiShortStatus[item.status] ?? item.status}</span>
            {/if}
          </button>
        {/each}
      </div>
    </div>
  {/if}
  {#if platformRegions.length > 0}
    <div class="sr-cat-row">
      <span class="sr-cat-label">{tc.platformRegionRow}</span>
      <div class="sr-leaves">
        {#each platformRegions as item (item.id)}
          {@const rf = focusForRegion(g, item)}
          {@const selected = activeFocus?.id === rf.id || activeFocus?.id === `terminal-group:${g.key}`}
          {@const regionLabel = item.country ? countryName(item.country, locale) : tc.platformRegionUnavailable}
          <button
            type="button"
            class="sr-leaf-pill"
            class:is-active={selected}
            class:is-region-mismatch={item.status === 'mismatch'}
            class:is-region-ok={item.status === 'ok'}
            class:is-muted={item.status === 'unavailable'}
            onpointerenter={(e) => enterFocus(rf, e.currentTarget, e.pointerType)}
            onpointerleave={(e) => leaveFocus(rf, e.pointerType)}
            onclick={(e) => togglePin(rf, e.currentTarget, e)}
          >
            <span>{tc.platformRegionName[item.id] ?? item.id}</span>
            <span class="sr-ai-status">· {regionLabel}{item.status === 'mismatch' ? ' !' : ''}</span>
          </button>
        {/each}
      </div>
    </div>
  {/if}
{/snippet}

{#snippet categoryMatrixRows(g: SplitGroup)}
  {#each g.rows as row (row.key)}
    {@const visibleLeaves = row.leaves.filter((l) => l.kind !== 'terminal')}
    {#if visibleLeaves.length > 0}
      <div class="sr-cat-row">
        <span class="sr-cat-label">{row.label}</span>
        <div class="sr-leaves">
          {#each visibleLeaves as leaf (leaf.key)}
            {@const lf = focusForLeaf(g, leaf)}
            {@const drift = drifts.get(leaf.key)}
            {@const leafSelected = activeFocus?.id === lf.id || activeFocus?.id === `browser-group:${g.key}`}
            <button
              type="button"
              class="sr-leaf-pill"
              class:is-active={leafSelected}
              class:is-self={leaf.kind === 'self'}
              class:is-drifted={Boolean(drift)}
              onpointerenter={(e) => enterFocus(lf, e.currentTarget, e.pointerType)}
              onpointerleave={(e) => leaveFocus(lf, e.pointerType)}
              onclick={(e) => togglePin(lf, e.currentTarget, e)}
            >
              {@render siteMark(leaf)}
              <span>{leaf.label}</span>
              {#if drift}
                <span class="sr-drift-tag">{formatDriftTag(drift)}</span>
              {/if}
            </button>
          {/each}
        </div>
      </div>
    {/if}
  {/each}
{/snippet}

{#snippet bypassRow(g: SplitGroup)}
  {#if g.bypassLeaves.length > 0}
    <div class="sr-cat-row">
      <span class="sr-cat-label">{s.h3BypassLabel}</span>
      <div class="sr-leaves">
        {#each g.bypassLeaves as leaf (`bypass:${leaf.key}`)}
          {@const bf = focusForBypassLeaf(g, leaf)}
          {@const selected = activeFocus?.id === bf.id || activeFocus?.id === `browser-group:${g.key}`}
          <button
            type="button"
            class="sr-leaf-pill is-ai-fail"
            class:is-active={selected}
            onpointerenter={(e) => enterFocus(bf, e.currentTarget, e.pointerType)}
            onpointerleave={(e) => leaveFocus(bf, e.pointerType)}
            onclick={(e) => togglePin(bf, e.currentTarget, e)}
          >
            {@render siteMark(leaf)}
            <span>{leaf.label}</span>
            <span class="sr-ai-status font-mono">· HTTP/3</span>
          </button>
        {/each}
      </div>
    </div>
  {/if}
{/snippet}

{#snippet categoryMatrix(g: SplitGroup, dimmed = false)}
  {#if g.rows.length > 0 || g.bypassLeaves.length > 0}
    <div class="sr-cat-rows" class:is-en={getLocaleConfig(locale).isWideLabels} class:is-dimmed={dimmed}>
      {@render categoryMatrixRows(g)}
      {@render bypassRow(g)}
    </div>
  {/if}
{/snippet}

{#snippet desktopBrowserBranchRow(g: SplitGroup)}
  {@const bKey = `browser:${g.key}`}
  {@const branchActive = activeFocus?.branchKey === bKey}
  {@const branchLinked = activeFocus?.linkedBranchKey === bKey}
  {@const branchDimmed = Boolean(activeFocus) && !branchActive && !branchLinked}
  <div class="sr-branch sr-branch-rich" class:is-dimmed={branchDimmed}>
    <div class="sr-exit-head-wrap">
      <button
        type="button"
        class="sr-exit-head"
        class:is-active={branchActive}
        class:is-linked={branchLinked && terminalSameExit}
        class:is-linked-warn={branchLinked && !terminalSameExit}
        data-sr-head={bKey}
        data-sr-origin="browser"
        data-sr-dashed="false"
        onpointerenter={(e) => enterFocus(focusForBrowserGroup(g), e.currentTarget, e.pointerType)}
        onpointerleave={(e) => leaveFocus(focusForBrowserGroup(g), e.pointerType)}
        onclick={(e) => togglePin(focusForBrowserGroup(g), e.currentTarget, e)}
      >
        {@render browserExitHeaderContent(g)}
      </button>
      {#if g.ip && onCopyIP}
        <button
          type="button"
          class="sr-copy-ip-btn"
          title={s.page.copyIPTooltip}
          aria-label={s.page.copyIPTooltip}
          onclick={(e) => {
            e.stopPropagation();
            onCopyIP?.(g.ip);
          }}
        >
          <Icon name="copy" class="text-[11px]" />
        </button>
      {/if}
    </div>

    {@render categoryMatrix(g, branchLinked)}
  </div>
{/snippet}

{#snippet desktopTerminalBranchRow(g: SplitGroup)}
  {@const bKey = `terminal:${g.key}`}
  {@const branchActive = activeFocus?.branchKey === bKey}
  {@const branchLinked = activeFocus?.linkedBranchKey === bKey}
  {@const branchDimmed = Boolean(activeFocus) && !branchActive && !branchLinked}
  <div class="sr-branch sr-branch-rich" class:is-dimmed={branchDimmed}>
    <div class="sr-exit-head-wrap">
      <button
        type="button"
        class="sr-exit-head"
        class:is-active={branchActive}
        class:is-linked={branchLinked && terminalSameExit}
        class:is-linked-warn={branchLinked && !terminalSameExit}
        data-sr-head={bKey}
        data-sr-origin="terminal"
        data-sr-dashed="false"
        onpointerenter={(e) => enterFocus(focusForTerminalGroup(g), e.currentTarget, e.pointerType)}
        onpointerleave={(e) => leaveFocus(focusForTerminalGroup(g), e.pointerType)}
        onclick={(e) => togglePin(focusForTerminalGroup(g), e.currentTarget, e)}
      >
        {@render terminalExitHeaderContent(g)}
      </button>
      {#if g.ip && onCopyIP}
        <button
          type="button"
          class="sr-copy-ip-btn"
          title={s.page.copyIPTooltip}
          aria-label={s.page.copyIPTooltip}
          onclick={(e) => {
            e.stopPropagation();
            onCopyIP?.(g.ip);
          }}
        >
          <Icon name="copy" class="text-[11px]" />
        </button>
      {/if}
    </div>

    {#if hasAIProbes}
      <div class="sr-cat-rows" class:is-en={getLocaleConfig(locale).isWideLabels} class:is-dimmed={branchLinked}>
        {@render aiProbeRows(g)}
      </div>
    {:else}
      <p class="sr-term-scope-note flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>{s.terminalScopeNote}</span>
        {#if onUpgradeAI}
          <button
            type="button"
            onclick={() => onUpgradeAI()}
            class="inline-flex items-center gap-1 font-medium text-(--radar-400) hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
          >
            <span>{tc.upgradeAI}</span>
            <Icon name="chevron-right" class="text-[9px]" />
          </button>
        {/if}
      </p>
    {/if}
  </div>
{/snippet}

{#snippet desktopFailedBranch()}
  {@const failActive = activeFocus?.branchKey === 'browser:__failed__'}
  {@const failDimmed = Boolean(activeFocus) && !failActive}
  <div class="sr-branch sr-branch-rich" class:is-dimmed={failDimmed}>
    <span
      class="sr-exit-head is-muted"
      data-sr-head="browser:__failed__"
      data-sr-origin="browser"
      data-sr-dashed="true"
    >
      <span class="sr-hollow-dot" aria-hidden="true"></span>
      <span>{s.unreachable}</span>
    </span>
    <div class="sr-cat-rows" class:is-en={getLocaleConfig(locale).isWideLabels}>
      {#each failedRows as row (row.key)}
        <div class="sr-cat-row">
          <span class="sr-cat-label">{row.label}</span>
          <div class="sr-leaves">
            {#each row.leaves as leaf (leaf.key)}
              {@const ff = focusForFailed(leaf)}
              {@const drift = drifts.get(leaf.key)}
              <button
                type="button"
                class="sr-leaf-pill is-muted"
                class:is-active={activeFocus?.id === ff.id}
                class:is-drifted={Boolean(drift)}
                onpointerenter={(e) => enterFocus(ff, e.currentTarget, e.pointerType)}
                onpointerleave={(e) => leaveFocus(ff, e.pointerType)}
                onclick={(e) => togglePin(ff, e.currentTarget, e)}
              >
                {@render siteMark(leaf)}
                <span>{leaf.label}</span>
                {#if drift}
                  <span class="sr-drift-tag">{formatDriftTag(drift)}</span>
                {/if}
              </button>
            {/each}
          </div>
        </div>
      {/each}
    </div>
  </div>
{/snippet}

<div class="sr-stage" bind:this={stageEl}>
  <!-- Desktop SVG Fork Diagram (>= 640px) -->
  <div class="sr-desktop-graph" bind:this={graphEl}>
    {#if svgW > 0 && svgH > 0}
      <svg class="sr-svg" width={svgW} height={svgH} viewBox="0 0 {svgW} {svgH}" aria-hidden="true">
        {#each orderedLines as line (line.key)}
          {@const active = isLineHighlighted(line)}
          {@const dimmed = Boolean(activeFocus) && !active}
          <g class="sr-connector" class:is-active={active} class:is-dimmed={dimmed}>
            <path
              d={line.d}
              fill="none"
              stroke-dasharray={line.dashed ? '3.5 3.5' : undefined}
            />
            {#if line.arrow}
              <path d={line.arrow} fill="none" />
            {/if}
          </g>
        {/each}
      </svg>
    {/if}

    <div class="sr-origin-slot" class:is-top={browserBranchCount <= 1}>
      <div class="sr-origin-pill" class:is-active={highlightBrowser} bind:this={browserOriginEl}>
        <Icon name="window-maximize" class="text-[10px] text-(--slate-400)" />
        <span>{s.browser}</span>
      </div>
    </div>

    <div class="sr-branches sr-branches-rich">
      {#each view.groups as g (g.key)}
        {@render desktopBrowserBranchRow(g)}
      {/each}

      {#if view.failed.length > 0}
        {@render desktopFailedBranch()}
      {/if}
    </div>

    {#if terminalExitGroup}
      <div class="sr-section-divider" aria-hidden="true"></div>

      <div class="sr-origin-slot is-top">
        <div class="sr-origin-pill" class:is-active={highlightTerminal} bind:this={terminalOriginEl}>
          <span class="tc-charm-prompt" aria-hidden="true">&gt;_</span>
          <span>{s.terminal}</span>
        </div>
      </div>

      <div class="sr-branches sr-branches-rich">
        {@render desktopTerminalBranchRow(terminalExitGroup)}
      </div>
    {/if}
  </div>

  <!-- Mobile Full-Width Exit Cards (< 640px) -->
  <div class="sr-mobile-cards">
    {#if terminalExitGroup}
      <div class="sr-msection-label">
        <Icon name="window-maximize" class="text-[10px] text-(--slate-400)" />
        <span>{s.browser}</span>
      </div>
    {/if}

    <div class="sr-mcard-list">
      {#each mobileGroups as g (g.key)}
        {@const layout = buildMobileGroupLayout(g)}
        {@const siteCount = g.leaves.filter((l) => l.kind !== 'terminal').length || g.bypassLeaves.length}
        {@const hasBypass = g.bypassLeaves.length > 0}
        {@const cardFocus = pinnedFocus && pinnedFocus.branchKey === `browser:${g.key}` && pinnedFocus.headline ? pinnedFocus : null}
        {@const isTerminalLinked = Boolean(hasTerminal && g.terminalJoined)}
        <article
          class="sr-mcard"
          class:is-leak={hasBypass}
          class:is-linked={isTerminalLinked && terminalSameExit}
          class:is-linked-warn={isTerminalLinked && !terminalSameExit}
        >
          <header class="sr-mcard-head">
            <div class="sr-mcard-row1">
              <div class="sr-mcard-title">
                {#if countryFlag(g.countryCode)}
                  <span class="emoji shrink-0">{countryFlag(g.countryCode)}</span>
                {/if}
                <span class="sr-mcard-place">{g.place}</span>
                {#if g.isWarp}
                  <span class="sr-exit-tag is-warp" title={s.warpTooltip}>WARP</span>
                {/if}
                {#if hasBypass}
                  <span class="sr-exit-tag is-leak">{s.h3BypassLabel}</span>
                {/if}
              </div>
              <div class="sr-mcard-stats">
                <span class="tnum">{s.mobileSiteCount(siteCount)}</span>
                {#if typeof g.avgLatencyMs === 'number'}
                  <span class="sr-msep" aria-hidden="true">·</span>
                  <span class="font-mono tnum text-(--slate-400)">{s.page.latencyLabel(g.avgLatencyMs)}</span>
                {/if}
                {#if g.ip && onCopyIP}
                  <button
                    type="button"
                    class="sr-mcard-copy"
                    title={s.page.copyIPTooltip}
                    aria-label={s.page.copyIPTooltip}
                    onclick={(e) => {
                      e.stopPropagation();
                      onCopyIP?.(g.ip);
                    }}
                  >
                    <Icon name="copy" class="text-[11px]" />
                  </button>
                {/if}
              </div>
            </div>
            <div class="sr-mcard-sub">
              {#if g.ip}
                <span class="font-mono">{formatDisplayIP(g.ip)}</span>
              {/if}
              {#if g.asn}
                <span class="sr-msep" aria-hidden="true">·</span>
                <span class="font-mono">{g.asn}</span>
              {/if}
              {#if g.isIPv6}
                <span class="sr-msep" aria-hidden="true">·</span>
                <span class="font-mono">IPv6</span>
              {/if}
            </div>
          </header>

          {#if layout.visibleRows.length > 0}
            <div class="sr-mcard-body" class:is-wide={getLocaleConfig(locale).isWideLabels}>
              {#each layout.visibleRows as row (row.key)}
                <div class="sr-mrow">
                  <span class="sr-mcat" class:is-leak={row.kind === 'bypass'}>{row.label}</span>
                  <div class="sr-msites">
                    {#each row.leaves as leaf (`${row.key}:${leaf.key}`)}
                      {#if row.kind === 'bypass'}
                        {@const bf = focusForBypassLeaf(g, leaf)}
                        <button
                          type="button"
                          class="sr-msite is-leak"
                          class:is-active={pinnedFocus?.id === bf.id}
                          onclick={(e) => toggleMobileFocus(bf, e)}
                        >
                          <span>{leaf.label}</span>
                          <span class="sr-msite-tag font-mono">HTTP/3</span>
                        </button>
                      {:else}
                        {@const lf = mobileFocusForLeaf(g, leaf)}
                        {@const drift = drifts.get(leaf.key)}
                        <button
                          type="button"
                          class="sr-msite"
                          class:is-self={leaf.kind === 'self'}
                          class:is-drifted={Boolean(drift)}
                          class:is-active={pinnedFocus?.id === lf.id}
                          onclick={(e) => toggleMobileFocus(lf, e)}
                        >
                          <span>{leaf.label}</span>
                          {#if drift}
                            <span class="sr-drift-tag">{formatDriftTag(drift)}</span>
                          {/if}
                        </button>
                      {/if}
                    {/each}
                  </div>
                </div>
              {/each}
            </div>
          {/if}

          {#if layout.canFold}
            <button
              type="button"
              class="sr-mcard-more"
              aria-expanded={layout.expanded}
              onclick={() => toggleMobileExpand(g.key)}
            >
              <span>
                {layout.expanded
                  ? s.mobileCollapseRest
                  : s.mobileExpandRest(
                      layout.hiddenRows.length,
                      layout.hiddenRows
                        .slice(0, 3)
                        .map((r) => r.label)
                        .join('/'),
                      layout.hiddenSiteCount,
                    )}
              </span>
              <Icon
                name="chevron-down"
                class="sr-mcard-chevron text-[10px]{layout.expanded ? ' is-open' : ''}"
              />
            </button>
          {/if}

          {#if cardFocus}
            <div class="sr-mcard-detail">
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs">
                  <span class="font-medium text-white">{cardFocus.headline}</span>
                  {#if cardFocus.meta}
                    <span class="text-(--slate-300) whitespace-pre-line font-mono tnum">{displayIPsInText(cardFocus.meta, revealed)}</span>
                  {/if}
                </div>
                {#if cardFocus.subNote}
                  <p class="mt-1 text-xs text-(--slate-400) leading-relaxed">{cardFocus.subNote}</p>
                {/if}
                {#if cardFocus.driftNote}
                  <p class="mt-1 text-xs leading-relaxed" style="color: var(--warn)">
                    {displayIPsInText(cardFocus.driftNote, revealed)}
                  </p>
                {/if}
              </div>
              <button
                type="button"
                class="sr-mcard-detail-close"
                aria-label={m.common.close}
                onclick={(e) => {
                  e.stopPropagation();
                  pinnedFocus = null;
                }}
              >
                <Icon name="xmark" class="text-[11px]" />
              </button>
            </div>
          {/if}
        </article>
      {/each}

      {#if view.failed.length > 0}
        {@const failCardFocus = pinnedFocus && pinnedFocus.branchKey === 'browser:__failed__' && pinnedFocus.headline ? pinnedFocus : null}
        <article class="sr-mcard is-unreachable">
          <header class="sr-mcard-head">
            <div class="sr-mcard-row1">
              <div class="sr-mcard-title">
                <span class="sr-hollow-dot" aria-hidden="true"></span>
                <span class="sr-mcard-place text-(--slate-300)">{s.unreachable}</span>
              </div>
              <div class="sr-mcard-stats">
                <span class="tnum text-(--slate-400)">{s.mobileSiteCount(view.failed.length)}</span>
              </div>
            </div>
          </header>
          <div class="sr-mcard-body" class:is-wide={getLocaleConfig(locale).isWideLabels}>
            {#each failedRows as row (row.key)}
              <div class="sr-mrow">
                <span class="sr-mcat">{row.key === 'site' ? s.mobileCat.site : s.mobileCat[row.key as SplitCategory]}</span>
                <div class="sr-msites">
                  {#each row.leaves as leaf (leaf.key)}
                    {@const ff = focusForFailed(leaf)}
                    {@const drift = drifts.get(leaf.key)}
                    <button
                      type="button"
                      class="sr-msite is-muted"
                      class:is-drifted={Boolean(drift)}
                      class:is-active={pinnedFocus?.id === ff.id}
                      onclick={(e) => toggleMobileFocus(ff, e)}
                    >
                      <span>{leaf.label}</span>
                      {#if drift}
                        <span class="sr-drift-tag">{formatDriftTag(drift)}</span>
                      {/if}
                    </button>
                  {/each}
                </div>
              </div>
            {/each}
          </div>
          {#if failCardFocus}
            <div class="sr-mcard-detail">
              <div class="min-w-0 flex-1">
                <div class="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs">
                  <span class="font-medium text-white">{failCardFocus.headline}</span>
                  {#if failCardFocus.meta}
                    <span class="text-(--slate-400)">{failCardFocus.meta}</span>
                  {/if}
                </div>
                {#if failCardFocus.driftNote}
                  <p class="mt-1 text-xs leading-relaxed" style="color: var(--warn)">
                    {displayIPsInText(failCardFocus.driftNote, revealed)}
                  </p>
                {/if}
              </div>
              <button
                type="button"
                class="sr-mcard-detail-close"
                aria-label={m.common.close}
                onclick={(e) => {
                  e.stopPropagation();
                  pinnedFocus = null;
                }}
              >
                <Icon name="xmark" class="text-[11px]" />
              </button>
            </div>
          {/if}
        </article>
      {/if}
    </div>

    {#if terminalExitGroup}
      {@const termCardFocus = pinnedFocus && pinnedFocus.branchKey === `terminal:${terminalExitGroup.key}` && pinnedFocus.headline ? pinnedFocus : null}
      <div class="sr-msection-label mt-4">
        <span class="tc-charm-prompt" aria-hidden="true">&gt;_</span>
        <span>{s.terminal}</span>
      </div>
      <article
        class="sr-mcard"
        class:is-linked={terminalSameExit}
        class:is-linked-warn={!terminalSameExit && hasBrowserExits}
      >
        <header class="sr-mcard-head">
          <div class="sr-mcard-row1">
            <div class="sr-mcard-title">
              {#if countryFlag(terminalExitGroup.countryCode)}
                <span class="emoji shrink-0">{countryFlag(terminalExitGroup.countryCode)}</span>
              {/if}
              <span class="sr-mcard-place">{terminalExitGroup.place}</span>
              {#if terminalSameExit}
                <span class="sr-exit-tag is-same">{s.terminalSameExit}</span>
              {:else if hasBrowserExits}
                <span class="sr-exit-tag is-warn">{s.terminalSplitExit}</span>
              {/if}
            </div>
            {#if terminalExitGroup.ip && onCopyIP}
              <button
                type="button"
                class="sr-mcard-copy"
                title={s.page.copyIPTooltip}
                aria-label={s.page.copyIPTooltip}
                onclick={(e) => {
                  e.stopPropagation();
                  onCopyIP?.(terminalExitGroup.ip);
                }}
              >
                <Icon name="copy" class="text-[11px]" />
              </button>
            {/if}
          </div>
          <div class="sr-mcard-sub">
            {#if terminalExitGroup.ip}
              <span class="font-mono">{formatDisplayIP(terminalExitGroup.ip)}</span>
            {/if}
            {#if terminalExitGroup.asn}
              <span class="sr-msep" aria-hidden="true">·</span>
              <span class="font-mono">{terminalExitGroup.asn}</span>
            {/if}
            {#if terminalDiagnostics?.proxy}
              {@const rTag = shortRouteTag(terminalDiagnostics.proxy)}
              {#if rTag}
                <span class="sr-msep" aria-hidden="true">·</span>
                <span>{rTag}</span>
              {/if}
              {#if terminalDiagnostics.proxy.cli_mismatch}
                <span class="sr-msep" aria-hidden="true">·</span>
                <span style="color: var(--warn)">{tc.cliMismatchTag}</span>
              {/if}
            {/if}
          </div>
        </header>

        {#if hasAIProbes}
          <div class="sr-mcard-body" class:is-wide={getLocaleConfig(locale).isWideLabels}>
            {#if aiToolProbes.length > 0}
              <div class="sr-mrow">
                <span class="sr-mcat">{tc.aiRowTools}</span>
                <div class="sr-msites">
                  {#each aiToolProbes as item (item.id)}
                    {@const af = focusForAI(terminalExitGroup, item)}
                    <button
                      type="button"
                      class="sr-msite"
                      class:is-leak={isAIFail(item.status)}
                      class:is-drifted={item.status === 'tls_error'}
                      class:is-muted={item.status === 'unknown'}
                      class:is-active={pinnedFocus?.id === af.id}
                      onclick={(e) => toggleMobileFocus(af, e)}
                    >
                      <span>{tc.diagProbeName[item.id] ?? item.id}</span>
                      {#if item.status === 'available'}
                        {#if item.latency_ms}
                          <span class="sr-ai-lat font-mono tnum">{formatAILatency(item.latency_ms)}</span>
                        {/if}
                      {:else}
                        <span class="sr-msite-tag">{tc.aiShortStatus[item.status] ?? item.status}</span>
                      {/if}
                    </button>
                  {/each}
                </div>
              </div>
            {/if}
            {#if aiApiProbes.length > 0}
              <div class="sr-mrow">
                <span class="sr-mcat">{tc.aiRowApi}</span>
                <div class="sr-msites">
                  {#each aiApiProbes as item (item.id)}
                    {@const af = focusForAI(terminalExitGroup, item)}
                    <button
                      type="button"
                      class="sr-msite"
                      class:is-leak={isAIFail(item.status)}
                      class:is-drifted={item.status === 'tls_error'}
                      class:is-muted={item.status === 'unknown'}
                      class:is-active={pinnedFocus?.id === af.id}
                      onclick={(e) => toggleMobileFocus(af, e)}
                    >
                      <span>{tc.diagProbeName[item.id] ?? item.id}</span>
                      {#if item.status === 'available'}
                        {#if item.latency_ms}
                          <span class="sr-ai-lat font-mono tnum">{formatAILatency(item.latency_ms)}</span>
                        {/if}
                      {:else}
                        <span class="sr-msite-tag">{tc.aiShortStatus[item.status] ?? item.status}</span>
                      {/if}
                    </button>
                  {/each}
                </div>
              </div>
            {/if}
            {#if platformRegions.length > 0}
              <div class="sr-mrow">
                <span class="sr-mcat">{tc.platformRegionRow}</span>
                <div class="sr-msites">
                  {#each platformRegions as item (item.id)}
                    {@const rf = focusForRegion(terminalExitGroup, item)}
                    {@const regionLabel = item.country ? countryName(item.country, locale) : tc.platformRegionUnavailable}
                    <button
                      type="button"
                      class="sr-msite"
                      class:is-drifted={item.status === 'mismatch'}
                      class:is-muted={item.status === 'unavailable'}
                      class:is-active={pinnedFocus?.id === rf.id}
                      onclick={(e) => toggleMobileFocus(rf, e)}
                    >
                      <span>{tc.platformRegionName[item.id] ?? item.id}</span>
                      <span class="sr-msite-tag">{regionLabel}{item.status === 'mismatch' ? ' !' : ''}</span>
                    </button>
                  {/each}
                </div>
              </div>
            {/if}
          </div>
        {:else}
          <div class="sr-mcard-body">
            <p class="sr-term-scope-note flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>{s.terminalScopeNote}</span>
              {#if onUpgradeAI}
                <button
                  type="button"
                  onclick={() => onUpgradeAI()}
                  class="inline-flex items-center gap-1 font-medium text-(--radar-400) hover:underline underline-offset-4 cursor-pointer whitespace-nowrap"
                >
                  <span>{tc.upgradeAI}</span>
                  <Icon name="chevron-right" class="text-[9px]" />
                </button>
              {/if}
            </p>
          </div>
        {/if}

        {#if termCardFocus}
          <div class="sr-mcard-detail">
            <div class="min-w-0 flex-1">
              <div class="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs">
                <span class="font-medium text-white">{termCardFocus.headline}</span>
                {#if termCardFocus.meta}
                  <span class="text-(--slate-300)">{displayIPsInText(termCardFocus.meta, revealed)}</span>
                {/if}
              </div>
              {#if termCardFocus.explain}
                <p class="mt-1 text-xs text-(--slate-300) leading-relaxed">{termCardFocus.explain}</p>
              {/if}
              {#if termCardFocus.subNote}
                <p class="mt-1 text-xs text-(--slate-400) whitespace-pre-line leading-relaxed">{termCardFocus.subNote}</p>
              {/if}
            </div>
            <button
              type="button"
              class="sr-mcard-detail-close"
              aria-label={m.common.close}
              onclick={(e) => {
                e.stopPropagation();
                pinnedFocus = null;
              }}
            >
              <Icon name="xmark" class="text-[11px]" />
            </button>
          </div>
        {/if}
      </article>
    {/if}
  </div>

  {#if status === 'running' && view.pending.length > 0}
    <div class="mt-4 pt-3 border-t border-slate-800/70 flex flex-wrap items-center gap-1.5 text-[11px] text-(--slate-500)">
      <span>⋯ {s.waiting}</span>
      {#each view.pending.slice(0, 8) as leaf (leaf.key)}
        <span class="sr-pending-pill">
          {@render siteMark(leaf)}
          <span>{leaf.label}</span>
        </span>
      {/each}
      {#if view.pending.length > 8}
        <span class="text-(--slate-600) font-mono">+{view.pending.length - 8}</span>
      {/if}
    </div>
  {/if}

  {#if activeFocus}
    <div class="sr-tip" role="tooltip" style={tipStyle}>
      {#if activeFocus.headline || activeFocus.ip}
        <div class="flex flex-wrap items-baseline gap-1.5">
          {#if activeFocus.headline}
            <span class="text-(--slate-400)">{activeFocus.headline}</span>
          {/if}
          {#if activeFocus.ip}
            <span class="font-mono font-semibold text-white break-all">{formatDisplayIP(activeFocus.ip)}</span>
          {/if}
        </div>
      {/if}
      {#if activeFocus.meta}
        <div class="text-(--slate-300) whitespace-pre-line" class:mt-1={Boolean(activeFocus.headline || activeFocus.ip)}>
          {displayIPsInText(activeFocus.meta, revealed)}
        </div>
      {/if}
      {#if activeFocus.explain}
        <div class="mt-1.5 text-xs text-(--slate-300) leading-relaxed">
          {activeFocus.explain}
        </div>
      {/if}
      {#if activeFocus.subNote}
        <div class="mt-1.5 pt-1.5 border-t border-slate-800/80 text-xs text-(--slate-400) whitespace-pre-line leading-relaxed">
          {activeFocus.subNote}
        </div>
      {/if}
      {#if activeFocus.driftNote}
        <div class="mt-1.5 pt-1.5 border-t border-slate-800/80 text-xs" style="color: var(--warn)">
          {displayIPsInText(activeFocus.driftNote, revealed)}
        </div>
      {/if}
    </div>
  {/if}
</div>
