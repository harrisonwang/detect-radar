<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { getMessages, localePath, type Locale } from '../i18n';
  import * as api from '../lib/api';
  import { trackEvent } from '../lib/analytics';
  import { isAutomatedCrawler } from '../lib/crawler';
  import { canonicalIP } from '../lib/ip';
  import { maskIP } from '../lib/ipDisplay';
  import { copyShareText, formatSplitShareText } from '../lib/shareSummary';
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
    selfExitFromIntel,
    type SelfExitInput,
    type SplitDrift,
    type SplitResults,
    type SplitSnapshot,
    type SplitStatus,
  } from '../lib/splitRoute';
  import { deliverShareImage, type ShareImagePreview } from '../lib/shareImage';
  import { renderSplitShareCard } from '../lib/toolShareCard';
  import { buildCompareCommand, consumeQueryCompareCode, getProbeScriptUrl } from '../lib/compareCommand';
  import type { CompareCmdMode, CompareSession, CompareUIStatus, SplitExitGeo } from '../lib/types';
  import Icon from './Icon.svelte';
  import AppHeader from './report/AppHeader.svelte';
  import ReportToast from './report/ReportToast.svelte';
  import ResultShareBar from './report/ResultShareBar.svelte';
  import ShareImageModal from './report/ShareImageModal.svelte';
  import SplitRouteStage from './report/SplitRouteStage.svelte';

  interface Props {
    locale?: Locale;
  }
  let { locale = 'zh-CN' }: Props = $props();

  let m = $derived(getMessages(locale));
  let s = $derived(m.split);
  let p = $derived(s.page);
  let tcCopy = $derived(m.home.identity.terminalCompare);

  let ready = $state(false);
  let status = $state<SplitStatus>('idle');
  let results = $state<SplitResults>({});
  let selfExit = $state<SelfExitInput | null>(null);
  let resolvedExits = $state<Record<string, SplitExitGeo>>({});
  let finishedAt = $state<number | null>(null);
  let revealed = $state(true);
  let capturing = $state(false);
  let sharePreview = $state.raw<ShareImagePreview | null>(null);
  let runToken = 0;

  let baseline = $state<SplitSnapshot | null>(null);
  let previousSnap = $state<SplitSnapshot | null>(null);
  let currentSnap = $state<SplitSnapshot | null>(null);

  let toast: ReturnType<typeof ReportToast> | undefined = $state();

  // Terminal compare state
  const detectDefaultCmdOS = (): 'unix' | 'windows' => {
    if (typeof navigator === 'undefined') return 'unix';
    return /Windows/i.test(navigator.userAgent || '') ? 'windows' : 'unix';
  };
  let compareStatus = $state<CompareUIStatus>('idle');
  let compareSession = $state<CompareSession | null>(null);
  let compareUrl = $state('');
  let compareCmdOS = $state<'unix' | 'windows'>(detectDefaultCmdOS());
  let compareCmdMode = $state<CompareCmdMode>('basic');
  let compareAutoCopied = $state(false);
  let compareRemainingSec = $state(0);
  let cmdPopoverOpen = $state(false);
  let compareAnchorEl = $state<HTMLDivElement | null>(null);
  let compareExpiresAtMs = 0;
  let comparePollTimer: number | null = null;
  let compareTickTimer: number | null = null;
  let compareToken = 0;

  let completedTerminal = $derived(
    compareStatus === 'completed' && compareSession?.terminal && compareSession.comparison
      ? compareSession.terminal
      : null,
  );
  let completedDiagnostics = $derived(
    compareStatus === 'completed' && compareSession?.diagnostics ? compareSession.diagnostics : null,
  );

  let displayCommand = $derived(
    compareUrl ? buildCompareCommand(compareUrl, compareCmdOS, compareCmdMode) : '',
  );
  let scriptSourceUrl = $derived(
    compareUrl ? getProbeScriptUrl(compareUrl, compareCmdOS) : '',
  );

  let view = $derived(
    buildSplitView({
      results,
      selfExit,
      terminal: completedTerminal,
      resolvedExits,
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
    if (view.exitCount === 1) return p.singleExitTitle;
    return p.splitExitsTitle(view.exitCount);
  });

  let subline = $derived.by(() => {
    if (status === 'idle') return p.waitingDesc;
    if (status === 'done' && view.exitCount === 0) return p.allFailedDesc;
    return p.summaryCounts(reachableCount, view.total, view.failed.length);
  });

  let statusColor = $derived(
    status === 'running'
      ? 'var(--warn)'
      : status === 'idle' || view.exitCount === 0
        ? 'var(--unknown)'
        : baselineDiff && baselineDiff.changes.length > 0
          ? 'var(--warn)'
          : 'var(--sig)',
  );

  let statusSoft = $derived(
    status === 'running'
      ? 'var(--warn-soft)'
      : status === 'idle' || view.exitCount === 0
        ? 'var(--unknown-soft)'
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
    const sep = locale === 'en' ? ', ' : ' · ';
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

  function showToast(msg: string, tone: 'ok' | 'error' = 'ok') {
    toast?.show(msg, tone);
  }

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

  function resolveCompareUrl(created: { code: string; url: string }): string {
    return typeof window !== 'undefined' && !api.API_BASE.startsWith('http')
      ? `${window.location.origin}/c/${created.code}`
      : created.url;
  }

  function stopCompareTimers() {
    if (comparePollTimer !== null) {
      window.clearTimeout(comparePollTimer);
      comparePollTimer = null;
    }
    if (compareTickTimer !== null) {
      window.clearInterval(compareTickTimer);
      compareTickTimer = null;
    }
  }

  function resetCompareState() {
    compareToken++;
    stopCompareTimers();
    compareStatus = 'idle';
    compareSession = null;
    compareUrl = '';
    compareAutoCopied = false;
    compareExpiresAtMs = 0;
    compareRemainingSec = 0;
    cmdPopoverOpen = false;
  }

  function scheduleComparePoll(code: string, token: number) {
    if (comparePollTimer !== null) window.clearTimeout(comparePollTimer);
    comparePollTimer = window.setTimeout(async () => {
      if (token !== compareToken || compareStatus !== 'waiting') return;
      if (compareExpiresAtMs > 0 && Date.now() >= compareExpiresAtMs) {
        stopCompareTimers();
        compareStatus = 'expired';
        compareRemainingSec = 0;
        return;
      }
      if (document.hidden) {
        scheduleComparePoll(code, token);
        return;
      }
      try {
        const next = await api.getCompareSession(code, locale);
        if (token !== compareToken) return;
        compareSession = next;
        if (next.status === 'completed' && next.terminal && next.comparison) {
          stopCompareTimers();
          compareStatus = 'completed';
          cmdPopoverOpen = false;
          trackEvent('terminal-compare-completed', { page: 'split', state: next.comparison.state });
          return;
        }
        scheduleComparePoll(code, token);
      } catch (err) {
        if (token !== compareToken) return;
        if (err instanceof api.ApiError && err.status === 404) {
          stopCompareTimers();
          compareStatus = 'expired';
          compareRemainingSec = 0;
          return;
        }
        scheduleComparePoll(code, token);
      }
    }, 2500);
  }

  async function copyRawText(text: string): Promise<boolean> {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  async function startCompare() {
    const token = ++compareToken;
    stopCompareTimers();
    compareStatus = 'creating';
    compareSession = null;
    compareUrl = '';
    compareAutoCopied = false;

    const createPromise = api.createCompareSession(undefined, locale);
    let copiedViaItem = false;
    let clipboardWritePromise: Promise<boolean> | null = null;

    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      const cmdBlobPromise = createPromise.then((created) => {
        const cmd = buildCompareCommand(resolveCompareUrl(created), compareCmdOS, compareCmdMode);
        return new Blob([cmd], { type: 'text/plain' });
      });
      clipboardWritePromise = navigator.clipboard
        .write([new ClipboardItem({ 'text/plain': cmdBlobPromise })])
        .then(() => true)
        .catch(() => false);
    }

    try {
      const created = await createPromise;
      if (token !== compareToken) return;
      const url = resolveCompareUrl(created);

      if (clipboardWritePromise) {
        copiedViaItem = await clipboardWritePromise;
      }
      if (!copiedViaItem) {
        copiedViaItem = await copyRawText(buildCompareCommand(url, compareCmdOS, compareCmdMode));
      }
      if (token !== compareToken) return;

      compareSession = created;
      compareUrl = url;
      compareAutoCopied = copiedViaItem;
      compareExpiresAtMs = Date.now() + Math.max(1, created.ttl_seconds) * 1000;
      compareRemainingSec = Math.max(0, created.ttl_seconds);
      compareStatus = 'waiting';
      cmdPopoverOpen = true;
      trackEvent('terminal-compare-start', { page: 'split' });

      compareTickTimer = window.setInterval(() => {
        if (token !== compareToken || compareStatus !== 'waiting') {
          stopCompareTimers();
          return;
        }
        const left = Math.max(0, Math.ceil((compareExpiresAtMs - Date.now()) / 1000));
        compareRemainingSec = left;
        if (left <= 0) {
          stopCompareTimers();
          compareStatus = 'expired';
        }
      }, 1000);

      scheduleComparePoll(created.code, token);
    } catch (err) {
      if (token !== compareToken) return;
      compareStatus = 'error';
      const msg =
        err instanceof api.ApiError && err.status === 429
          ? tcCopy.limited
          : tcCopy.failed;
      showToast(msg, 'error');
    }
  }

  async function handleCopyCompareCommand() {
    if (!compareUrl) return;
    const ok = await copyRawText(buildCompareCommand(compareUrl, compareCmdOS, compareCmdMode));
    compareAutoCopied = ok;
    showToast(ok ? tcCopy.commandCopied : m.common.copyFailedShort, ok ? 'ok' : 'error');
  }

  async function handleChangeCompareOS(next: 'unix' | 'windows') {
    if (compareCmdOS === next) return;
    compareCmdOS = next;
    if (compareUrl) {
      const ok = await copyRawText(buildCompareCommand(compareUrl, next, compareCmdMode));
      compareAutoCopied = ok;
      if (ok) showToast(tcCopy.commandCopied);
    }
  }

  async function handleChangeCompareMode(next: CompareCmdMode) {
    if (compareCmdMode === next) return;
    compareCmdMode = next;
    if (compareUrl) {
      const ok = await copyRawText(buildCompareCommand(compareUrl, compareCmdOS, next));
      compareAutoCopied = ok;
      if (ok) showToast(tcCopy.commandCopied);
    }
  }

  async function hydrateQueryCompare(code: string) {
    const token = ++compareToken;
    try {
      const sess = await api.getCompareSession(code, locale);
      if (token !== compareToken) return;
      compareSession = sess;
      compareUrl = resolveCompareUrl({ code: sess.code, url: `${window.location.origin}/c/${sess.code}` });
      if (sess.status === 'completed' && sess.terminal && sess.comparison) {
        compareStatus = 'completed';
      } else {
        compareExpiresAtMs = Date.now() + Math.max(1, sess.ttl_seconds) * 1000;
        compareRemainingSec = Math.max(0, sess.ttl_seconds);
        compareStatus = 'waiting';
        stopCompareTimers();
        compareTickTimer = window.setInterval(() => {
          if (token !== compareToken || compareStatus !== 'waiting') {
            stopCompareTimers();
            return;
          }
          const left = Math.max(0, Math.ceil((compareExpiresAtMs - Date.now()) / 1000));
          compareRemainingSec = left;
          if (left <= 0) {
            stopCompareTimers();
            compareStatus = 'expired';
          }
        }, 1000);
        scheduleComparePoll(sess.code, token);
      }
    } catch {
    }
  }

  function formatCountdown(sec: number): string {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${mins}:${rem.toString().padStart(2, '0')}`;
  }

  async function run(mode: 'auto' | 'manual' | 'retest' = 'retest') {
    if (status === 'running') return;
    const token = ++runToken;
    if (mode === 'retest') trackEvent('scan-retest', { page: 'split' });
    else trackEvent('scan-start', { page: 'split', trigger: mode });

    if (currentSnap) {
      previousSnap = currentSnap;
    }

    results = {};
    selfExit = null;
    resolvedExits = {};
    finishedAt = null;
    status = 'running';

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

    const probesPromise = runSplitProbes((res) => {
      if (token !== runToken) return;
      results = { ...results, [res.id]: res };
    });

    await Promise.all([selfPromise, probesPromise]);
    if (token !== runToken) return;

    const selfKey = canonicalIP(selfExit?.ip);
    const distinctOtherIPs: string[] = [];
    const seen = new Set<string>();
    for (const r of Object.values(results)) {
      if (!r?.ok || !r.ip) continue;
      const key = canonicalIP(r.ip);
      if (!key || key === selfKey || seen.has(key)) continue;
      seen.add(key);
      distinctOtherIPs.push(key);
      if (distinctOtherIPs.length >= 8) break;
    }
    if (distinctOtherIPs.length > 0) {
      const geoResp = await api.lookupSplitExits(distinctOtherIPs, locale).catch(() => null);
      if (token !== runToken) return;
      if (geoResp?.exits) {
        resolvedExits = geoResp.exits;
      }
    }

    const doneTime = Date.now();
    finishedAt = doneTime;
    status = 'done';

    const finalView = buildSplitView({
      results,
      selfExit,
      terminal: completedTerminal,
      resolvedExits,
      locale,
    });
    const snap = buildSplitSnapshot(finalView, doneTime);
    currentSnap = snap;
    saveSplitLast(snap);
  }

  async function handleCopyText(source: 'header' | 'bar' = 'header') {
    if (status !== 'done') return;
    trackEvent('share-copy-text', { page: 'split', source });
    const text = formatSplitShareText(
      {
        headline,
        view,
        baselineSummary,
        diffSummary: lastDiffSummary,
      },
      locale,
    );
    showToast(await copyShareText(text, locale));
  }

  async function handleScreenshot(source: 'header' | 'bar' = 'header') {
    if (status !== 'done' || capturing || !finishedAt) return;
    capturing = true;
    try {
      const blob = await renderSplitShareCard({
        time: finishedAt,
        headline,
        subline: baselineSummary ? `${subline} · ${baselineSummary}` : subline,
        view,
        hasDrift: Boolean(baselineDiff && baselineDiff.changes.length > 0),
        locale,
      });
      const res = await deliverShareImage(blob, 'detectradar-split', 'split', locale, source);
      if (res.mode === 'modal') sharePreview = res.preview;
      else showToast(res.message);
    } catch (err) {
      showToast(m.common.imageFailed((err as Error).message), 'error');
    } finally {
      capturing = false;
    }
  }

  onMount(() => {
    baseline = loadSplitBaseline();
    previousSnap = loadSplitLast();
    ready = true;
    if (isAutomatedCrawler()) return;
    void run('auto');
    const queryCompareCode = consumeQueryCompareCode();
    if (queryCompareCode) {
      void hydrateQueryCompare(queryCompareCode);
    }
  });

  onDestroy(() => {
    stopCompareTimers();
  });
</script>

<svelte:window
  onclick={(e) => {
    const target = e.target as Node;
    if (cmdPopoverOpen && compareAnchorEl && !compareAnchorEl.contains(target)) {
      cmdPopoverOpen = false;
    }
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape' && cmdPopoverOpen) {
      cmdPopoverOpen = false;
      return;
    }
    if (
      (e.key === 'r' || e.key === 'R') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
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
  <header class="mb-6 flex flex-wrap items-center justify-between gap-3">
    <h1 class="report-title"><span class="text-radar">{s.titleAccent}</span>{s.titleRest}</h1>

    {#if status === 'done' && currentSnap}
      <div class="flex flex-wrap items-center gap-2 shrink-0" data-nosnippet>
        {#if baseline}
          <button type="button" class="tc-charm" onclick={handlePinBaseline}>
            <Icon name="bookmark" class="text-[11px] text-(--radar-400)" />
            <span>{p.updateBaseline}</span>
          </button>
          <button type="button" class="tc-subtle-btn" onclick={handleClearBaseline}>
            <span>{p.clearBaseline}</span>
          </button>
        {:else}
          <button type="button" class="tc-charm" onclick={handlePinBaseline}>
            <Icon name="bookmark-regular" class="text-[11px] text-(--slate-400)" />
            <span>{p.pinBaseline}</span>
          </button>
        {/if}
      </div>
    {/if}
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
          <!-- Terminal compare control -->
          <div class="tc-anchor" bind:this={compareAnchorEl}>
            {#if compareStatus === 'creating'}
              <div class="tc-charm is-listening" role="status" aria-live="polite">
                <span class="tc-sonar-dot" aria-hidden="true"></span>
                <span>{tcCopy.creating}</span>
              </div>
            {:else if compareStatus === 'waiting'}
              <div class="tc-listening-group" role="status" aria-live="polite">
                <button
                  type="button"
                  class="tc-listening-trigger"
                  aria-expanded={cmdPopoverOpen}
                  onclick={(e) => {
                    e.stopPropagation();
                    cmdPopoverOpen = !cmdPopoverOpen;
                  }}
                >
                  <span class="tc-sonar-dot" aria-hidden="true"></span>
                  <span class="hidden sm:inline">
                    {compareAutoCopied ? tcCopy.listeningCopied : tcCopy.listeningManual}
                  </span>
                  <span class="sm:hidden">
                    {compareAutoCopied ? tcCopy.listeningCopiedCompact : tcCopy.listeningManualCompact}
                  </span>
                  {#if compareRemainingSec > 0}
                    <span class="font-mono tnum text-[11px] text-(--slate-400)">{formatCountdown(compareRemainingSec)}</span>
                  {/if}
                  <Icon
                    name="chevron-down"
                    class="text-[9px] text-(--slate-500) transition-transform {cmdPopoverOpen ? 'rotate-180' : ''}"
                  />
                </button>
                <button
                  type="button"
                  class="tc-listening-close"
                  aria-label={tcCopy.close}
                  onclick={resetCompareState}
                >
                  <Icon name="xmark" class="text-[11px]" />
                </button>
              </div>
            {:else if compareStatus === 'completed' && completedTerminal}
              <div class="tc-listening-group">
                <span class="tc-listening-trigger cursor-default">
                  <span class="tc-charm-prompt" aria-hidden="true">&gt;_</span>
                  <span>{s.terminalLeaf}</span>
                </span>
                <button
                  type="button"
                  class="tc-listening-close"
                  aria-label={tcCopy.close}
                  onclick={resetCompareState}
                >
                  <Icon name="xmark" class="text-[11px]" />
                </button>
              </div>
            {:else}
              <button
                type="button"
                class="tc-charm"
                title={tcCopy.triggerTooltip}
                onclick={startCompare}
              >
                <span class="tc-charm-prompt" aria-hidden="true">&gt;_</span>
                <span class="hidden sm:inline">{tcCopy.trigger}</span>
                <span class="sm:hidden">{tcCopy.triggerCompact}</span>
              </button>
            {/if}

            {#if compareStatus === 'waiting' && cmdPopoverOpen && displayCommand}
              <div class="tc-cmd-popover" role="dialog" aria-label={tcCopy.trigger}>
                <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div
                    class="inline-flex items-center gap-0.5 rounded-md border border-white/10 bg-slate-950/80 p-0.5 shrink-0"
                    role="group"
                    aria-label={tcCopy.modeSwitchAria}
                  >
                    {#each ([['basic', tcCopy.modeBasic], ['ai', tcCopy.modeAI]] as const) as [key, label]}
                      <button
                        type="button"
                        onclick={(e) => {
                          e.stopPropagation();
                          void handleChangeCompareMode(key);
                        }}
                        class="px-2 py-0.5 rounded text-[10px] font-medium transition-colors cursor-pointer {compareCmdMode === key
                          ? 'bg-slate-800 text-white'
                          : 'text-(--slate-500) hover:text-slate-200'}"
                      >{label}</button>
                    {/each}
                  </div>
                  <div
                    class="inline-flex items-center gap-0.5 rounded-md border border-white/10 bg-slate-950/80 p-0.5 shrink-0"
                    role="group"
                    aria-label={tcCopy.osSwitchAria}
                  >
                    {#each ([['unix', tcCopy.osUnix], ['windows', tcCopy.osWindows]] as const) as [key, label]}
                      <button
                        type="button"
                        onclick={(e) => {
                          e.stopPropagation();
                          void handleChangeCompareOS(key);
                        }}
                        class="px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors cursor-pointer {compareCmdOS === key
                          ? 'bg-slate-800 text-white'
                          : 'text-(--slate-500) hover:text-slate-200'}"
                      >{label}</button>
                    {/each}
                  </div>
                </div>
                <button
                  type="button"
                  class="tc-popover-cmd"
                  onclick={handleCopyCompareCommand}
                  title={tcCopy.copyCommand}
                >
                  <code>{displayCommand}</code>
                  <span class="tc-popover-copy">
                    <Icon name={compareAutoCopied ? 'check' : 'copy'} class="text-[10px]" />
                    <span>{compareAutoCopied ? tcCopy.copiedShort : tcCopy.copyCommand}</span>
                  </span>
                </button>
                <div class="tc-popover-foot">
                  <span>{compareAutoCopied ? tcCopy.popoverHintCopied : tcCopy.popoverHintManual}</span>
                  {#if compareCmdMode === 'ai' && scriptSourceUrl}
                    <a
                      href={scriptSourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      class="tc-popover-link"
                    >
                      <span>{tcCopy.viewScript}</span>
                      <Icon name="arrow-up-right-from-square" class="text-[9px]" />
                    </a>
                  {/if}
                </div>
              </div>
            {/if}
          </div>

          <!-- Mask / Reveal IPs -->
          <button
            type="button"
            class="tc-charm"
            onclick={() => {
              revealed = !revealed;
            }}
          >
            <Icon name={revealed ? 'eye-slash' : 'eye'} class="text-[11px] text-(--slate-400)" />
            <span>{revealed ? p.hideIP : p.showIP}</span>
          </button>
        </div>
      </div>
    </div>

    {#if status === 'running'}
      <div class="progress-track" role="progressbar" aria-label={p.progressAria}>
        <span></span>
      </div>
    {/if}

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
        />
      {/if}
    </div>

    {#if status === 'done'}
      <div class="result-share-strip">
        <ResultShareBar
          {locale}
          {capturing}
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
        {p.rules[2]}<a href={localePath('/about/', locale)} class="text-(--radar-400) underline underline-offset-4">{m.common.fullCriteriaLink}</a>{locale === 'en' ? ', ' : '、'}<a href={localePath('/guides/multiple-exit-ips-split-routing/', locale)} class="text-(--radar-400) underline underline-offset-4">{locale === 'en' ? 'split routing guide' : '分流排查指南'}</a>{locale === 'en' ? ', ' : '、'}<a href={localePath('/guides/ai-terminal-exit-mismatch/', locale)} class="text-(--radar-400) underline underline-offset-4">{locale === 'en' ? 'Claude Code / CLI proxy guide' : 'AI 终端代理排查'}</a>{locale === 'en' ? ' & ' : ' 与 '}<a href={localePath('/privacy/', locale)} class="text-(--radar-400) underline underline-offset-4">{p.privacyLink}</a>
      </li>
    </ul>
  </aside>
</main>

<ReportToast bind:this={toast} />

<ShareImageModal
  {locale}
  preview={sharePreview}
  onClose={() => (sharePreview = null)}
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
  }
  .progress-track > span {
    display: block;
    width: 34%;
    height: 100%;
    background: linear-gradient(90deg, transparent, var(--radar-400), transparent);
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
