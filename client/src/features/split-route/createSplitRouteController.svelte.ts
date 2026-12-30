import { getLocaleConfig, getMessages, type Locale } from '../../i18n';
import * as api from '../../lib/api';
import { trackEvent } from '../../lib/analytics';
import { consumeQueryCompareCode } from '../../lib/compareCommand';
import { createCompareController } from '../../lib/compareController.svelte';
import { isAutomatedCrawler } from '../../lib/crawler';
import { canonicalIP } from '../../lib/ip';
import { maskIP } from '../../lib/ipDisplay';
import { ipPrivacy } from '../../lib/ipPrivacy.svelte';
import { createShareController, type ShareCopySource, type ShareLayout } from '../../lib/shareController.svelte';
import { isMobileOrInAppBrowser } from '../../lib/shareImage';
import { formatSplitShareText } from '../../lib/shareSummary';
import {
  buildSplitSnapshot,
  buildSplitView,
  computeSplitDiff,
  countryFlag,
  loadSplitLast,
  runSplitProbes,
  saveSplitLast,
  selectSplitExitsToResolve,
  selfExitFromIntel,
  type SelfExitInput,
  type SplitDrift,
  type SplitResults,
  type SplitSnapshot,
  type SplitStatus,
} from '../../lib/splitRoute';
import type { SplitExitGeo } from '../../lib/types';

async function lookupSplitExitsWithRetry(ips: string[], locale: Locale): Promise<Record<string, SplitExitGeo> | null> {
  if (ips.length === 0) return null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await api.lookupSplitExits(ips, locale);
      return resp && resp.exits ? resp.exits : null;
    } catch (err) {
      const isClientErr = err instanceof api.ApiError && err.status >= 400 && err.status < 500;
      if (isClientErr || attempt === 1) return null;
      await new Promise((r) => window.setTimeout(r, 400));
    }
  }
  return null;
}

export function createSplitRouteController(opts: {
  getLocale: () => Locale;
  onFeedback: (msg: string, tone?: 'ok' | 'error') => void;
}) {
  let ready = $state(false);
  let status = $state<SplitStatus>('idle');
  let probePhase = $state<'primary' | 'h3'>('primary');
  let results = $state<SplitResults>({});
  let selfExit = $state<SelfExitInput | null>(null);
  let resolvedExits = $state<Record<string, SplitExitGeo>>({});
  let resolvingGeo = $state(false);
  let finishedAt = $state<number | null>(null);
  let previousSnap = $state<SplitSnapshot | null>(null);
  let currentSnap = $state<SplitSnapshot | null>(null);
  let runToken = 0;
  let earlyResolveTimer: number | null = null;

  const compare = createCompareController({
    page: 'split',
    defaultMode: 'ai',
    getLocale: opts.getLocale,
    onFeedback: opts.onFeedback,
  });

  const share = createShareController({
    page: 'split',
    getLocale: opts.getLocale,
    onFeedback: opts.onFeedback,
  });

  let m = $derived(getMessages(opts.getLocale()));
  let p = $derived(m.split.page);
  let revealed = $derived(ipPrivacy.revealed);
  let completedTerminal = $derived(compare.completed && compare.completed.terminal ? compare.completed.terminal : null);
  let completedDiagnostics = $derived(
    compare.status === 'completed' && compare.session && compare.session.diagnostics ? compare.session.diagnostics : null,
  );

  let view = $derived(
    buildSplitView({
      results,
      selfExit,
      terminal: completedTerminal,
      resolvedExits,
      resolving: status === 'running' || resolvingGeo,
      locale: opts.getLocale(),
    }),
  );

  let lastDiff = $derived(
    status === 'done' && previousSnap && currentSnap ? computeSplitDiff(previousSnap, currentSnap, opts.getLocale()) : null,
  );

  let driftMap = $derived.by(() => {
    const map = new Map<string, SplitDrift>();
    if (!lastDiff) return map;
    for (const c of lastDiff.changes) map.set(c.key, c);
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
    status === 'running' ? 'var(--warn)'
      : status === 'idle' || view.exitCount === 0 ? 'var(--unknown)'
      : view.bypassCount > 0 ? 'var(--leak)' : 'var(--sig)',
  );

  let statusSoft = $derived(
    status === 'running' ? 'var(--warn-soft)'
      : status === 'idle' || view.exitCount === 0 ? 'var(--unknown-soft)'
      : view.bypassCount > 0 ? 'var(--leak-soft)' : 'var(--sig-soft)',
  );

  let lastDiffSummary = $derived.by(() => {
    if (!lastDiff || lastDiff.total === 0) return null;
    if (lastDiff.changes.length === 0) return p.vsLastSame;
    const sep = getLocaleConfig(opts.getLocale()).locationSeparator;
    const shown = lastDiff.changes.slice(0, 3).map((c) => {
      const pf = countryFlag(c.prevCountry) || c.prevPlace || maskIP(c.prevIp);
      const cf = countryFlag(c.currCountry) || c.currPlace || maskIP(c.currIp);
      if (c.kind === 'failed') return `${c.label} ${pf}→${p.driftUnreachable}`;
      if (c.kind === 'recovered') return `${c.label} ${p.driftRecovered}(${cf})`;
      if (c.prevCountry && c.currCountry && c.prevCountry !== c.currCountry) {
        return `${c.label} ${countryFlag(c.prevCountry) || c.prevCountry}→${countryFlag(c.currCountry) || c.currCountry}`;
      }
      return `${c.label} ${maskIP(c.prevIp)}→${maskIP(c.currIp)}`;
    }).join(sep);
    return p.vsLastChanges(shown, Math.max(0, lastDiff.changes.length - 3), lastDiff.changes.length);
  });

  function clearEarlyResolveTimer() {
    if (earlyResolveTimer !== null) {
      window.clearTimeout(earlyResolveTimer);
      earlyResolveTimer = null;
    }
  }

  async function handleCopyIP(ip: string) {
    try {
      await navigator.clipboard.writeText(ip);
      opts.onFeedback(m.common.ipCopied);
    } catch {
      opts.onFeedback(m.common.copyFailedShort, 'error');
    }
  }

  async function run(mode: 'auto' | 'manual' | 'retest' = 'retest') {
    if (status === 'running') return;
    const token = ++runToken;
    clearEarlyResolveTimer();
    if (mode === 'retest') trackEvent('scan-retest', { page: 'split' });
    else if (mode === 'manual') trackEvent('scan-start', { page: 'split', trigger: mode });
    if (currentSnap) previousSnap = currentSnap;

    results = {};
    selfExit = null;
    resolvedExits = {};
    resolvingGeo = false;
    finishedAt = null;
    probePhase = 'primary';
    status = 'running';

    const locale = opts.getLocale();
    const MAX_GEO_PER_RUN = 8;
    const requestedIPs = new Set<string>();
    const pendingGeoPromises: Promise<void>[] = [];

    const dispatchGeoLookup = (ips: string[]) => {
      if (ips.length === 0) return;
      for (const ip of ips) requestedIPs.add(ip);
      resolvingGeo = true;
      pendingGeoPromises.push(lookupSplitExitsWithRetry(ips, locale).then((exits) => {
        if (token !== runToken || !exits) return;
        const normalized: Record<string, SplitExitGeo> = {};
        for (const [k, v] of Object.entries(exits)) {
          const canon = canonicalIP((v && v.ip) || k);
          if (canon) normalized[canon] = v;
        }
        resolvedExits = { ...resolvedExits, ...normalized };
      }));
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
          if (r && r.ok && r.ip && !r.country) unlabeledOnly[id as keyof SplitResults] = r;
        }
        const batch = selectSplitExitsToResolve(unlabeledOnly, selfExit ? selfExit.ip : null, requestedIPs, budget);
        if (batch.length > 0) dispatchGeoLookup(batch);
      }, 180);
    };

    const tSelf = performance.now();
    const selfPromise = api.getBrowserExit(locale).then((info): SelfExitInput | null => {
      if (token !== runToken) return null;
      const next = selfExitFromIntel(info, locale, Math.max(1, Math.round(performance.now() - tSelf)));
      selfExit = next;
      return next;
    }).catch(() => null);

    const probesPromise = runSplitProbes(
      (res) => {
        if (token !== runToken) return;
        results = { ...results, [res.id]: res };
        if (res.ok && res.ip && !res.country && requestedIPs.size < MAX_GEO_PER_RUN) {
          const key = canonicalIP(res.ip);
          if (key && !requestedIPs.has(key)) scheduleEarlyDomesticResolve();
        }
      },
      (phase) => { if (token === runToken) probePhase = phase; },
    );

    const [resolvedSelf] = await Promise.all([selfPromise, probesPromise]);
    clearEarlyResolveTimer();
    if (token !== runToken) return;

    const remainingBudget = MAX_GEO_PER_RUN - requestedIPs.size;
    if (remainingBudget > 0) {
      const remaining = selectSplitExitsToResolve(results, resolvedSelf ? resolvedSelf.ip : null, requestedIPs, remainingBudget);
      if (remaining.length > 0) dispatchGeoLookup(remaining);
    }
    if (pendingGeoPromises.length > 0) await Promise.all(pendingGeoPromises);
    if (token !== runToken) return;

    resolvingGeo = false;
    const doneTime = Date.now();
    finishedAt = doneTime;
    status = 'done';

    const finalView = buildSplitView({ results, selfExit, terminal: completedTerminal, resolvedExits, resolving: false, locale });
    const snap = buildSplitSnapshot(finalView, doneTime);
    currentSnap = snap;
    saveSplitLast(snap);
  }

  async function handleCopyText(source: ShareCopySource = 'header') {
    if (status !== 'done') return;
    const text = formatSplitShareText({ headline, view, diffSummary: lastDiffSummary, terminalDiagnostics: completedDiagnostics }, opts.getLocale());
    await share.copy(text, { source });
  }

  async function renderSplitCard(time: number, layout: ShareLayout): Promise<Blob> {
    const { renderSplitShareCard } = await import('../../lib/shareCards/split');
    const hasDrift = Boolean(lastDiff && lastDiff.changes.length > 0);
    return renderSplitShareCard({
      time,
      headline,
      subline: hasDrift && lastDiffSummary ? `${subline} · ${p.vsLastLabel} ${lastDiffSummary}` : subline,
      view,
      hasDrift,
      terminalDiagnostics: completedDiagnostics,
      layout,
      locale: opts.getLocale(),
    });
  }

  async function handleScreenshot(source: 'header' | 'bar' = 'header') {
    if (status !== 'done' || !finishedAt) return;
    const time = finishedAt;
    const layout: ShareLayout = isMobileOrInAppBrowser() ? 'portrait' : 'landscape';
    await share.capture(() => renderSplitCard(time, layout), {
      prefix: layout === 'portrait' ? 'detectradar-split-card' : 'detectradar-split',
      source,
      layout,
    });
  }

  async function handleSwitchShareLayout(nextLayout: ShareLayout) {
    if (!finishedAt) return;
    const time = finishedAt;
    await share.switchLayout(
      nextLayout,
      (layout) => renderSplitCard(time, layout),
      (layout) => (layout === 'portrait' ? 'detectradar-split-card' : 'detectradar-split'),
    );
  }

  function mount() {
    previousSnap = loadSplitLast();
    ready = true;
    const handleVisibility = () => compare.onVisibilityChange();
    document.addEventListener('visibilitychange', handleVisibility);
    if (!isAutomatedCrawler()) {
      void run('auto');
      const queryCompareCode = consumeQueryCompareCode();
      if (queryCompareCode) void compare.hydrate(queryCompareCode);
    }
    return () => { document.removeEventListener('visibilitychange', handleVisibility); };
  }

  function destroy() {
    clearEarlyResolveTimer();
    compare.destroy();
    share.destroy();
  }

  return {
    compare,
    share,
    get ready() { return ready; },
    get status() { return status; },
    get view() { return view; },
    get revealed() { return revealed; },
    get completedTerminal() { return completedTerminal; },
    get completedDiagnostics() { return completedDiagnostics; },
    get lastDiff() { return lastDiff; },
    get lastDiffSummary() { return lastDiffSummary; },
    get driftMap() { return driftMap; },
    get currentSnap() { return currentSnap; },
    get headline() { return headline; },
    get subline() { return subline; },
    get statusColor() { return statusColor; },
    get statusSoft() { return statusSoft; },
    handleCopyIP,
    run,
    handleCopyText,
    handleScreenshot,
    handleSwitchShareLayout,
    mount,
    destroy,
  };
}
