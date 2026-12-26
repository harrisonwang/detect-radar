<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { getLocaleConfig, getMessages, localePath, type Locale } from '../i18n';
  import * as api from '../lib/api';
  import { trackEvent } from '../lib/analytics';
  import { isAutomatedCrawler } from '../lib/crawler';
  import { canonicalIP } from '../lib/ip';
  import { maskIP } from '../lib/ipDisplay';
  import { ipPrivacy } from '../lib/ipPrivacy.svelte';
  import { formatSplitShareText } from '../lib/shareSummary';
  import { createCompareController } from '../lib/compareController.svelte';
  import { createShareController } from '../lib/shareController.svelte';
  import {
    buildSplitSnapshot,
    buildSplitView,
    clearSplitBaseline,
    computeSplitDiff,
    countryFlag,
    loadSplitBaseline,
    loadSplitLast,
    runSplitProbes,
    saveSplitBaseline,
    saveSplitLast,
    selectSplitExitsToResolve,
    selfExitFromIntel,
    type SelfExitInput,
    type SplitDrift,
    type SplitResults,
    type SplitSnapshot,
    type SplitStatus,
  } from '../lib/splitRoute';
  import { consumeQueryCompareCode } from '../lib/compareCommand';
  import type { SplitExitGeo } from '../lib/types';
  import Icon from './Icon.svelte';
  import AppHeader from './report/AppHeader.svelte';
  import ReportToast from './report/ReportToast.svelte';
  import ResultShareBar from './report/ResultShareBar.svelte';
  import ShareImageModal from './report/ShareImageModal.svelte';
  import SplitRouteStage from './report/SplitRouteStage.svelte';
  import TerminalCompareAnchor from './report/TerminalCompareAnchor.svelte';

  interface Props {
    locale?: Locale;
  }
  let { locale = 'zh-CN' }: Props = $props();

  let m = $derived(getMessages(locale));
  let s = $derived(m.split);
  let p = $derived(s.page);

  let ready = $state(false);
  let status = $state<SplitStatus>('idle');
  let probePhase = $state<'primary' | 'h3'>('primary');
  let results = $state<SplitResults>({});
  let selfExit = $state<SelfExitInput | null>(null);
  let resolvedExits = $state<Record<string, SplitExitGeo>>({});
  let resolvingGeo = $state(false);
  let finishedAt = $state<number | null>(null);
  let revealed = $derived(ipPrivacy.revealed);
  let runToken = 0;
  let earlyResolveTimer: number | null = null;

  let baseline = $state<SplitSnapshot | null>(null);
  let previousSnap = $state<SplitSnapshot | null>(null);
  let currentSnap = $state<SplitSnapshot | null>(null);

  let toast: ReturnType<typeof ReportToast> | undefined = $state();

  function showToast(msg: string, tone: 'ok' | 'error' = 'ok') {
    toast?.show(msg, tone);
  }

  const compare = createCompareController({
    page: 'split',
    defaultMode: 'ai',
    getLocale: () => locale,
    onFeedback: showToast,
  });

  const share = createShareController({
    page: 'split',
    getLocale: () => locale,
    onFeedback: showToast,
  });

  let completedTerminal = $derived(compare.completed?.terminal ?? null);
  let completedDiagnostics = $derived(
    compare.status === 'completed' && compare.session?.diagnostics ? compare.session.diagnostics : null,
  );

  let view = $derived(
    buildSplitView({
      results,
      selfExit,
      terminal: completedTerminal,
      resolvedExits,
      resolving: status === 'running' || resolvingGeo,
      locale,
    }),
  );

  let baselineDiff = $derived(
    status === 'done' && baseline && currentSnap ? computeSplitDiff(baseline, currentSnap, locale) : null,
  );

  let lastDiff = $derived(
    status === 'done' && previousSnap && currentSnap ? computeSplitDiff(previousSnap, currentSnap, locale) : null,
  );

  let driftMap = $derived.by(() => {
    const map = new Map<string, SplitDrift>();
    if (!baselineDiff) return map;
    for (const c of baselineDiff.changes) {
      map.set(c.key, c);
    }
    return map;
  });

  let reachableCount = $derived(view.groups.reduce((sum, g) => sum + g.leaves.filter((l) => l.kind !== 'terminal').length, 0));

  let headline = $derived.by(() => {
    if (status === 'running') return p.testingTitle(view.done, view.total);
    if (status === 'idle') return p.waitingTitle;
    if (view.exitCount === 0) return p.allFailedTitle;
    if (view.bypassCount > 0) return p.bypassExitsTitle(view.exitCount, view.bypassCount);
    if (view.exitCount === 1) return p.singleExitTitle;
    return p.splitExitsTitle(view.exitCount);
  });

  let subline = $derived.by(() => {
    if (status === 'idle') return p.waitingDesc;
    if (status === 'running' && probePhase === 'h3') return p.h3VerifyingPhase;
    if (status === 'done' && view.exitCount === 0) return p.allFailedDesc;
    return p.summaryCounts(reachableCount, view.total, view.failed.length);
  });

  let statusColor = $derived(
    status === 'running'
      ? 'var(--warn)'
      : status === 'idle' || view.exitCount === 0
        ? 'var(--unknown)'
        : view.bypassCount > 0
          ? 'var(--leak)'
          : baselineDiff && baselineDiff.changes.length > 0
            ? 'var(--warn)'
            : 'var(--sig)',
  );

  let statusSoft = $derived(
    status === 'running'
      ? 'var(--warn-soft)'
      : status === 'idle' || view.exitCount === 0
        ? 'var(--unknown-soft)'
        : view.bypassCount > 0
          ? 'var(--leak-soft)'
          : baselineDiff && baselineDiff.changes.length > 0
            ? 'var(--warn-soft)'
            : 'var(--sig-soft)',
  );

  function formatDriftShort(c: SplitDrift): string {
    const pf = countryFlag(c.prevCountry) || c.prevPlace || maskIP(c.prevIp);
    const cf = countryFlag(c.currCountry) || c.currPlace || maskIP(c.currIp);
    if (c.kind === 'failed') return `${c.label} ${pf}→${p.driftUnreachable}`;
    if (c.kind === 'recovered') return `${c.label} ${p.driftRecovered}(${cf})`;
    if (c.prevCountry && c.currCountry && c.prevCountry !== c.currCountry) {
      return `${c.label} ${countryFlag(c.prevCountry) || c.prevCountry}→${countryFlag(c.currCountry) || c.currCountry}`;
    }
    return `${c.label} ${maskIP(c.prevIp)}→${maskIP(c.currIp)}`;
  }

  function formatDiffSummary(diff: ReturnType<typeof computeSplitDiff>): string | null {
    if (!diff || diff.total === 0) return null;
    if (diff.changes.length === 0) return p.vsLastSame;
    const sep = getLocaleConfig(locale).locationSeparator;
    const shown = diff.changes.slice(0, 3).map(formatDriftShort).join(sep);
    const more = Math.max(0, diff.changes.length - 3);
    return p.vsLastChanges(shown, more, diff.changes.length);
  }

  let baselineSummary = $derived.by(() => {
    if (!baselineDiff || baselineDiff.total === 0) return null;
    if (baselineDiff.changes.length === 0) return p.baselineMatch(baselineDiff.total);
    return p.baselineDrift(baselineDiff.changes.length);
  });

  let lastDiffSummary = $derived(formatDiffSummary(lastDiff));

  async function handleCopyIP(ip: string) {
    try {
      await navigator.clipboard.writeText(ip);
      showToast(m.common.ipCopied);
    } catch {
      showToast(m.common.copyFailedShort, 'error');
    }
  }

  function handlePinBaseline() {
    if (!currentSnap) return;
    saveSplitBaseline(currentSnap);
    baseline = currentSnap;
    trackEvent('split-baseline-save', { page: 'split' });
    showToast(p.baselineSaved);
  }

  function handleClearBaseline() {
    clearSplitBaseline();
    baseline = null;
    trackEvent('split-baseline-clear', { page: 'split' });
    showToast(p.baselineCleared);
  }

  function clearEarlyResolveTimer() {
    if (earlyResolveTimer !== null) {
      window.clearTimeout(earlyResolveTimer);
      earlyResolveTimer = null;
    }
  }

  async function lookupSplitExitsWithRetry(ips: string[]): Promise<Record<string, SplitExitGeo> | null> {
    if (ips.length === 0) return null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const resp = await api.lookupSplitExits(ips, locale);
        return resp?.exits ?? null;
      } catch (err) {
        const isClientErr = err instanceof api.ApiError && err.status >= 400 && err.status < 500;
        if (isClientErr || attempt === 1) return null;
        await new Promise((r) => window.setTimeout(r, 400));
      }
    }
    return null;
  }

  async function run(mode: 'auto' | 'manual' | 'retest' = 'retest') {
    if (status === 'running') return;
    const token = ++runToken;
    clearEarlyResolveTimer();
    if (mode === 'retest') trackEvent('scan-retest', { page: 'split' });
    else if (mode === 'manual') trackEvent('scan-start', { page: 'split', trigger: mode });

    if (currentSnap) {
      previousSnap = currentSnap;
    }

    results = {};
    selfExit = null;
    resolvedExits = {};
    resolvingGeo = false;
    finishedAt = null;
    probePhase = 'primary';
    status = 'running';

    const MAX_GEO_PER_RUN = 8;
    const requestedIPs = new Set<string>();
    const pendingGeoPromises: Promise<void>[] = [];

    const dispatchGeoLookup = (ips: string[]) => {
      if (ips.length === 0) return;
      for (const ip of ips) requestedIPs.add(ip);
      resolvingGeo = true;
      const p = lookupSplitExitsWithRetry(ips).then((exits) => {
        if (token !== runToken || !exits) return;
        const normalized: Record<string, SplitExitGeo> = {};
        for (const [k, v] of Object.entries(exits)) {
          const canon = canonicalIP(v?.ip || k);
          if (canon) normalized[canon] = v;
        }
        resolvedExits = { ...resolvedExits, ...normalized };
      });
      pendingGeoPromises.push(p);
    };

    const scheduleEarlyDomesticResolve = () => {
      if (earlyResolveTimer !== null) return;
      earlyResolveTimer = window.setTimeout(() => {
        earlyResolveTimer = null;
        if (token !== runToken) return;
        const budget = MAX_GEO_PER_RUN - requestedIPs.size;
        if (budget <= 0) return;
        const unlabeledOnly: SplitResults = {};
        for (const [id, r] of Object.entries(results)) {
          if (r?.ok && r.ip && !r.country) {
            unlabeledOnly[id as keyof SplitResults] = r;
          }
        }
        const batch = selectSplitExitsToResolve(unlabeledOnly, selfExit?.ip, requestedIPs, budget);
        if (batch.length > 0) dispatchGeoLookup(batch);
      }, 180);
    };

    const tSelf = performance.now();
    const selfPromise = api
      .getBrowserExit(locale)
      .then((info) => {
        if (token !== runToken) return;
        const ms = Math.max(1, Math.round(performance.now() - tSelf));
        selfExit = selfExitFromIntel(info, locale, ms);
      })
      .catch(() => {
      });

    const probesPromise = runSplitProbes(
      (res) => {
        if (token !== runToken) return;
        results = { ...results, [res.id]: res };
        // Immediately queue incremental geo lookup for unlabeled domestic IPs (plainip / headip)
        if (res.ok && res.ip && !res.country && requestedIPs.size < MAX_GEO_PER_RUN) {
          const key = canonicalIP(res.ip);
          if (key && !requestedIPs.has(key)) {
            scheduleEarlyDomesticResolve();
          }
        }
      },
      (phase) => {
        if (token === runToken) probePhase = phase;
      },
    );

    await Promise.all([selfPromise, probesPromise]);
    clearEarlyResolveTimer();
    if (token !== runToken) return;

    const remainingBudget = MAX_GEO_PER_RUN - requestedIPs.size;
    if (remainingBudget > 0) {
      const remaining = selectSplitExitsToResolve(results, selfExit?.ip, requestedIPs, remainingBudget);
      if (remaining.length > 0) {
        dispatchGeoLookup(remaining);
      }
    }

    if (pendingGeoPromises.length > 0) {
      await Promise.all(pendingGeoPromises);
    }
    if (token !== runToken) return;

    resolvingGeo = false;
    const doneTime = Date.now();
    finishedAt = doneTime;
    status = 'done';

    const finalView = buildSplitView({
      results,
      selfExit,
      terminal: completedTerminal,
      resolvedExits,
      resolving: false,
      locale,
    });
    const snap = buildSplitSnapshot(finalView, doneTime);
    currentSnap = snap;
    saveSplitLast(snap);
  }

  async function handleCopyText(source: 'header' | 'bar' = 'header') {
    if (status !== 'done') return;
    const text = formatSplitShareText(
      {
        headline,
        view,
        baselineSummary,
        diffSummary: lastDiffSummary,
        terminalDiagnostics: completedDiagnostics,
      },
      locale,
    );
    await share.copy(text, { source });
  }

  async function handleScreenshot(source: 'header' | 'bar' = 'header') {
    if (status !== 'done' || !finishedAt) return;
    const time = finishedAt;
    await share.capture(
      async () => {
        const { renderSplitShareCard } = await import('../lib/shareCards/split');
        return renderSplitShareCard({
          time,
          headline,
          subline: baselineSummary ? `${subline} · ${baselineSummary}` : subline,
          view,
          hasDrift: Boolean(baselineDiff && baselineDiff.changes.length > 0),
          terminalDiagnostics: completedDiagnostics,
          locale,
        });
      },
      { prefix: 'detectradar-split', source },
    );
  }

  onMount(() => {
    baseline = loadSplitBaseline();
    previousSnap = loadSplitLast();
    ready = true;
    const handleVisibility = () => compare.onVisibilityChange();
    document.addEventListener('visibilitychange', handleVisibility);
    if (!isAutomatedCrawler()) {
      void run('auto');
      const queryCompareCode = consumeQueryCompareCode();
      if (queryCompareCode) {
        void compare.hydrate(queryCompareCode);
      }
    }
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  });

  onDestroy(() => {
    clearEarlyResolveTimer();
    compare.destroy();
    share.destroy();
  });
</script>

<svelte:window
  onkeydown={(e) => {
    if (
      (e.key === 'r' || e.key === 'R') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.isComposing &&
      status !== 'running' &&
      compare.status !== 'waiting' &&
      share.preview === null &&
      !document.querySelector('[aria-modal="true"]') &&
      !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)
    ) {
      e.preventDefault();
      void run('retest');
    }
  }}
/>

<AppHeader
  page="split"
  {locale}
  onCopyText={handleCopyText}
  onScreenshot={handleScreenshot}
  onRescan={() => run('retest')}
  isScanning={!ready || status === 'running'}
  ready={status === 'done'}
/>

<main class="report-main flex-1 min-w-0">
  <header class="mb-6">
    <h1 class="report-title"><span class="text-radar">{s.titleAccent}</span>{s.titleRest}</h1>
  </header>

  <section class="glass-card split-card" aria-label={p.resultAria} data-nosnippet>
    <div
      class="split-diagnosis"
      style:--verdict-color={statusColor}
      style:--verdict-soft={statusSoft}
    >
      <div class="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div class="min-w-0 flex-1">
          <p class="split-card-label">{status === 'running' ? m.common.scanning : m.common.thisScan}</p>
          <p class="split-headline">
            <span class="dot" class:loading-dot={status === 'running'} aria-hidden="true"></span>
            <span>{headline}</span>
          </p>
          <div class="split-subline flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <span>{subline}</span>
            {#if baselineSummary}
              <span
                class="inline-flex items-center px-2 py-0.5 rounded font-medium text-xs"
                style:color={baselineDiff && baselineDiff.changes.length > 0 ? 'var(--warn)' : 'var(--sig)'}
                style:background={baselineDiff && baselineDiff.changes.length > 0 ? 'var(--warn-soft)' : 'var(--sig-soft)'}
              >{baselineSummary}</span>
            {/if}
          </div>
          {#if status === 'done' && view.bypassCount > 0}
            <div class="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-(--slate-300)">
              <span>{p.h3FixLead}</span>
              <a
                href={localePath('/guides/multiple-exit-ips-split-routing/', locale)}
                onclick={() => trackEvent('guide-open', { from: 'split', guide: 'multiple-exit-ips-split-routing', source: 'verdict' })}
                class="font-medium text-(--radar-400) hover:underline underline-offset-4 whitespace-nowrap"
              >{p.splitGuideLink}</a>
              <span class="text-(--slate-600)" aria-hidden="true">·</span>
              <a
                href={localePath('/webrtc-leak-test/', locale)}
                onclick={() => trackEvent('tool-open', { from: 'split', to: 'webrtc', source: 'verdict' })}
                class="inline-flex items-center gap-0.5 text-(--slate-300) hover:text-(--radar-400) transition-colors whitespace-nowrap"
              >
                <span>{p.webrtcToolLink}</span>
                <Icon name="chevron-right" class="text-[9px]" />
              </a>
            </div>
          {/if}
          {#if status === 'done' && lastDiffSummary}
            <p class="split-diff-line flex flex-wrap items-center gap-1.5">
              <Icon name="arrow-right-arrow-left" class="text-[11px] text-(--slate-500)" />
              <span class="text-(--slate-400)">{p.vsLastLabel}</span>
              <span
                class="font-medium"
                style:color={lastDiff && lastDiff.changes.length > 0 ? 'var(--warn)' : 'var(--slate-200)'}
              >{lastDiffSummary}</span>
            </p>
          {/if}
        </div>

        <div class="flex flex-wrap items-center gap-2 shrink-0">
          {#if status === 'done' && currentSnap}
            {#if baseline}
              {#if view.exitCount > 0}
                <button type="button" class="tc-charm" title={p.baselineTooltip} onclick={handlePinBaseline}>
                  <Icon name="bookmark" class="text-[11px] text-(--radar-400)" />
                  <span>{p.updateBaseline}</span>
                </button>
              {/if}
              <button type="button" class="tc-subtle-btn" onclick={handleClearBaseline}>
                <span>{p.clearBaseline}</span>
              </button>
            {:else if view.exitCount > 0}
              <button type="button" class="tc-charm" title={p.baselineTooltip} onclick={handlePinBaseline}>
                <Icon name="bookmark-regular" class="text-[11px] text-(--slate-400)" />
                <span>{p.pinBaseline}</span>
              </button>
            {/if}
            <button
              type="button"
              class="tc-charm"
              disabled={status !== 'done'}
              onclick={() => run('retest')}
              title={m.nav.rescan}
            >
              <Icon name="rotate-right" class="text-[11px] text-(--slate-400)" />
              <span>{m.common.rescan}</span>
            </button>
          {/if}
          <div class="{compare.status === 'idle' ? 'hidden sm:flex' : 'flex'} items-center gap-2 shrink-0">
            <TerminalCompareAnchor
              {locale}
              status={compare.status === 'completed' && !completedTerminal ? 'idle' : compare.status}
              command={compare.command}
              autoCopied={compare.autoCopied}
              copiedFeedback={compare.copiedFeedback}
              remainingSec={compare.remainingSec}
              cmdOS={compare.cmdOS}
              cmdMode={compare.cmdMode}
              scriptSourceUrl={compare.scriptSourceUrl}
              completedLabel={s.terminalLeaf}
              onStart={() => compare.start()}
              onClose={() => compare.reset()}
              onCopyCommand={() => compare.copyCommand()}
              onChangeOS={(os) => void compare.changeOS(os)}
              onChangeMode={(mode) => void compare.changeMode(mode)}
            />
          </div>
        </div>
      </div>
    </div>

    <div class="progress-track" class:is-active={status === 'running'} role="progressbar" aria-hidden={status !== 'running'} aria-label={p.progressAria}>
      <span></span>
    </div>

    <div class="p-5 sm:p-6">
      {#if status === 'idle'}
        <div class="py-8 flex flex-col items-start gap-3">
          <p class="text-sm text-(--slate-400) max-w-xl leading-relaxed">{p.waitingDesc}</p>
          <button
            type="button"
            onclick={() => run('manual')}
            class="text-sm px-4 py-2 rounded-lg transition-colors cursor-pointer"
            style="color:var(--radar-400); background:var(--sig-soft)"
          >{m.common.startScan}</button>
        </div>
      {:else}
        <SplitRouteStage
          {locale}
          {status}
          {view}
          hasTerminal={Boolean(completedTerminal)}
          terminalDiagnostics={completedDiagnostics}
          {revealed}
          drifts={driftMap}
          onCopyIP={handleCopyIP}
          onUpgradeAI={() => void compare.startWithMode('ai')}
        />
      {/if}
    </div>

    {#if status === 'done' && view.exitCount > 0}
      <div class="result-share-strip">
        <ResultShareBar
          {locale}
          capturing={share.capturing}
          onSaveImage={() => handleScreenshot('bar')}
          onCopyText={() => handleCopyText('bar')}
        />
      </div>
    {/if}
  </section>

  <aside class="glass-card split-info-card mt-4" aria-labelledby="split-info-title">
    <p class="split-info-heading" id="split-info-title">
      <Icon name="circle-info" />
      <span>{m.common.howItWorks}</span>
    </p>
    <ul class="split-rule-note">
      <li>{p.rules[0]}</li>
      <li>{p.rules[1]}</li>
      <li>
        {p.rules[2]}<a href={localePath('/about/', locale)} class="text-(--radar-400) underline underline-offset-4">{m.common.fullCriteriaLink}</a>{getLocaleConfig(locale).listSeparator}<a href={localePath('/guides/multiple-exit-ips-split-routing/', locale)} onclick={() => trackEvent('guide-open', { from: 'split', guide: 'multiple-exit-ips-split-routing', source: 'methodology' })} class="text-(--radar-400) underline underline-offset-4">{p.splitGuideLink}</a>{getLocaleConfig(locale).listSeparator}<a href={localePath('/guides/ai-terminal-exit-mismatch/', locale)} onclick={() => trackEvent('guide-open', { from: 'split', guide: 'ai-terminal-exit-mismatch', source: 'methodology' })} class="text-(--radar-400) underline underline-offset-4">{p.aiGuideLink}</a>{m.common.andJoin}<a href={localePath('/privacy/', locale)} class="text-(--radar-400) underline underline-offset-4">{p.privacyLink}</a>
      </li>
    </ul>
  </aside>
</main>

<ReportToast bind:this={toast} />

<ShareImageModal
  {locale}
  preview={share.preview}
  onClose={() => share.closePreview()}
  onFeedback={showToast}
/>

<style>
  .split-info-card {
    border-radius: 0.875rem;
    padding: 1.125rem 1.25rem;
  }
  .split-info-heading {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    color: var(--slate-400);
    font-size: 0.8125rem;
    font-weight: 500;
  }
  .split-info-heading :global(.dr-icon) {
    font-size: 0.75rem;
  }
  .split-rule-note {
    margin-top: 0.7rem;
    color: var(--slate-300);
    font-size: 0.875rem;
    line-height: 1.65;
    list-style: disc;
    padding-inline-start: 1rem;
  }
  .split-rule-note li + li {
    margin-top: 0.375rem;
  }
  .progress-track {
    height: 2px;
    overflow: hidden;
    background: rgba(255, 255, 255, 0.04);
    opacity: 0;
    transition: opacity 0.15s ease;
  }
  .progress-track.is-active {
    opacity: 1;
  }
  .progress-track > span {
    display: block;
    width: 34%;
    height: 100%;
    background: linear-gradient(90deg, transparent, var(--radar-400), transparent);
  }
  .progress-track.is-active > span {
    animation: split-sweep 1.25s cubic-bezier(0.4, 0, 0.2, 1) infinite;
  }
  @keyframes split-sweep {
    from { transform: translateX(-110%); }
    to { transform: translateX(320%); }
  }
  @media (prefers-reduced-motion: reduce) {
    .progress-track > span {
      width: 100%;
      animation: none;
      opacity: 0.45;
    }
  }
</style>
