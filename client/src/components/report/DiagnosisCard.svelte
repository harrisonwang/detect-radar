<script lang="ts">
  import { countryName, getLocaleConfig, getMessages, joinList, localePath, type Locale } from '../../i18n';
  import type { Finding, ReportModel, Severity } from '../../lib/report';
  import { stateVar, stateSoft } from '../../lib/report';
  import { displayIPsInText } from '../../lib/ipDisplay';
  import { gradeHex } from '../../lib/radarProjection';
  import type { ScanDiff } from '../../lib/scanHistory';
  import type { RadarGrade } from '../../lib/types';
  import { guideSlugFromHref, specialistToolFromHref, trackEvent } from '../../lib/analytics';
  import type { IconName } from '../../lib/icons';
  import Icon from '../Icon.svelte';
  import { onMount, tick } from 'svelte';
  import { findingAnchorId, scrollToAndFlash } from '../../lib/radarLinks';

  interface Props {
    locale?: Locale;
    report: ReportModel | null;
    isScanning?: boolean;
    retesting?: boolean;
    dnsPending?: boolean;
    scanStageLabel?: string;
    revealed?: boolean;
    active?: boolean;
    scanDiff?: ScanDiff | null;
    onOpenFeedback?: () => void;
    onCopyPromo?: (code: string) => void;
    onCopySummary?: () => void;
    onCopyFeedback?: (message: string, tone?: 'ok' | 'error') => void;
    onStart?: () => void;
    onRescan?: () => void;
    highlightFindingIds?: readonly string[];
    onFindingHover?: (findingId: string | null) => void;
    locateRequest?: { findingId: string; nonce: number } | null;
  }

  const SPECIALIST_TOOL_LINKS: Record<string, string> = {
    'dns-leak': '/dns-leak-test/',
    'webrtc-leak': '/webrtc-leak-test/',
    'ipv6-leak': '/ipv6-leak-test/',
  };

  const GUIDE_LINKS: Record<string, { path: string; kind: 'fix' | 'explain' }> = {
    'dns-leak': { path: '/guides/fix-dns-leak/', kind: 'fix' },
    'webrtc-leak': { path: '/guides/fix-webrtc-leak/', kind: 'fix' },
    'ipv6-leak': { path: '/guides/fix-ipv6-leak/', kind: 'fix' },
    'tz-mismatch': { path: '/guides/timezone-language-mismatch/', kind: 'fix' },
    'lang-mismatch': { path: '/guides/timezone-language-mismatch/', kind: 'fix' },
    'datacenter': { path: '/guides/datacenter-vs-residential-ip/', kind: 'explain' },
    'high-auto-cloud': { path: '/guides/datacenter-vs-residential-ip/', kind: 'explain' },
    'blacklist': { path: '/guides/dnsbl-ip-blacklist-check-explained/', kind: 'fix' },
    'proxy-flag': { path: '/guides/datacenter-vs-residential-ip/', kind: 'explain' },
    'tor-exit': { path: '/guides/datacenter-vs-residential-ip/', kind: 'explain' },
    'fraud-score': { path: '/guides/ip-quality-score-explained/', kind: 'explain' },
    'fp-hooked': { path: '/guides/understanding-score-and-modes/', kind: 'explain' },
    'webgl-mismatch': { path: '/guides/understanding-score-and-modes/', kind: 'explain' },
    'webdriver': { path: '/guides/understanding-score-and-modes/', kind: 'explain' },
  };

  let {
    locale = 'zh-CN',
    report,
    isScanning = false,
    retesting = false,
    dnsPending = false,
    scanStageLabel = '',
    revealed = true,
    active = false,
    scanDiff = null,
    onOpenFeedback,
    onCopyPromo,
    onCopySummary,
    onCopyFeedback,
    onStart,
    onRescan,
    highlightFindingIds = [],
    onFindingHover,
    locateRequest = null,
  }: Props = $props();

  let hydrated = $state(false);
  onMount(() => {
    hydrated = true;
  });

  let msg = $derived(getMessages(locale));
  let d = $derived(msg.home.diagnosis);
  let h = $derived(msg.home.history);

  function shortFindingName(id: string): string {
    const map = d.findingShort as Record<string, string>;
    return map[id] ?? id;
  }

  function prioritizeFindings(ids: string[]): string[] {
    return [...ids].sort((a, b) => {
      const al = a.endsWith('-leak') ? 0 : 1;
      const bl = b.endsWith('-leak') ? 0 : 1;
      return al - bl;
    });
  }

  function formatFindingList(ids: string[]): string {
    return joinList(prioritizeFindings(ids).slice(0, 2).map(shortFindingName), locale);
  }

  function shortPlace(geo?: string): string {
    if (!geo || geo === '—') return '';
    return geo.split('·')[0].trim();
  }

  let diffView = $derived.by(() => {
    if (!scanDiff || !report) return null;
    if (!scanDiff.hasMeaningfulChange) {
      return { kind: 'same' as const };
    }
    const resolved = prioritizeFindings(scanDiff.resolvedFindings);
    const added = prioritizeFindings(scanDiff.newFindings);
    const activeFindings = report.findings.filter((f) => f.severity !== 'info');
    const activeSorted = [...activeFindings].sort(
      (a, b) => (a.severity === 'leak' ? 0 : 1) - (b.severity === 'leak' ? 0 : 1),
    );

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
        afterText = shortFindingName(activeSorted[0].id);
        afterColor = activeSorted[0].severity === 'leak' ? 'var(--leak)' : 'var(--warn)';
      } else if (activeSorted.length > 1) {
        afterText = h.remainingMore(shortFindingName(activeSorted[0].id), activeSorted.length);
        afterColor = activeSorted.some((f) => f.severity === 'leak') ? 'var(--leak)' : 'var(--warn)';
      }
      return {
        kind: 'transition' as const,
        strike: true,
        beforeText: formatFindingList(resolved),
        afterText,
        afterColor,
        exitNote: '',
      };
    }

    if (added.length > 0) {
      const addedHasLeak = added.some(
        (id) => activeSorted.find((f) => f.id === id)?.severity === 'leak',
      );
      const addedColor = addedHasLeak ? 'var(--leak)' : 'var(--warn)';
      if (resolved.length > 0) {
        return {
          kind: 'transition' as const,
          strike: true,
          beforeText: formatFindingList(resolved),
          afterText: formatFindingList(added),
          afterColor: addedColor,
          exitNote: '',
        };
      }
      if (scanDiff.prev.findingIds.length === 0) {
        return {
          kind: 'transition' as const,
          strike: false,
          beforeText: d.noIssues,
          afterText: formatFindingList(added),
          afterColor: addedColor,
          exitNote: '',
        };
      }
      return {
        kind: 'single' as const,
        text: h.added(formatFindingList(added)),
        color: addedColor,
        exitNote: '',
      };
    }

    if (scanDiff.gradeChanged) {
      const formatGrade = (g: RadarGrade) =>
        g === '?' ? msg.home.grade.titles.unknown : h.gradeLabel(g);
      return {
        kind: 'transition' as const,
        strike: false,
        beforeText: formatGrade(scanDiff.prevGrade),
        afterText: formatGrade(scanDiff.currentGrade),
        afterColor: gradeHex(scanDiff.currentGrade),
        exitNote: '',
      };
    }
    if (exitNote) {
      return { kind: 'single' as const, text: exitNote, color: 'var(--slate-300)', exitNote: '' };
    }
    return { kind: 'same' as const };
  });

  let sevMap = $derived<Record<Severity, { color: string; soft: string; label: string; icon: IconName }>>({
    leak: { color: 'var(--leak)', soft: 'var(--leak-soft)', label: d.sev.leak, icon: 'triangle-exclamation' },
    contradiction: { color: 'var(--warn)', soft: 'var(--warn-soft)', label: d.sev.contradiction, icon: 'not-equal' },
    caution: { color: 'var(--warn)', soft: 'var(--warn-soft)', label: d.sev.caution, icon: 'circle-exclamation' },
    info: { color: 'var(--unknown)', soft: 'var(--unknown-soft)', label: d.sev.info, icon: 'circle-info' },
  });

  const ENV = (import.meta as unknown as { env?: Record<string, string | boolean> }).env ?? {};
  const partnerEnabled =
    ENV.PUBLIC_PARTNER_ENABLED === true ||
    ENV.PUBLIC_PARTNER_ENABLED === 'true' ||
    ENV.PUBLIC_PARTNER_ENABLED === '1';
  const IP_QUALITY_FINDINGS = new Set(['datacenter', 'blacklist', 'proxy-flag', 'fraud-score']);

  function envText(key: string): string {
    const val = ENV[key];
    return typeof val === 'string' ? val.trim() : '';
  }

  function partnerSlug(url: string): string {
    try {
      return new URL(url).hostname.replace(/^www\./, '') || 'partner';
    } catch {
      return 'partner';
    }
  }

  let partner = $derived.by(() => {
    if (!partnerEnabled || !report) return null;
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
  });

  const DEFAULT_FINDINGS_COUNT = 3;
  let findingsExpanded = $state(false);
  $effect(() => {
    void report?.meta.scanId;
    void report?.scenario;
    findingsExpanded = false;
  });
  let visibleFindings = $derived(
    report
      ? findingsExpanded
        ? report.findings
        : report.findings.slice(0, DEFAULT_FINDINGS_COUNT)
      : [],
  );
  let hiddenFindingsCount = $derived(
    report ? Math.max(0, report.findings.length - DEFAULT_FINDINGS_COUNT) : 0,
  );
  let handledLocateNonce = 0;
  $effect(() => {
    const req = locateRequest;
    if (!req || !report || req.nonce === handledLocateNonce) return;
    handledLocateNonce = req.nonce;
    const idx = report.findings.findIndex((f) => f.id === req.findingId);
    if (idx < 0) return;
    if (idx >= DEFAULT_FINDINGS_COUNT) findingsExpanded = true;
    void tick().then(() => {
      const el = document.getElementById(findingAnchorId(req.findingId));
      scrollToAndFlash(el);
    });
  });
  let hasWebRTCAndIPv6Leak = $derived(
    Boolean(
      report &&
        report.findings.some((f) => f.id === 'webrtc-leak') &&
        report.findings.some((f) => f.id === 'ipv6-leak'),
    ),
  );
  let dnsUnobserved = $derived(
    Boolean(
      report &&
        !dnsPending &&
        !isScanning &&
        report.radarSummary.grade.blips.some((b) => b.id === 'dns' && b.ring === 'outer_unknown'),
    ),
  );
  let persistedLeakHint = $derived.by(() => {
    if (!scanDiff || scanDiff.persistedLeakFindings.length === 0) return null;
    const ordered = prioritizeFindings(scanDiff.persistedLeakFindings);
    const labels = ordered.map(shortFindingName);
    const listText = joinList(labels, locale);
    const guideEntry = GUIDE_LINKS[ordered[0]];
    const matchedFinding = report?.findings.find((f) => f.id === ordered[0]);
    const guideHref = guideEntry
      ? `${localePath(guideEntry.path, locale)}${matchedFinding?.guideHash ?? ''}`
      : undefined;
    return {
      text: scanDiff.ipChanged
        ? h.persistedLeakAfterSwitch(listText)
        : h.persistedLeakSameExit(listText),
      guideHref,
      guideLabel: guideHref ? h.persistedLeakGuideCta : undefined,
    };
  });

  interface CleanCheckRow {
    icon: IconName;
    color: string;
    text: string;
  }

  let cleanCheckRows = $derived.by((): CleanCheckRow[] => {
    if (!report) return [];
    const cc = d.cleanChecks;
    const gr = report.radarSummary.grade;
    const blips = gr.blips;
    const rows: CleanCheckRow[] = [];

    // 1. TL — 泄露检测
    const tlUnknowns = blips
      .filter((b) => b.quadrant === 'TL' && b.ring === 'outer_unknown')
      .map((b) => b.label);
    if (tlUnknowns.length === 0) {
      rows.push({ icon: 'circle-check', color: 'var(--sig)', text: cc.leaks });
    } else {
      const clearLeaks = ['WebRTC', 'DNS', 'IPv6'].filter((name) => !tlUnknowns.includes(name));
      rows.push({
        icon: 'circle-info',
        color: 'var(--unknown)',
        text:
          clearLeaks.length > 0
            ? cc.leaksPartial(joinList(clearLeaks, locale), joinList(tlUnknowns, locale))
            : cc.leaksAllUnknown(joinList(tlUnknowns, locale)),
      });
    }

    // 2. TR — IP 信誉
    rows.push({ icon: 'circle-check', color: 'var(--sig)', text: cc.reputation });

    // 3. BR — 浏览器环境
    const brTzUnknown = blips.some(
      (b) => b.quadrant === 'BR' && b.ring === 'outer_unknown',
    );
    const strictHadRegionMismatch =
      report.modes.strict.findingIds.includes('tz-mismatch') ||
      report.modes.strict.findingIds.includes('lang-mismatch');
    if (report.scenario === 'daily') {
      rows.push({
        icon: 'circle-check',
        color: 'var(--sig)',
        text: strictHadRegionMismatch ? cc.envDailyRegionExempt : cc.envDaily,
      });
    } else if (brTzUnknown) {
      rows.push({ icon: 'circle-info', color: 'var(--unknown)', text: cc.envStrictTzUnknown });
    } else {
      rows.push({ icon: 'circle-check', color: 'var(--sig)', text: cc.envStrict });
    }

    // 4. BL — 出口与连接 (only SS shows "无代理 / VPN 连接特征")
    const exitLabel = cc.exitLabels[report.identity.ipType] ?? cc.exitLabels.unknown;
    const connHint = blips.find((b) => b.id.startsWith('conn_'));
    const hasBroadcastHint = blips.some((b) => b.id === 'broadcast_ip');
    const hasDcHint = blips.some((b) => b.id === 'datacenter' && b.ring === 'outer_hint');
    const hasRelayHint = blips.some((b) => b.id === 'icloud_relay' && b.ring === 'outer_hint');
    const hasExitUnknown = blips.some((b) => b.id === 'exit_unknown');
    const origin = report.identity.ipOrigin;
    const originRegName = origin?.registry_country ? countryName(origin.registry_country, locale) : '';
    const originGeoName = origin?.geo_country ? countryName(origin.geo_country, locale) : '';

    if (gr.grade === 'SS') {
      rows.push({ icon: 'circle-check', color: 'var(--sig)', text: cc.exitSS(exitLabel) });
    } else if (report.scenario === 'daily') {
      if (hasRelayHint) {
        rows.push({ icon: 'circle-info', color: 'var(--info)', text: cc.exitDailyRelay });
      } else if (hasDcHint) {
        rows.push({ icon: 'circle-info', color: 'var(--info)', text: cc.exitDailyDatacenter });
      } else if (report.identity.ipType === 'unknown') {
        rows.push({ icon: 'circle-info', color: 'var(--unknown)', text: cc.exitDailyUnknown });
      } else {
        rows.push({ icon: 'circle-check', color: 'var(--sig)', text: cc.exitDaily(exitLabel) });
      }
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
      rows.push({
        icon: 'circle-info',
        color: 'var(--info)',
        text: cc.exitConnAndBroadcastHint(exitLabel, connHint.label),
      });
    } else if (connHint) {
      rows.push({
        icon: 'circle-info',
        color: 'var(--info)',
        text: cc.exitConnHint(exitLabel, connHint.label),
      });
    } else if (hasBroadcastHint) {
      rows.push({
        icon: 'circle-info',
        color: 'var(--info)',
        text: gr.connClean
          ? cc.exitBroadcastHint(exitLabel, originRegName, originGeoName)
          : cc.exitBroadcastConnUnknown(exitLabel, originRegName, originGeoName),
      });
    } else if (!gr.connClean) {
      rows.push({
        icon: 'circle-info',
        color: 'var(--unknown)',
        text: cc.exitConnUnknown(exitLabel),
      });
    } else {
      rows.push({ icon: 'circle-check', color: 'var(--sig)', text: cc.exitPlain(exitLabel) });
    }

    return rows;
  });
</script>

{#snippet findingItem(f: Finding)}
  {@const m = sevMap[f.severity]}
  {@const toolBase = SPECIALIST_TOOL_LINKS[f.id]}
  {@const toolHref = toolBase ? localePath(toolBase, locale) : undefined}
  {@const guideEntry = GUIDE_LINKS[f.id]}
  {@const guideHref = guideEntry ? `${localePath(guideEntry.path, locale)}${f.guideHash ?? ''}` : undefined}
  {@const guideLabel = guideEntry?.kind === 'fix' ? d.fixGuideAction : d.learnMoreAction}
  <li
    id={findingAnchorId(f.id)}
    class="finding-item flex items-start gap-2.5 min-w-0"
    class:is-linked={highlightFindingIds.includes(f.id)}
    onpointerenter={(e) => {
      if (e.pointerType === 'mouse') onFindingHover?.(f.id);
    }}
    onpointerleave={(e) => {
      if (e.pointerType === 'mouse') onFindingHover?.(null);
    }}
  >
    <span class="text-[10px] font-mono px-1.5 py-1 rounded shrink-0 flex items-center gap-1" style="color:{m.color}; background:{m.soft}">
      <Icon name={m.icon} />{m.label}
    </span>
    <div class="min-w-0 flex-1">
      <span class="text-sm text-(--slate-200) leading-snug wrap-anywhere block">{f.title}</span>
      {#if f.fact}
        <span class="text-xs text-(--slate-400) block mt-0.5 leading-relaxed wrap-anywhere">
          {displayIPsInText(f.fact, revealed)}
        </span>
      {/if}
      {#if toolHref || guideHref}
        <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {#if guideHref}
            <a
              href={guideHref}
              onclick={() => {
                const guide = guideSlugFromHref(guideHref);
                if (guide) {
                  trackEvent('guide-open', { from: 'home', guide, source: 'finding' });
                }
              }}
              class="py-0.5 text-(--radar-400)/95 hover:text-(--radar-400) hover:underline underline-offset-4 transition-colors font-medium"
            >{guideLabel}</a>
          {/if}
          {#if toolHref && guideHref}
            <span class="text-(--slate-600)" aria-hidden="true">·</span>
          {/if}
          {#if toolHref}
            <a
              href={toolHref}
              onclick={() => {
                const to = specialistToolFromHref(toolHref);
                if (to) {
                  trackEvent('tool-open', { from: 'home', to, source: 'finding' });
                }
              }}
              class="group py-0.5 inline-flex items-center gap-1 text-(--slate-300) hover:text-(--radar-400) transition-colors"
            >
              <span>{d.specialistAction}</span>
              <Icon name="chevron-right" class="text-[9px] text-(--slate-500) group-hover:text-(--radar-400) transition-transform group-hover:translate-x-0.5" />
            </a>
          {/if}
        </div>
      {/if}
    </div>
  </li>
{/snippet}

<div class="glass-card rounded-xl p-4 sm:p-6 lg:min-h-[428px] flex flex-col" class:scan-focus={active}>
  {#if isScanning && !report}
    <div class="space-y-3 min-h-[12rem] lg:min-h-0">
      {#if hydrated && scanStageLabel}
        <p class="inline-flex items-center gap-2 text-xs font-mono text-(--slate-400)" data-nosnippet>
          <Icon name="spinner" class="text-[11px] text-(--radar-400) motion-safe:animate-spin" />
          <span>{scanStageLabel}</span>
        </p>
      {/if}
      <div class="h-6 w-2/5 bg-slate-800 rounded animate-pulse"></div>
      <div class="h-4 w-4/5 bg-slate-800/70 rounded animate-pulse"></div>
      <div class="h-4 w-3/5 bg-slate-800/50 rounded animate-pulse mt-6"></div>
    </div>
  {:else if isScanning && report && dnsPending && !retesting}
    {@const phase1Findings = report.findings.filter((f) => f.severity !== 'info' && f.id !== 'dns-leak')}
    <div class="flex flex-col flex-1" data-nosnippet>
      <div class="flex items-start gap-3">
        <Icon name="spinner" class="mt-1.5 text-sm text-(--radar-400) motion-safe:animate-spin shrink-0" />
        <div class="min-w-0">
          <p class="text-lg sm:text-xl font-bold text-white leading-snug">{d.phase1PendingTitle}</p>
          <p class="text-xs sm:text-sm text-(--slate-400) mt-1 leading-relaxed max-w-xl">{d.phase1PendingSub}</p>
        </div>
      </div>

      <div class="mt-4 pt-4 border-t border-slate-800 flex-1 flex flex-col justify-between gap-3">
        {#if phase1Findings.length > 0}
          <div>
            <div class="flex items-center justify-between mb-2.5">
              <span class="text-xs font-mono text-(--slate-400) tracking-wider">{d.findingsLabel}</span>
              <span class="text-xs font-mono text-(--slate-400) tnum">{phase1Findings.length}</span>
            </div>
            <ul class="space-y-2.5">
              {#each phase1Findings.slice(0, DEFAULT_FINDINGS_COUNT) as f}
                {@render findingItem(f)}
              {/each}
            </ul>
          </div>
        {:else}
          <ul class="space-y-2.5 text-sm text-(--slate-300)">
            <li class="flex items-center gap-2.5">
              <Icon name="circle-check" class="text-[14px] shrink-0" style="color:var(--sig)" />
              <span>{d.cleanChecks.reputation}</span>
            </li>
            <li class="flex items-center gap-2.5">
              <Icon name="spinner" class="text-[13px] shrink-0 text-(--radar-400) motion-safe:animate-spin" />
              <span class="text-(--slate-400)">{d.phase1DnsChecking}</span>
            </li>
          </ul>
        {/if}

        {#if phase1Findings.length > 0}
          <p class="flex items-center gap-2 text-xs font-mono text-(--slate-400)">
            <Icon name="spinner" class="text-[11px] text-(--radar-400) motion-safe:animate-spin shrink-0" />
            <span>{d.phase1DnsChecking}</span>
          </p>
        {/if}
      </div>
    </div>
  {:else if report}
    {@const summary = report.radarSummary}
    {@const activeFindings = report.findings.filter((f) => f.severity !== 'info')}
    <div class="flex flex-col flex-1 scan-settle transition-opacity duration-150" class:opacity-60={retesting && isScanning} data-nosnippet>
      <div>
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-start gap-3 min-w-0">
            <span class="dot mt-2" style="background:{stateVar(summary.verdictState)}; --_soft:{stateSoft(summary.verdictState)}"></span>
            <p class="text-lg sm:text-xl md:text-2xl font-bold text-white leading-snug min-w-0 break-words [hyphens:auto]" lang={locale}>
              {activeFindings.length === 0 && summary.verdictState === 'coherent' ? d.noIssues : summary.headline}
            </p>
          </div>
          {#if onRescan}
            <button
              type="button"
              onclick={onRescan}
              disabled={isScanning || retesting}
              class="inline-flex items-center gap-1.5 min-h-8 px-2.5 py-1 rounded-lg border border-white/10 bg-slate-900/75 text-xs font-medium text-(--slate-300) hover:text-white hover:border-white/25 transition-colors cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
              title={msg.nav.rescan}
            >
              <Icon name="rotate-right" class={`text-[11px]${isScanning || retesting ? ' motion-safe:animate-spin' : ''}`} />
              <span class="whitespace-nowrap">{msg.common.rescan}</span>
            </button>
          {/if}
        </div>
        <p class="text-sm text-(--slate-400) mt-1.5 pl-[22px] leading-relaxed max-w-xl">{summary.sub}</p>
      </div>

      <div class="mt-5 pt-4 border-t border-slate-800 flex-1 flex flex-col justify-between">
        {#if activeFindings.length === 0 && summary.verdictState === 'coherent'}
          <ul class="space-y-3 text-sm text-(--slate-300)">
            {#each cleanCheckRows as row}
              <li class="flex items-center gap-2.5">
                <Icon name={row.icon} class="text-[14px] shrink-0" style="color:{row.color}" />
                <span>{row.text}</span>
              </li>
            {/each}
          </ul>
        {:else if report.findings.length === 0}
          {@const unmeasuredNames = summary.grade.blips.filter((b) => b.ring === 'outer_unknown' && (!dnsUnobserved || b.id !== 'dns')).map((b) => b.label)}
          <ul class="space-y-3.5 text-sm text-(--slate-300)">
            {#if unmeasuredNames.length > 0}
              <li class="flex items-center gap-2.5">
                <Icon name="circle-info" class="text-[14px] shrink-0" style="color:var(--unknown)" />
                <span>{d.cleanChecks.unmeasuredItems(joinList(unmeasuredNames, locale))}</span>
              </li>
            {/if}
            {#if dnsUnobserved}
              <li class="flex items-start gap-2.5">
                <Icon name="circle-info" class="text-[14px] mt-0.5 shrink-0" style="color:var(--unknown)" />
                <span>
                  {d.dnsUnobservedHint}<a
                    href={localePath('/dns-leak-test/', locale)}
                    onclick={() => trackEvent('tool-open', { from: 'home', to: 'dns', source: 'note' })}
                    class="text-(--radar-400)/95 hover:text-(--radar-400) hover:underline underline-offset-4 font-medium transition-colors"
                  >{d.dnsUnobservedLink}</a>{d.dnsUnobservedSuffix}
                </span>
              </li>
            {/if}
            <li class="flex items-center gap-2.5">
              <Icon name="circle-check" class="text-[14px] shrink-0" style="color:var(--sig)" />
              <span>{d.cleanChecks.unmeasuredRest}</span>
            </li>
          </ul>
        {:else}
          <div>
            <div class="flex items-center justify-between mb-3">
              <span class="text-xs font-mono text-(--slate-400) tracking-wider">{d.findingsLabel}</span>
              <span class="text-xs font-mono text-(--slate-400) tnum">{report.findings.length}</span>
            </div>
            <ul class="space-y-2.5">
              {#each visibleFindings as f}
                {@render findingItem(f)}
              {/each}
            </ul>
            {#if hasWebRTCAndIPv6Leak}
              <p class="mt-3 flex items-start gap-2 text-xs text-(--slate-400) leading-relaxed">
                <Icon name="circle-info" class="text-[12px] mt-0.5 shrink-0" style="color:var(--info)" />
                <span>{d.webrtcIpv6LinkHint}</span>
              </p>
            {/if}
            {#if dnsUnobserved}
              <p class="mt-3 flex items-start gap-2 text-xs text-(--slate-400) leading-relaxed">
                <Icon name="circle-info" class="text-[12px] mt-0.5 shrink-0" style="color:var(--unknown)" />
                <span>
                  {d.dnsUnobservedHint}<a
                    href={localePath('/dns-leak-test/', locale)}
                    onclick={() => trackEvent('tool-open', { from: 'home', to: 'dns', source: 'note' })}
                    class="text-(--radar-400)/95 hover:text-(--radar-400) hover:underline underline-offset-4 font-medium transition-colors"
                  >{d.dnsUnobservedLink}</a>{d.dnsUnobservedSuffix}
                </span>
              </p>
            {/if}
          </div>

          {#if hiddenFindingsCount > 0}
            <div class="mt-3.5">
              <button
                type="button"
                aria-expanded={findingsExpanded}
                onclick={() => (findingsExpanded = !findingsExpanded)}
                class="inline-flex items-center gap-1.5 text-xs font-medium text-(--slate-400) hover:text-(--slate-200) transition-colors cursor-pointer"
              >
                <span>
                  {findingsExpanded
                    ? d.showLessFindings(hiddenFindingsCount)
                    : d.showMoreFindings(hiddenFindingsCount)}
                </span>
                <Icon name="chevron-down" class="text-[10px] transition-transform {findingsExpanded ? 'rotate-180' : ''}" />
              </button>
            </div>
          {/if}
        {/if}
      </div>

      {#if diffView || onOpenFeedback}
        <div class="history-diff-bar">
          <div class="history-diff-text">
            {#if diffView}
              <span class="history-diff-label">
                <Icon name="arrow-right-arrow-left" class="text-[10px]" />
                <span>{h.comparedPrev}</span>
              </span>
              {#if diffView.kind === 'same'}
                <span class="text-(--slate-400)">{h.noChange}</span>
              {:else if diffView.kind === 'transition'}
                <span class="history-diff-flow">
                  {#if diffView.strike}
                    <s>{diffView.beforeText}</s>
                  {:else}
                    <span>{diffView.beforeText}</span>
                  {/if}
                  <Icon name="arrow-right" class="text-[10px]" />
                  <strong style="color:{diffView.afterColor}">{diffView.afterText}</strong>
                </span>
                {#if diffView.exitNote}
                  <span class="history-diff-meta">{diffView.exitNote}</span>
                {/if}
              {:else}
                <strong class="font-semibold" style="color:{diffView.color}">{diffView.text}</strong>
                {#if diffView.exitNote}
                  <span class="history-diff-meta">{diffView.exitNote}</span>
                {/if}
              {/if}
            {/if}
          </div>

          {#if onOpenFeedback}
            <div class="flex items-center shrink-0 ml-auto">
              <button
                type="button"
                onclick={onOpenFeedback}
                class="min-h-7 text-xs text-(--slate-400) hover:text-(--slate-200) hover:underline underline-offset-4 transition-colors cursor-pointer whitespace-nowrap"
              >{msg.home.feedback.trigger}</button>
            </div>
          {/if}

          {#if persistedLeakHint}
            <p class="basis-full flex items-start gap-2 mt-1 rounded-lg border border-amber-400/20 bg-amber-400/[0.06] px-2.5 py-2 text-xs text-(--slate-300) leading-relaxed">
              <Icon name="circle-info" class="text-[11px] mt-0.5 shrink-0" style="color:var(--warn)" />
              <span>
                {persistedLeakHint.text}
                {#if persistedLeakHint.guideHref && persistedLeakHint.guideLabel}
                  <a
                    href={persistedLeakHint.guideHref}
                    onclick={() => {
                      const guide = guideSlugFromHref(persistedLeakHint.guideHref!);
                      if (guide) {
                        trackEvent('guide-open', { from: 'home', guide, source: 'persisted-hint' });
                      }
                    }}
                    class="ml-1.5 font-medium text-(--radar-400) hover:underline underline-offset-4 transition-colors whitespace-nowrap"
                  >{persistedLeakHint.guideLabel}</a>
                {/if}
                {#if onCopySummary}
                  <span class="mx-1.5 text-(--slate-500)" aria-hidden="true">·</span>
                  <button
                    type="button"
                    onclick={onCopySummary}
                    class="font-medium text-(--slate-200) hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap cursor-pointer"
                  >{h.persistedLeakCopyCta}</button>
                {/if}
              </span>
            </p>
          {/if}
        </div>
      {/if}

      {#if partner}
        <div class="mt-5 pt-4 border-t border-slate-800 flex items-start gap-2.5">
          <span
            class="text-[10px] font-mono px-1.5 py-1 rounded shrink-0 flex items-center gap-1"
            style="color:#38bdf8; background:rgba(56, 189, 248, 0.12)"
          >
            <span class="w-[1.25em] text-center leading-none">✦</span>{partner.badge}
          </span>

          <div class="min-w-0 flex-1">
            <span class="text-sm text-(--slate-200) leading-snug block">
              {partner.title}
            </span>
            <div class="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-(--slate-500)">
              <a
                href={partner.url}
                target="_blank"
                rel="noopener sponsored"
                onclick={() => trackEvent('partner-click', { partner: partner.id, locale })}
                class="text-(--slate-300) hover:text-white underline decoration-slate-600 hover:decoration-slate-300 underline-offset-4 transition-colors"
              >
                {partner.cta}
              </a>
              {#if partner.code}
                <span class="text-(--slate-600)">·</span>
                <button
                  type="button"
                  onclick={() => {
                    trackEvent('partner-code-copy', { partner: partner.id, code: partner.code, locale });
                    onCopyPromo?.(partner.code);
                  }}
                  class="inline-flex items-center gap-1.5 text-(--slate-400) hover:text-(--slate-200) transition-colors cursor-pointer"
                  title={d.partnerCodeTitle}
                >
                  <span>{d.partnerCodeLabel}</span>
                  <code class="px-1.5 py-0.5 rounded bg-white/5 text-(--slate-300) font-mono text-[11px]">{partner.code}</code>
                  <Icon name="copy" class="text-[11px]" />
                </button>
              {/if}
            </div>
          </div>
        </div>
      {/if}
    </div>
  {:else}
    <div class="flex flex-col items-start justify-center flex-1 gap-2.5">
      <div class="text-lg font-semibold text-white" data-nosnippet>{msg.common.idle}</div>
      <p class="text-sm text-(--slate-400) leading-relaxed max-w-xl">
        {d.idleDesc}
      </p>
      {#if onStart}
        <div data-nosnippet>
          <button
            type="button"
            onclick={onStart}
            class="mt-1 text-sm px-4 py-2 rounded-lg transition-colors cursor-pointer"
            style="color:var(--radar-400); background:var(--sig-soft)"
          >{msg.common.startScan}</button>
        </div>
      {/if}
    </div>
  {/if}
</div>
