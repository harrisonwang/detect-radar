<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { getMessages, joinList, localePath, type Locale } from '../../i18n';
  import { guideSlugFromHref, specialistToolFromHref, trackEvent } from '../../lib/analytics';
  import { displayIPsInText } from '../../lib/ipDisplay';
  import { findingAnchorId, scrollToAndFlash } from '../../lib/radarLinks';
  import type { Finding, ReportModel } from '../../lib/report';
  import { stateSoft, stateVar } from '../../lib/report';
  import type { ScanDiff } from '../../lib/scanHistory';
  import {
    buildCleanCheckRows,
    buildDiffView,
    buildPersistedLeakHint,
    buildSeverityMeta,
    GUIDE_LINKS,
    resolvePartnerOffer,
    SPECIALIST_TOOL_LINKS,
  } from '../../features/home';
  import Icon from '../Icon.svelte';
  import DiagnosisFooter from './DiagnosisFooter.svelte';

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
    onStart?: () => void;
    onRescan?: () => void;
    highlightFindingIds?: readonly string[];
    onFindingHover?: (findingId: string | null) => void;
    locateRequest?: { findingId: string; nonce: number } | null;
  }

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
    onStart,
    onRescan,
    highlightFindingIds = [],
    onFindingHover,
    locateRequest = null,
  }: Props = $props();

  let hydrated = $state(false);
  onMount(() => { hydrated = true; });

  let msg = $derived(getMessages(locale));
  let d = $derived(msg.home.diagnosis);
  let diffView = $derived(buildDiffView(scanDiff, report, locale));
  let sevMap = $derived(buildSeverityMeta(locale));
  let partner = $derived(resolvePartnerOffer(report, locale));
  let persistedLeakHint = $derived(buildPersistedLeakHint(scanDiff, report, locale));
  let cleanCheckRows = $derived(buildCleanCheckRows(report, locale));

  const DEFAULT_FINDINGS_COUNT = 3;
  let findingsExpanded = $state(false);
  $effect(() => {
    void report?.meta.scanId;
    void report?.scenario;
    findingsExpanded = false;
  });
  let visibleFindings = $derived(
    report ? (findingsExpanded ? report.findings : report.findings.slice(0, DEFAULT_FINDINGS_COUNT)) : [],
  );
  let hiddenFindingsCount = $derived(report ? Math.max(0, report.findings.length - DEFAULT_FINDINGS_COUNT) : 0);

  let handledLocateNonce = 0;
  $effect(() => {
    const req = locateRequest;
    if (!req || !report || req.nonce === handledLocateNonce) return;
    handledLocateNonce = req.nonce;
    const idx = report.findings.findIndex((f) => f.id === req.findingId);
    if (idx < 0) return;
    if (idx >= DEFAULT_FINDINGS_COUNT) findingsExpanded = true;
    void tick().then(() => scrollToAndFlash(document.getElementById(findingAnchorId(req.findingId))));
  });

  let hasWebRTCAndIPv6Leak = $derived(
    Boolean(report && report.findings.some((f) => f.id === 'webrtc-leak') && report.findings.some((f) => f.id === 'ipv6-leak')),
  );
  let dnsUnobserved = $derived(
    Boolean(
      report && !dnsPending && !isScanning &&
      report.radarSummary.grade.blips.some((b) => b.id === 'dns' && b.ring === 'outer_unknown'),
    ),
  );
</script>

{#snippet findingItem(f: Finding)}
  {@const m = sevMap[f.severity]}
  {@const toolBase = SPECIALIST_TOOL_LINKS[f.id]}
  {@const toolHref = toolBase ? localePath(toolBase, locale) : undefined}
  {@const guideEntry = GUIDE_LINKS[f.id]}
  {@const guideHref = guideEntry ? `${localePath(guideEntry.path, locale)}${f.guideHash ? f.guideHash : ''}` : undefined}
  {@const guideLabel = guideEntry && guideEntry.kind === 'fix' ? d.fixGuideAction : d.learnMoreAction}
  <li
    id={findingAnchorId(f.id)}
    class="finding-item flex items-start gap-2.5 min-w-0"
    class:is-linked={highlightFindingIds.includes(f.id)}
    onpointerenter={(e) => { if (e.pointerType === 'mouse') onFindingHover?.(f.id); }}
    onpointerleave={(e) => { if (e.pointerType === 'mouse') onFindingHover?.(null); }}
  >
    <span class="sev-badge text-[10px] font-mono font-medium px-1.5 py-0.5 rounded-md shrink-0 inline-flex items-center gap-1" style:--sev-color={m.color} style:--sev-dot={m.dot} style:--sev-soft={m.soft} style:--sev-border={m.border}>
      <Icon name={m.icon} class="sev-badge-icon" /><span>{m.label}</span>
    </span>
    <div class="min-w-0 flex-1">
      <span class="text-sm font-medium text-(--text-strong) leading-snug wrap-anywhere block">{f.title}</span>
      {#if f.fact}
        <span class="text-xs text-(--text-muted) block mt-0.5 leading-relaxed wrap-anywhere">{displayIPsInText(f.fact, revealed)}</span>
      {/if}
      {#if toolHref || guideHref}
        <div class="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
          {#if guideHref}
            <a
              href={guideHref}
              onclick={() => {
                const guide = guideSlugFromHref(guideHref);
                if (guide) trackEvent('guide-open', { from: 'home', guide, source: 'finding' });
              }}
              class="py-0.5 text-(--link) hover:text-(--link-hover) hover:underline underline-offset-4 transition-colors font-medium"
            >{guideLabel}</a>
          {/if}
          {#if toolHref && guideHref}<span class="text-(--text-faint)" aria-hidden="true">·</span>{/if}
          {#if toolHref}
            <a
              href={toolHref}
              onclick={() => {
                const to = specialistToolFromHref(toolHref);
                if (to) trackEvent('tool-open', { from: 'home', to, source: 'finding' });
              }}
              class="group py-0.5 inline-flex items-center gap-1 text-(--text-muted) hover:text-(--link-hover) transition-colors"
            >
              <span>{d.specialistAction}</span>
              <Icon name="chevron-right" class="text-[9px] text-(--text-dim) group-hover:text-(--link-hover) transition-transform group-hover:translate-x-0.5" />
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
        <p class="inline-flex items-center gap-2 text-xs font-mono text-(--text-muted)" data-nosnippet>
          <Icon name="spinner" class="text-[11px] text-(--accent) motion-safe:animate-spin" />
          <span>{scanStageLabel}</span>
        </p>
      {/if}
      <div class="h-6 w-2/5 bg-(--bg-hover) rounded animate-pulse"></div>
      <div class="h-4 w-4/5 bg-(--bg-hover) rounded animate-pulse"></div>
      <div class="h-4 w-3/5 bg-(--bg-hover-subtle) rounded animate-pulse mt-6"></div>
    </div>
  {:else if isScanning && report && dnsPending && !retesting}
    {@const phase1Findings = report.findings.filter((f) => f.severity !== 'info' && f.id !== 'dns-leak')}
    <div class="flex flex-col flex-1" data-nosnippet>
      <div class="flex items-start gap-3">
        <Icon name="spinner" class="mt-1.5 text-sm text-(--accent) motion-safe:animate-spin shrink-0" />
        <div class="min-w-0">
          <p class="text-lg sm:text-xl font-bold text-(--text-strong) leading-snug">{d.phase1PendingTitle}</p>
          <p class="text-xs sm:text-sm text-(--text-muted) mt-1 leading-relaxed max-w-xl">{d.phase1PendingSub}</p>
        </div>
      </div>

      <div class="mt-4 pt-4 border-t border-(--border-subtle) flex-1 flex flex-col justify-between gap-3">
        {#if phase1Findings.length > 0}
          <div>
            <div class="flex items-center justify-between mb-2.5">
              <span class="text-xs font-mono text-(--text-muted) tracking-wider">{d.findingsLabel}</span>
              <span class="text-xs font-mono text-(--text-muted) tnum">{phase1Findings.length}</span>
            </div>
            <ul class="space-y-2.5">
              {#each phase1Findings.slice(0, DEFAULT_FINDINGS_COUNT) as f}{@render findingItem(f)}{/each}
            </ul>
          </div>
        {:else}
          <ul class="space-y-2.5 text-sm text-(--text-secondary)">
            <li class="flex items-center gap-2.5"><Icon name="circle-check" class="text-[14px] shrink-0" style="color:var(--sig)" /><span>{d.cleanChecks.reputation}</span></li>
            <li class="flex items-center gap-2.5"><Icon name="spinner" class="text-[13px] shrink-0 text-(--accent) motion-safe:animate-spin" /><span class="text-(--text-muted)">{d.phase1DnsChecking}</span></li>
          </ul>
        {/if}

        {#if phase1Findings.length > 0}
          <p class="flex items-center gap-2 text-xs font-mono text-(--text-muted)">
            <Icon name="spinner" class="text-[11px] text-(--accent) motion-safe:animate-spin shrink-0" />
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
            <p class="text-lg sm:text-xl md:text-2xl font-bold text-(--text-strong) leading-snug min-w-0 break-words [hyphens:auto]" lang={locale}>
              {activeFindings.length === 0 && summary.verdictState === 'coherent' ? d.noIssues : summary.headline}
            </p>
          </div>
          {#if onRescan}
            <button
              type="button" onclick={onRescan} disabled={isScanning || retesting}
              class="btn-ghost shrink-0"
              title={msg.nav.rescan}
            >
              <Icon name="rotate-right" class={`text-[11px]${isScanning || retesting ? ' motion-safe:animate-spin' : ''}`} />
              <span>{msg.common.rescan}</span>
            </button>
          {/if}
        </div>
        <p class="text-sm text-(--text-muted) mt-1.5 pl-[22px] leading-relaxed max-w-xl">{summary.sub}</p>
      </div>

      <div class="mt-5 pt-4 border-t border-(--border-subtle) flex-1 flex flex-col justify-between">
        {#if activeFindings.length === 0 && summary.verdictState === 'coherent'}
          <ul class="space-y-3 text-sm text-(--text-secondary)">
            {#each cleanCheckRows as row}
              <li class="flex items-center gap-2.5"><Icon name={row.icon} class="text-[14px] shrink-0" style="color:{row.color}" /><span>{row.text}</span></li>
            {/each}
          </ul>
        {:else if report.findings.length === 0}
          {@const unmeasuredNames = summary.grade.blips.filter((b) => b.ring === 'outer_unknown' && (!dnsUnobserved || b.id !== 'dns')).map((b) => b.label)}
          <ul class="space-y-3.5 text-sm text-(--text-secondary)">
            {#if unmeasuredNames.length > 0}
              <li class="flex items-center gap-2.5"><Icon name="circle-info" class="text-[14px] shrink-0" style="color:var(--unknown)" /><span>{d.cleanChecks.unmeasuredItems(joinList(unmeasuredNames, locale))}</span></li>
            {/if}
            {#if dnsUnobserved}
              <li class="flex items-start gap-2.5">
                <Icon name="circle-info" class="text-[14px] mt-0.5 shrink-0" style="color:var(--unknown)" />
                <span>{d.dnsUnobservedHint}<a href={localePath('/dns-leak-test/', locale)} onclick={() => trackEvent('tool-open', { from: 'home', to: 'dns', source: 'note' })} class="text-(--link) hover:text-(--link-hover) underline decoration-(--link-underline) hover:decoration-(--link-hover) underline-offset-4 font-medium transition-colors">{d.dnsUnobservedLink}</a>{d.dnsUnobservedSuffix}</span>
              </li>
            {/if}
            <li class="flex items-center gap-2.5"><Icon name="circle-check" class="text-[14px] shrink-0" style="color:var(--sig)" /><span>{d.cleanChecks.unmeasuredRest}</span></li>
          </ul>
        {:else}
          <div>
            <div class="flex items-center justify-between mb-3">
              <span class="text-xs font-mono text-(--text-muted) tracking-wider">{d.findingsLabel}</span>
              <span class="text-xs font-mono text-(--text-muted) tnum">{report.findings.length}</span>
            </div>
            <ul class="space-y-2.5">
              {#each visibleFindings as f}{@render findingItem(f)}{/each}
            </ul>
            {#if hasWebRTCAndIPv6Leak}
              <p class="mt-3 flex items-start gap-2 text-xs text-(--text-muted) leading-relaxed">
                <Icon name="circle-info" class="text-[12px] mt-0.5 shrink-0" style="color:var(--info)" />
                <span>{d.webrtcIpv6LinkHint}</span>
              </p>
            {/if}
            {#if dnsUnobserved}
              <p class="mt-3 flex items-start gap-2 text-xs text-(--text-muted) leading-relaxed">
                <Icon name="circle-info" class="text-[12px] mt-0.5 shrink-0" style="color:var(--unknown)" />
                <span>{d.dnsUnobservedHint}<a href={localePath('/dns-leak-test/', locale)} onclick={() => trackEvent('tool-open', { from: 'home', to: 'dns', source: 'note' })} class="text-(--link) hover:text-(--link-hover) underline decoration-(--link-underline) hover:decoration-(--link-hover) underline-offset-4 font-medium transition-colors">{d.dnsUnobservedLink}</a>{d.dnsUnobservedSuffix}</span>
              </p>
            {/if}
          </div>
          {#if hiddenFindingsCount > 0}
            <div class="mt-3.5">
              <button
                type="button" aria-expanded={findingsExpanded}
                onclick={() => (findingsExpanded = !findingsExpanded)}
                class="inline-flex items-center gap-1.5 text-xs font-medium text-(--text-muted) hover:text-(--text-primary) transition-colors cursor-pointer"
              >
                <span>{findingsExpanded ? d.showLessFindings(hiddenFindingsCount) : d.showMoreFindings(hiddenFindingsCount)}</span>
                <Icon name="chevron-down" class="text-[10px] transition-transform {findingsExpanded ? 'rotate-180' : ''}" />
              </button>
            </div>
          {/if}
        {/if}
      </div>

      <DiagnosisFooter {locale} {diffView} {persistedLeakHint} {partner} {onOpenFeedback} {onCopyPromo} {onCopySummary} />
    </div>
  {:else}
    <div class="flex flex-col items-start justify-center flex-1 gap-2.5">
      <div class="text-lg font-semibold text-(--text-strong)" data-nosnippet>{msg.common.idle}</div>
      <p class="text-sm text-(--text-muted) leading-relaxed max-w-xl">{d.idleDesc}</p>
      {#if onStart}
        <div data-nosnippet>
          <button type="button" onclick={onStart} class="btn-accent-soft mt-1">{msg.common.startScan}</button>
        </div>
      {/if}
    </div>
  {/if}
</div>
