<script lang="ts">
  import { onMount } from 'svelte';

  import Icon from './Icon.svelte';
  import AppHeader from './report/AppHeader.svelte';
  import RadarCard from './report/RadarCard.svelte';
  import DiagnosisCard from './report/DiagnosisCard.svelte';
  import IdentityCard from './report/IdentityCard.svelte';
  import HistoryDrawer from './report/HistoryDrawer.svelte';
  import ReportToast from './report/ReportToast.svelte';
  import ReadoutCard from './report/ReadoutCard.svelte';
  import FeedbackCard from './report/FeedbackCard.svelte';
  import ResultShareBar from './report/ResultShareBar.svelte';
  import ShareImageModal from './report/ShareImageModal.svelte';

  import { getMessages, isChineseLocale, localePath, type Locale } from '../i18n';
  import { collectDNSLeak } from '../lib/collectors/leaks';
  import * as api from '../lib/api';
  import { trackEvent } from '../lib/analytics';
  import { isAutomatedCrawler } from '../lib/crawler';
  import { detectInAppWebview } from '../lib/inAppWebview';
  import { consumeQueryCompareCode } from '../lib/compareCommand';
  import { ipPrivacy } from '../lib/ipPrivacy.svelte';
  import { createCompareController } from '../lib/compareController.svelte';
  import { buildReport, type ReportModel } from '../lib/report';
  import { gradeHex } from '../lib/radarProjection';
  import {
    BLIP_FINDINGS,
    QUADRANT_SECTION_ID,
    blipIdsForFinding,
    scrollToAndFlash,
  } from '../lib/radarLinks';
  import type { RadarQuadrantId } from '../lib/radarSolver';
  import {
    ALL_DIMENSIONS,
    buildScanRequest,
    collectScanSignals,
    createEmptyIdentity,
    friendlyScanError,
    STAGE_ORDER,
    type DimensionKey,
    type ScanSignals,
    type ScanStage,
  } from '../lib/scanOrchestrator';
  import { createShareController } from '../lib/shareController.svelte';
  import {
    buildSnapshot,
    clearScanHistory,
    computeScanDiff,
    loadBaselineId,
    loadScanHistory,
    removeScanSnapshot,
    saveBaselineId,
    snapshotBlips,
    snapshotGrade,
    updateScanLabel,
    upsertScanSnapshot,
    type ScanSnapshot,
  } from '../lib/scanHistory';
  import type { ShareCardLayout } from '../lib/shareCards/home';
  import { isMobileOrInAppBrowser } from '../lib/shareImage';
  import {
    formatHomeForumBBCode,
    formatHomeForumMarkdown,
    formatHomeShareText,
  } from '../lib/shareSummary';
  import type { DNSLeakTestResponse, RadarChannelKey, ScanResponse, ScanScenario } from '../lib/types';

  interface Props {
    locale?: Locale;
  }
  let { locale = 'zh-CN' }: Props = $props();

  let m = $derived(getMessages(locale));
  let emptyIdentity = $derived(createEmptyIdentity(locale));

  const SCENARIO_KEY = 'detectradar:scenario';
  const SCAN_COUNT_KEY = 'detectradar:home_scan_count';
  const MACOS_HINT_DISMISSED_KEY = 'detectradar:macos_hint_dismissed';

  let report = $state<ReportModel | null>(null);
  let scenario = $state<ScanScenario>('strict');
  let isScanning = $state(true);
  let retesting = $state(false);
  let scanError = $state<string | null>(null);
  let dnsPending = $state(true);
  let ipRevealed = $derived(ipPrivacy.revealed);
  let isMacDesktop = $state(false);
  let inAppWebview = $state<string | null>(null);
  let homeScanCount = $state(0);
  let macosHintDismissed = $state(true);
  let showMacosRepeatHint = $derived(isMacDesktop && !macosHintDismissed && homeScanCount >= 3);
  let scanStage = $state<ScanStage>('identity');
  let completedStages = $state<ScanStage[]>([]);
  let revealedKeys = $state<DimensionKey[]>([]);
  let revealTimers: number[] = [];
  let lastSignals: ScanSignals | null = null;
  let lastScanResp: ScanResponse | null = null;
  let scanHistory = $state<ScanSnapshot[]>([]);
  let baselineId = $state<string | null>(null);
  let historyOpen = $state(false);
  let toast: ReturnType<typeof ReportToast> | undefined = $state();

  function showToast(message: string, tone: 'ok' | 'error' = 'ok') {
    toast?.show(message, tone);
  }

  const compare = createCompareController({
    page: 'home',
    getLocale: () => locale,
    onFeedback: showToast,
  });

  const share = createShareController({
    page: 'home',
    getLocale: () => locale,
    onFeedback: showToast,
    onBeforeCapture: () => toast?.dismiss(),
    trackProgress: true,
  });

  type DevDemoModule = typeof import('../lib/devDemo');
  let devDemoMod = $state.raw<DevDemoModule | null>(null);
  let devDemoId = $state<string | null>(null);
  let prevDevDemoId = $state<string | null>(null);
  let devDockOpen = $state(false);
  let devComparePreview = $state(false);
  let devDemoTimers: number[] = [];
  let lastScanTrigger = $state<'auto' | 'manual' | 'retest'>('auto');
  let scanStartedAt = $state(Date.now());
  const RECENT_RETEST_WINDOW_MS = 60 * 60 * 1000;

  function clearDevDemoTimers() {
    devDemoTimers.forEach((t) => window.clearTimeout(t));
    devDemoTimers = [];
  }

  function syncDevDemoUrl(id: string | null) {
    if (!import.meta.env.DEV || typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (id) url.searchParams.set('demo', id);
      else url.searchParams.delete('demo');
      window.history.replaceState(null, '', url);
    } catch {
    }
  }

  async function applyDevDemo(id: string | null, animate = false) {
    if (!import.meta.env.DEV) return;
    clearDevDemoTimers();
    revealTimers.forEach((timer) => window.clearTimeout(timer));
    revealTimers = [];

    if (!id) {
      devDemoId = null;
      syncDevDemoUrl(null);
      void runScan('retest');
      return;
    }

    const mod = devDemoMod ?? (await import('../lib/devDemo'));
    devDemoMod = mod;
    if (devDemoId && devDemoId !== id) {
      prevDevDemoId = devDemoId;
    }
    devDemoId = id;
    syncDevDemoUrl(id);
    compare.reset();
    scanError = null;

    const built = buildReport(
      mod.buildDevDemoScan(id, scenario, locale),
      mod.buildDevDemoCollectors(id),
      locale,
    );

    if (!animate) {
      report = built;
      isScanning = false;
      dnsPending = false;
      completedStages = [...STAGE_ORDER];
      revealedKeys = ['identity', 'consistency', 'environment', 'leak'];
      scanStage = 'complete';
      return;
    }

    report = built;
    isScanning = true;
    dnsPending = true;
    completedStages = [];
    revealedKeys = [];
    scanStage = 'identity';

    const sched = (ms: number, fn: () => void) => {
      devDemoTimers.push(window.setTimeout(fn, ms));
    };
    sched(380, () => {
      completedStages = ['identity'];
      revealedKeys = ['identity'];
      scanStage = 'consistency';
    });
    sched(820, () => {
      completedStages = ['identity', 'consistency', 'environment'];
      revealedKeys = ['identity', 'consistency', 'environment'];
      scanStage = 'leak';
    });
    sched(3400, () => {
      dnsPending = false;
      completedStages = [...STAGE_ORDER];
      revealedKeys = ['identity', 'consistency', 'environment', 'leak'];
      scanStage = 'complete';
      isScanning = false;
    });
  }

  async function previewDevPoster() {
    if (!import.meta.env.DEV || !report) return;
    const currentReport = report;
    await share.openPreview(
      async () => {
        const { renderShareCard } = await import('../lib/shareCards/home');
        return renderShareCard(currentReport, {
          locale,
          terminalCompare: compare.completed,
          layout: 'portrait',
        });
      },
      { prefix: 'detectradar-card', layout: 'portrait' },
    );
  }

  let currentSnapshot = $derived(report && !isScanning ? buildSnapshot(report) : null);
  let devPrevSnap = $derived.by((): ScanSnapshot | null => {
    if (!import.meta.env.DEV || !devComparePreview || !devDemoMod || !report) return null;
    const activeCount = report.findings.filter((f) => f.severity !== 'info').length;
    const fallbackPrevId = activeCount === 0 ? 'd-worst' : 'ss-clean';
    const prevPresetId =
      prevDevDemoId && prevDevDemoId !== devDemoId ? prevDevDemoId : fallbackPrevId;
    const prevReport = buildReport(
      devDemoMod.buildDevDemoScan(prevPresetId, scenario, locale),
      devDemoMod.buildDevDemoCollectors(prevPresetId),
      locale,
    );
    const prevSnap = buildSnapshot(prevReport);
    return prevSnap ? { ...prevSnap, id: `${prevSnap.id}-prev`, ts: Date.now() - 180_000 } : null;
  });
  let effectiveHistory = $derived.by((): ScanSnapshot[] => {
    if (devPrevSnap && currentSnapshot) {
      return [currentSnapshot, devPrevSnap];
    }
    return scanHistory;
  });
  let scanDiff = $derived(computeScanDiff(currentSnapshot, effectiveHistory, scenario));
  let radarGhostSnap = $derived.by((): ScanSnapshot | null => {
    if (import.meta.env.DEV && devDemoId) {
      return devPrevSnap;
    }
    const prev = isScanning ? (scanHistory[0] ?? null) : (scanDiff?.prev ?? null);
    if (!prev) return null;
    if (lastScanTrigger !== 'auto') return prev;
    return scanStartedAt - prev.ts <= RECENT_RETEST_WINDOW_MS ? prev : null;
  });
  let radarPrevBlips = $derived(radarGhostSnap ? snapshotBlips(radarGhostSnap, scenario) : []);
  let radarHasPrevScan = $derived(
    Boolean(radarGhostSnap && snapshotGrade(radarGhostSnap, scenario) !== '?'),
  );

  let scanStageLabel = $derived(m.home.stages[scanStage] ?? m.home.stages.complete);
  let displayStageLabel = $derived(
    isScanning
      ? scanStage === 'analysis' && dnsPending && report
        ? m.home.stages.leak
        : scanStageLabel
      : dnsPending
        ? m.home.stages.leak
        : '',
  );
  let activeDimension = $derived(
    isScanning
      ? scanStage === 'analysis' && dnsPending && report
        ? 'leak'
        : scanStage === 'analysis'
          ? null
          : scanStage
      : dnsPending
        ? 'leak'
        : null,
  );

  function channelStateOf(key: RadarChannelKey) {
    return report?.channels.find((c) => c.key === key)?.state ?? 'unknown';
  }

  // Radar <-> report linking
  let radarFocusBlip = $state<string | null>(null);
  let hoveredFindingId = $state<string | null>(null);
  let locateRequest = $state<{ findingId: string; nonce: number } | null>(null);
  let locateNonce = 0;
  let linkedFindingIds = $derived(radarFocusBlip ? (BLIP_FINDINGS[radarFocusBlip] ?? []) : []);
  let findingFocusBlip = $derived.by(() => {
    if (!hoveredFindingId || !report || isScanning) return null;
    const present = new Set(report.radarSummary.grade.blips.map((b) => b.id));
    return blipIdsForFinding(hoveredFindingId).find((id) => present.has(id)) ?? null;
  });

  function locateFromRadar(target: { blipId?: string; quadrant: RadarQuadrantId }) {
    const ids = target.blipId ? (BLIP_FINDINGS[target.blipId] ?? []) : [];
    const finding = report?.findings.find((f) => ids.includes(f.id));
    trackEvent('radar-locate', {
      page: 'home',
      source: target.blipId ? 'blip' : 'quadrant',
      target: target.blipId ?? target.quadrant,
      dest: finding ? 'finding' : 'section',
    });
    if (finding) {
      locateRequest = { findingId: finding.id, nonce: ++locateNonce };
      return;
    }
    const section = document.getElementById(QUADRANT_SECTION_ID[target.quadrant]);
    const card = section?.querySelector<HTMLElement>('.glass-card') ?? section;
    scrollToAndFlash(section, card ?? null);
  }

  function resetScanProgress() {
    revealTimers.forEach((timer) => window.clearTimeout(timer));
    revealTimers = [];
    completedStages = [];
    revealedKeys = [];
    scanStage = 'identity';
  }

  function completeStage(stage: ScanStage) {
    if (completedStages.includes(stage)) return;
    completedStages = [...completedStages, stage];
    const next = STAGE_ORDER.find((key) => !completedStages.includes(key));
    if (next) scanStage = next;
  }

  function revealDimension(key: DimensionKey) {
    if (!report || revealedKeys.includes(key)) return;
    revealedKeys = [...revealedKeys, key];
    scanStage = key;
  }

  function queueReadyReveals() {
    const order: DimensionKey[] = ['identity', 'consistency', 'environment'];
    order.forEach((key, index) => {
      if (!completedStages.includes(key)) return;
      const timer = window.setTimeout(() => revealDimension(key), 120 + index * 170);
      revealTimers = [...revealTimers, timer];
    });
    const finishTimer = window.setTimeout(() => {
      if (isScanning && dnsPending) scanStage = 'analysis';
    }, 120 + order.length * 170);
    revealTimers = [...revealTimers, finishTimer];
  }

  async function runScan(mode: 'auto' | 'manual' | 'retest' = 'retest') {
    if (import.meta.env.DEV && devDemoId) {
      await applyDevDemo(devDemoId, true);
      return;
    }
    if (mode === 'retest') trackEvent('scan-retest', { page: 'home' });
    else if (mode === 'manual') trackEvent('scan-start', { page: 'home', trigger: mode });
    lastScanTrigger = mode;
    scanStartedAt = Date.now();
    compare.reset();
    retesting = mode === 'retest' && report !== null;
    isScanning = true;
    scanError = null;
    dnsPending = true;
    if (!retesting) {
      report = null;
    }
    resetScanProgress();
    try {
      const signals = await collectScanSignals(locale, completeStage);
      lastSignals = signals;
      const resp = await api.createScan(buildScanRequest(signals, scenario), locale);
      lastScanResp = resp;
      retesting = false;
      report = buildReport({ ...resp, scenario }, signals.collectors, locale);
      completeStage('identity');
      queueReadyReveals();

      await enrichDNS(resp.dns_test);
      dnsPending = false;
      revealTimers.forEach((timer) => window.clearTimeout(timer));
      revealTimers = [];
      ALL_DIMENSIONS.forEach((key) => {
        if (!revealedKeys.includes(key)) {
          revealedKeys = [...revealedKeys, key];
        }
      });
      scanStage = 'leak';
      const settleDelay =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
          ? 0
          : 200;
      if (settleDelay > 0) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, settleDelay));
      }
      completeStage('analysis');
      scanStage = 'complete';
      isScanning = false;
      if (report) {
        const snap = buildSnapshot(report);
        if (snap) {
          recordScanSnapshot(snap);
        }
      }
    } catch (err) {
      revealTimers.forEach((timer) => window.clearTimeout(timer));
      revealTimers = [];
      const msg = friendlyScanError(err, locale);
      scanError = msg;
      report = null;
      retesting = false;
      dnsPending = false;
      showToast(msg, 'error');
      isScanning = false;
      scanStage = 'complete';
    }
  }

  async function enrichDNS(dnsTest?: DNSLeakTestResponse) {
    try {
      const scanId = report?.meta.scanId;
      const targetScenario = scenario;
      const dns = await collectDNSLeak(scanId, locale, {
        initialTest: dnsTest,
        includeScan: true,
        scenario: targetScenario,
      });
      if (!report || !scanId || dns.status !== 'success' || !dns.data || dns.data.resolvers.length === 0) return;
      let updated = dns.scan ?? (await api.getScan(scanId, scenario, locale));
      if (report?.meta.scanId === scanId && lastSignals) {
        lastScanResp = updated;
        report = buildReport({ ...updated, scenario }, lastSignals.collectors, locale);
      }
    } catch {
    }
  }

  async function selectScenario(next: ScanScenario) {
    if (scenario === next) return;
    scenario = next;
    try {
      window.localStorage.setItem(SCENARIO_KEY, next);
    } catch {
    }
    trackEvent('scenario-switch', { to: next });

    if (import.meta.env.DEV && devDemoId && devDemoMod) {
      report = buildReport(
        devDemoMod.buildDevDemoScan(devDemoId, next, locale),
        devDemoMod.buildDevDemoCollectors(devDemoId),
        locale,
      );
      return;
    }

    const signals = lastSignals;
    if (!lastScanResp || !signals) return;
    report = buildReport({ ...lastScanResp, scenario: next }, signals.collectors, locale);
  }

  async function handleCopyPromo(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      showToast(m.home.diagnosis.promoCopied(code));
    } catch {
      showToast(m.common.copyFailedShort, 'error');
    }
  }

  function toggleReveal() {
    ipPrivacy.toggle();
  }

  function dismissMacosHint() {
    macosHintDismissed = true;
    try {
      window.localStorage.setItem(MACOS_HINT_DISMISSED_KEY, '1');
    } catch {
    }
  }

  let distinctHistoryCount = $derived(new Set(effectiveHistory.map((s) => s.ip)).size);

  function recordScanSnapshot(snap: ScanSnapshot) {
    if (import.meta.env.DEV && (devDemoId || snap.id.startsWith('dev-demo-'))) return;
    const diff = computeScanDiff(snap, scanHistory, scenario);
    if (diff && snap.ts > diff.prev.ts && snap.ts - diff.prev.ts <= 60 * 60 * 1000) {
      const resolvedLeaks = diff.resolvedFindings.filter(
        (id) => id === 'dns-leak' || id === 'webrtc-leak' || id === 'ipv6-leak',
      );
      const resolved_leak =
        resolvedLeaks.length === 0
          ? 'none'
          : resolvedLeaks.length === 1
            ? resolvedLeaks[0].replace('-leak', '')
            : 'multi';
      const still_leaked =
        snap.leaks.dns === 'leak' || snap.leaks.webrtc === 'leak' || snap.leaks.ipv6 === 'leak';
      const outcome = diff.gradeImproved
        ? 'improved'
        : diff.gradeWorsened
          ? 'worsened'
          : 'same';
      trackEvent('scan-outcome-diff', {
        ip_changed: diff.ipChanged,
        outcome,
        resolved_leak,
        still_leaked,
      });
    }
    let nextBaseline = baselineId;
    if (baselineId) {
      const prevBase = scanHistory.find((item) => item.id === baselineId);
      if (prevBase && prevBase.ip === snap.ip && prevBase.id !== snap.id) {
        nextBaseline = snap.id;
        baselineId = snap.id;
        saveBaselineId(snap.id);
      }
    }
    scanHistory = upsertScanSnapshot(scanHistory, snap, nextBaseline);
    homeScanCount += 1;
    try {
      window.localStorage.setItem(SCAN_COUNT_KEY, String(homeScanCount));
    } catch {
    }
  }

  function handleRemoveHistory(id: string) {
    if (import.meta.env.DEV && id.startsWith('dev-demo-')) return;
    scanHistory = removeScanSnapshot(scanHistory, id);
    if (baselineId && !scanHistory.some((item) => item.id === baselineId)) {
      baselineId = null;
      saveBaselineId(null);
    }
  }

  function handleClearHistory() {
    if (import.meta.env.DEV && devDemoId && devComparePreview) {
      devComparePreview = false;
      historyOpen = false;
      return;
    }
    scanHistory = clearScanHistory();
    baselineId = null;
    historyOpen = false;
  }

  function handleSetBaseline(id: string | null) {
    if (import.meta.env.DEV && id && id.startsWith('dev-demo-')) return;
    baselineId = id;
    saveBaselineId(id);
  }

  function handleUpdateHistoryLabel(id: string, label: string) {
    if (import.meta.env.DEV && id.startsWith('dev-demo-')) return;
    scanHistory = updateScanLabel(scanHistory, id, label);
  }

  function openHistory(source: 'header' | 'diagnosis') {
    historyOpen = true;
    trackEvent('history-open', { count: distinctHistoryCount, source });
  }

  function handleGlobalKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && historyOpen) {
      historyOpen = false;
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    const target = e.target as HTMLElement | null;
    if (target) {
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
    }
    if (
      e.key.toLowerCase() === 'r' &&
      !isScanning &&
      compare.status !== 'waiting' &&
      !historyOpen &&
      share.preview === null &&
      !document.querySelector('[aria-modal="true"]')
    ) {
      e.preventDefault();
      void runScan('retest');
    }
  }

  onMount(() => {
    scanHistory = loadScanHistory();
    baselineId = loadBaselineId();
    try {
      if (window.localStorage.getItem(SCENARIO_KEY) === 'daily') {
        scenario = 'daily';
      }
      const ua = navigator.userAgent || '';
      inAppWebview = detectInAppWebview();
      isMacDesktop =
        /Macintosh|Mac OS X/i.test(ua) &&
        !/iPhone|iPad|iPod/i.test(ua) &&
        (navigator.maxTouchPoints ?? 0) <= 1;
      const savedCount = Number.parseInt(window.localStorage.getItem(SCAN_COUNT_KEY) || '0', 10);
      homeScanCount = Number.isFinite(savedCount) && savedCount > 0 ? savedCount : 0;
      macosHintDismissed = window.localStorage.getItem(MACOS_HINT_DISMISSED_KEY) === '1';
    } catch {
    }
    if (isAutomatedCrawler()) {
      isScanning = false;
      dnsPending = false;
      scanStage = 'complete';
      return;
    }
    const queryCompareCode = consumeQueryCompareCode();
    if (queryCompareCode) {
      void compare.hydrate(queryCompareCode);
    }
    if (import.meta.env.DEV) {
      void import('../lib/devDemo').then((mod) => {
        devDemoMod = mod;
        const param = new URLSearchParams(window.location.search).get('demo');
        const resolved = mod.resolveDevDemoId(param);
        if (resolved) {
          devDockOpen = true;
          void applyDevDemo(resolved, false);
        } else {
          void runScan('auto');
        }
      });
    } else {
      runScan('auto');
    }
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) runScan('auto');
    };
    const onVisibilityChange = () => {
      compare.onVisibilityChange();
    };
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      clearDevDemoTimers();
      revealTimers.forEach((timer) => window.clearTimeout(timer));
      compare.destroy();
      share.destroy();
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  });

  async function renderHomeCard(currentReport: ReportModel, layout: ShareCardLayout): Promise<Blob> {
    const { renderShareCard } = await import('../lib/shareCards/home');
    return renderShareCard(currentReport, {
      locale,
      terminalCompare: compare.completed,
      layout,
    });
  }

  async function handleScreenshot(source: 'header' | 'bar' = 'header') {
    if (!report) return;
    const currentReport = report;
    const layout: ShareCardLayout = isMobileOrInAppBrowser() ? 'portrait' : 'landscape';
    await share.capture(() => renderHomeCard(currentReport, layout), {
      prefix: layout === 'portrait' ? 'detectradar-card' : 'detectradar',
      source,
      layout,
    });
  }

  async function handleSwitchShareLayout(nextLayout: ShareCardLayout) {
    if (!report) return;
    const currentReport = report;
    await share.switchLayout(
      nextLayout,
      (layout) => renderHomeCard(currentReport, layout),
      (layout) => (layout === 'portrait' ? 'detectradar-card' : 'detectradar'),
    );
  }

  async function handleCopyText(source: 'header' | 'bar' = 'header') {
    if (!report || isScanning) return;
    await share.copy(formatHomeShareText(report, locale, compare.completed), {
      source,
      event: 'share-copy-text',
    });
  }

  async function handleCopyMarkdown(source: 'header' | 'bar' = 'header') {
    if (!report || isScanning) return;
    await share.copy(formatHomeForumMarkdown(report, locale, compare.completed), {
      source,
      event: 'share-copy-markdown',
      successMsg: m.common.markdownCopied,
    });
  }

  async function handleCopyWebviewUrl() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      trackEvent('webview-copy-url', { app: inAppWebview ?? 'unknown', locale });
      showToast(m.home.diagnosis.webviewUrlCopied);
    } catch {
      showToast(m.common.copyFailedShort, 'error');
    }
  }

  async function handleCopyBBCode(source: 'header' | 'bar' = 'header') {
    if (!report || isScanning) return;
    await share.copy(formatHomeForumBBCode(report, locale, compare.completed), {
      source,
      event: 'share-copy-bbcode',
      successMsg: m.common.bbcodeCopied,
    });
  }
</script>

<svelte:window onkeydown={handleGlobalKeydown} />

<AppHeader
  {locale}
  onCopyText={() => handleCopyText('header')}
  onCopyMarkdown={() => handleCopyMarkdown('header')}
  onCopyBBCode={() => handleCopyBBCode('header')}
  onScreenshot={() => handleScreenshot('header')}
  onRescan={() => runScan('retest')}
  onOpenHistory={() => openHistory('header')}
  historyCount={distinctHistoryCount}
  isScanning={isScanning}
  ready={!!report && !isScanning}
/>

<main class="report-main flex-1 pt-3.5 sm:pt-8">
  <div class="mb-3.5 sm:mb-7 flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between min-w-0">
    <div class="min-w-0">
      <h1 class="report-title text-2xl sm:text-3xl md:text-4xl mb-1 sm:mb-1.5">
        {m.home.titlePrefix}<span class="text-(--radar-400)">{m.home.titleAccent}</span>
      </h1>
      <p class="text-xs sm:text-sm text-(--slate-400) leading-relaxed">{m.home.scenarios[scenario].subtitle}</p>
    </div>

    <div
      class="grid grid-cols-2 w-full sm:inline-flex sm:w-auto items-center gap-1 rounded-lg border border-white/10 bg-slate-900/80 p-1 shrink-0 sm:mt-1"
      role="radiogroup"
      aria-label={m.home.scenarioAria}
      data-nosnippet
    >
      {#each (['strict', 'daily'] as const) as mode}
        {@const active = scenario === mode}
        {@const modeGrade = report && !isScanning ? report.modes[mode].grade : null}
        <button
          type="button"
          role="radio"
          aria-checked={active}
          onclick={() => selectScenario(mode)}
          class="inline-flex items-center justify-center gap-1.5 px-3.5 py-1.5 rounded-md text-xs font-medium text-center whitespace-nowrap transition-colors cursor-pointer {active
            ? 'bg-slate-800 text-white shadow-sm ring-1 ring-white/10'
            : 'text-(--slate-400) hover:text-slate-200'}"
        >
          <span>{m.home.scenarios[mode].label}</span>
          {#if modeGrade}
            <span class="font-mono text-[11px] font-semibold" style="color:{gradeHex(modeGrade)}">{modeGrade}</span>
          {/if}
        </button>
      {/each}
    </div>
  </div>

  <div>
    {#if inAppWebview && report && !isScanning && report.findings.some((f) => f.severity !== 'info')}
      <div
        class="mb-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900/75 px-3 py-2 text-xs text-(--slate-300)"
        data-nosnippet
      >
        <span class="flex items-start gap-1.5 min-w-0 flex-1 leading-relaxed">
          <Icon name="mobile-screen" class="text-[11px] mt-0.5 shrink-0 text-(--info)" />
          <span>{m.home.diagnosis.webviewHint}</span>
        </span>
        <button
          type="button"
          onclick={handleCopyWebviewUrl}
          class="inline-flex items-center gap-1 min-h-8 px-2.5 py-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-(--radar-400) hover:bg-emerald-500/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Icon name="copy" class="text-[10px]" />
          <span>{m.home.diagnosis.webviewCopyUrl}</span>
        </button>
      </div>
    {/if}

    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start mb-6">
      <div class="lg:col-span-4 lg:sticky lg:top-20">
        <RadarCard
          {locale}
          {scenario}
          summary={report?.radarSummary ?? null}
          scanId={report?.meta.scanId ?? ''}
          isScanning={isScanning}
          liveReady={revealedKeys.includes('identity')}
          {dnsPending}
          scanStageLabel={displayStageLabel}
          findings={report?.findings ?? []}
          revealed={ipRevealed}
          prevBlips={radarPrevBlips}
          hasPrevScan={radarHasPrevScan}
          externalFocusId={findingFocusBlip}
          onBlipFocus={(id) => (radarFocusBlip = id)}
          onLocate={locateFromRadar}
        />
      </div>
      <div class="lg:col-span-8">
        <DiagnosisCard
          {locale}
          report={report}
          isScanning={isScanning}
          {retesting}
          {dnsPending}
          scanStageLabel={displayStageLabel}
          revealed={ipRevealed}
          active={activeDimension === 'identity'}
          {scanDiff}
          historyCount={distinctHistoryCount}
          onOpenHistory={() => openHistory('diagnosis')}
          onCopyPromo={handleCopyPromo}
          onCopyFeedback={showToast}
          onStart={() => runScan('manual')}
          onRescan={() => runScan('retest')}
          highlightFindingIds={linkedFindingIds}
          onFindingHover={(id) => (hoveredFindingId = id)}
          {locateRequest}
        />
      </div>
    </div>

    {#if scanError}
      <div class="glass-card rounded-xl p-8 text-center" data-nosnippet>
        <Icon name="plug-circle-xmark" class="text-2xl mb-3" style="color:var(--leak)" />
        <p class="text-[15px] text-white">{m.home.errors.incomplete}</p>
        <p class="mt-1.5 text-xs text-(--slate-500) max-w-md mx-auto">{scanError}</p>
        <button
          onclick={() => runScan('retest')}
          class="mt-5 text-sm px-4 py-2 rounded-lg transition-colors cursor-pointer"
          style="color:var(--radar-400); background:var(--sig-soft)"
        >{m.common.rescan}</button>
      </div>
    {:else}
      <div class="mb-6 scroll-mt-20 transition-opacity duration-150" class:opacity-60={retesting && isScanning} id="report-identity">
        <IdentityCard
          {locale}
          identity={report?.identity ?? emptyIdentity}
          rtt={report?.rtt}
          classState={channelStateOf('exit_class')}
          reputationState={channelStateOf('exit_reputation')}
          isScanning={isScanning && !retesting}
          idle={!isScanning && !report}
          revealed={ipRevealed}
          settled={retesting || revealedKeys.includes('identity')}
          active={activeDimension === 'identity'}
          onToggleReveal={toggleReveal}
          onCopyFeedback={showToast}
          compareStatus={compare.status}
          compareSession={compare.session}
          compareCommand={compare.command}
          compareCmdOS={compare.cmdOS}
          compareCmdMode={compare.cmdMode}
          compareScriptSourceUrl={compare.scriptSourceUrl}
          compareAutoCopied={compare.autoCopied}
          compareCopiedFeedback={compare.copiedFeedback}
          compareRemainingSec={compare.remainingSec}
          onStartCompare={() => compare.start(report?.meta.scanId)}
          onChangeCompareOS={(next) => compare.changeOS(next)}
          onChangeCompareMode={(next) => compare.changeMode(next)}
          onCopyCompareCommand={() => compare.copyCommand()}
          onCloseCompare={() => compare.reset()}
        />
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-2 gap-6 transition-opacity duration-150" class:opacity-60={retesting && isScanning}>
        <div id="report-leaks" class="scroll-mt-20 h-full">
        <ReadoutCard
          {locale}
          title={m.home.channels.labels.leak}
          icon="shield-halved"
          rows={report?.leaks ?? []}
          isScanning={isScanning && !retesting}
          revealed={ipRevealed}
          settled={retesting || revealedKeys.includes('identity') || revealedKeys.includes('leak')}
          pendingRowKey={isScanning && !retesting && dnsPending && report ? 'dns' : null}
          pendingText={m.home.diagnosis.phase1DnsChecking}
          active={activeDimension === 'leak'}
          skeletonRows={3}
        />
        </div>
        <div id="report-environment" class="scroll-mt-20 h-full">
        <ReadoutCard
          {locale}
          title={m.home.channels.labels.browser}
          icon="fingerprint"
          summaryRows={report?.browserSummary ?? []}
          rows={report?.consistency ?? []}
          secondaryRows={report?.environment ?? []}
          headerNote={scenario === 'daily' && !report?.radarSummary.hardSpoof ? m.home.channels.regionReferenceOnly : undefined}
          isScanning={isScanning && !retesting}
          revealed={ipRevealed}
          settled={retesting || revealedKeys.includes('consistency') || revealedKeys.includes('environment')}
          active={activeDimension === 'consistency' || activeDimension === 'environment'}
          skeletonRows={3}
        />
        </div>
      </div>

      {#if report && !isScanning}
        <div class="mt-7 flex flex-col items-center gap-4" data-nosnippet>
          <ResultShareBar
            {locale}
            capturing={share.capturing}
            onSaveImage={() => handleScreenshot('bar')}
            onCopyText={() => handleCopyText('bar')}
            onCopyMarkdown={() => handleCopyMarkdown('bar')}
          />
          {#if showMacosRepeatHint}
            <div class="inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 rounded-lg border border-white/10 bg-slate-900/65 px-3.5 py-2 text-xs text-(--slate-300) max-w-full">
              <span class="inline-flex items-center gap-1.5 min-w-0">
                <Icon name="apple" class="text-[13px] text-(--slate-200) shrink-0" />
                <span>{m.home.macosRepeatHint.lead}</span>
              </span>
              <a
                href={localePath('/macos/', locale)}
                onclick={() => trackEvent('macos-open', { from: 'repeat-hint', target: 'app', locale })}
                class="font-medium text-(--radar-400) hover:text-emerald-300 underline decoration-emerald-400/35 underline-offset-4 transition-colors whitespace-nowrap"
              >{m.home.macosRepeatHint.action}</a>
              <button
                type="button"
                onclick={dismissMacosHint}
                aria-label={m.home.macosRepeatHint.dismiss}
                class="inline-flex items-center justify-center min-w-8 min-h-8 -my-1 -mr-1.5 rounded-md text-(--slate-400) hover:text-white transition-colors cursor-pointer leading-none"
              >✕</button>
            </div>
          {/if}
          <FeedbackCard {locale} scanId={report.meta.scanId} />
        </div>
      {/if}
    {/if}
  </div>
</main>

<ReportToast bind:this={toast} suppressed={share.capturing} />

<ShareImageModal
  {locale}
  preview={share.preview}
  switching={share.switchingLayout}
  onSwitchLayout={handleSwitchShareLayout}
  onClose={() => share.closePreview()}
  onFeedback={showToast}
/>

<HistoryDrawer
  {locale}
  {scenario}
  open={historyOpen}
  history={effectiveHistory}
  currentScanId={report?.meta.scanId ?? ''}
  {baselineId}
  revealed={ipRevealed}
  onClose={() => (historyOpen = false)}
  onRemove={handleRemoveHistory}
  onClear={handleClearHistory}
  onSetBaseline={handleSetBaseline}
  onUpdateLabel={handleUpdateHistoryLabel}
  onFeedback={showToast}
/>

{#if share.capturing}
  <div class="fixed inset-0 z-50 pointer-events-none">
    <div class="absolute bottom-8 left-1/2 -translate-x-1/2 w-[320px]">
      <div class="glass-card rounded-lg px-4 py-3">
        <div class="text-xs text-(--slate-300) font-mono">{m.home.captureProgress(Math.round(share.progress))}</div>
        <div class="mt-2 h-1.5 bg-slate-800 overflow-hidden rounded">
          <div class="h-full transition-all duration-200" style="width:{share.progress}%; background:var(--radar-400)"></div>
        </div>
      </div>
    </div>
  </div>
{/if}

{#if import.meta.env.DEV && devDemoMod}
  {@const quickGrades = [
    ['SS', 'ss-clean'],
    ['S', 's-clean'],
    ['A', 'a-partial'],
    ['B', 'b-dc'],
    ['C', 'c-dns'],
    ['D', 'd-worst'],
    ['?', 'q-unknown'],
  ] as const}
  {#if devDockOpen}
    <div
      class="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-24px)] rounded-xl border border-white/15 bg-slate-950/95 px-2.5 py-2 shadow-2xl backdrop-blur-md flex flex-wrap items-center justify-center gap-2 text-xs"
      data-nosnippet
      role="toolbar"
      aria-label="DEV 场景切换"
    >
      <span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-mono font-semibold text-[11px]">DEV</span>

      <div class="inline-flex items-center gap-0.5 rounded-lg bg-slate-900 p-0.5 border border-white/10">
        {#each quickGrades as [g, id]}
          {@const active = devDemoId === id}
          <button
            type="button"
            onclick={() => applyDevDemo(id, false)}
            class="px-2 py-1 rounded-md font-mono font-semibold transition-colors cursor-pointer {active
              ? 'bg-slate-700 text-white'
              : 'text-slate-400 hover:text-white'}"
          >{g}</button>
        {/each}
      </div>

      <select
        value={devDemoId ?? 'live'}
        onchange={(e) => {
          const val = (e.currentTarget as HTMLSelectElement).value;
          void applyDevDemo(val === 'live' ? null : val, false);
        }}
        class="rounded-lg border border-white/10 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 cursor-pointer max-w-[175px]"
        aria-label="选择模拟场景"
      >
        <option value="live">{!isChineseLocale(locale) ? 'Live scan (real API)' : '真实检测（本机接口）'}</option>
        {#each devDemoMod.DEV_DEMO_PRESETS as p}
          <option value={p.id}>[{p.badge}] {!isChineseLocale(locale) ? p.labelEn : p.labelZh}</option>
        {/each}
      </select>

      <button
        type="button"
        disabled={!devDemoId}
        onclick={() => devDemoId && applyDevDemo(devDemoId, true)}
        class="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-slate-300 hover:text-white disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
      >{!isChineseLocale(locale) ? 'Replay scan' : '回放扫描'}</button>

      <button
        type="button"
        disabled={!report || isScanning}
        onclick={() => (devComparePreview = !devComparePreview)}
        class="px-2.5 py-1.5 rounded-lg border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed {devComparePreview
          ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
          : 'bg-slate-900 border-white/10 text-slate-300 hover:text-white'}"
      >{!isChineseLocale(locale) ? 'vs. prev' : '和上次比'}</button>

      <button
        type="button"
        disabled={!report || isScanning}
        onclick={previewDevPoster}
        class="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/25 text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
      >{!isChineseLocale(locale) ? 'Preview poster' : '预览海报'}</button>

      <button
        type="button"
        onclick={() => (devDockOpen = false)}
        class="px-2 py-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer"
        aria-label={!isChineseLocale(locale) ? 'Collapse DEV toolbar' : '收起 DEV 栏'}
        title={!isChineseLocale(locale) ? 'Collapse' : '收起'}
      >✕</button>
    </div>
  {:else}
    <button
      type="button"
      onclick={() => (devDockOpen = true)}
      class="fixed bottom-4 right-4 z-40 rounded-full border border-emerald-400/30 bg-slate-950/90 px-3 py-1.5 text-xs font-mono text-emerald-300 shadow-lg backdrop-blur-md hover:bg-slate-900 cursor-pointer"
      data-nosnippet
    >DEV {devDemoId ? `· ${devDemoId}` : !isChineseLocale(locale) ? '· Demo' : '· 场景'}</button>
  {/if}
{/if}
