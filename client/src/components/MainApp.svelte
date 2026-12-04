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

  import { getMessages, type Locale } from '../i18n';
  import { collectFingerprints } from '../lib/collectors/fingerprint';
  import { collectEnvironment } from '../lib/collectors/environment';
  import { collectLeaks, collectDNSLeak } from '../lib/collectors/leaks';
  import { collectRTT } from '../lib/collectors/network/rtt';
  import { collectFingerprintAudit } from '../lib/collectors/fingerprintAudit';
  import type { AllCollectorResults } from '../lib/collectors/types';
  import * as api from '../lib/api';
  import { trackEvent } from '../lib/analytics';
  import { isAutomatedCrawler } from '../lib/crawler';
  import { buildReport, type ReportModel, type IdentityReadout } from '../lib/report';
  import {
    buildSnapshot,
    clearScanHistory,
    computeScanDiff,
    loadBaselineId,
    loadScanHistory,
    removeScanSnapshot,
    saveBaselineId,
    updateScanLabel,
    upsertScanSnapshot,
    type ScanSnapshot,
  } from '../lib/scanHistory';
  import type { ShareCardLayout } from '../lib/shareCard';
  import {
    buildShareFilename,
    deliverShareImage,
    isMobileOrInAppBrowser,
    type ShareImagePreview,
  } from '../lib/shareImage';
  import {
    copyShareText,
    formatHomeForumBBCode,
    formatHomeForumMarkdown,
    formatHomeShareText,
  } from '../lib/shareSummary';
  import type { CompareSession, CompareUIStatus, DNSLeakTestResponse, ScanRequest, ScanScenario } from '../lib/types';

  interface Props {
    locale?: Locale;
  }
  let { locale = 'zh-CN' }: Props = $props();

  let m = $derived(getMessages(locale));

  interface ScanSignals {
    collectors: AllCollectorResults;
    fpjs: Awaited<ReturnType<typeof collectFingerprintAudit>>;
  }

  let emptyIdentity = $derived<IdentityReadout>({
    ip: '',
    masked: '···.···.···.···',
    geo: '—',
    countryCode: '',
    asn: '—',
    org: '—',
    ipType: 'unknown',
    status: 'loading',
    usageLabel: m.common.scanning,
    state: 'unknown',
    flags: [],
    fraudScore: 0,
    blacklist: [],
    openPorts: [],
    exposure: [],
    present: false,
  });

  const SCENARIO_KEY = 'detectradar:scenario';

  type ScanStage = 'identity' | 'consistency' | 'leak' | 'environment' | 'analysis' | 'complete';
  type DimensionKey = Exclude<ScanStage, 'analysis' | 'complete'>;
  const STAGE_ORDER: ScanStage[] = ['identity', 'consistency', 'leak', 'environment', 'analysis'];

  let placeholderGroups = $derived([
    { key: 'identity' as const, label: m.home.groups.identity, score: 0, state: 'unknown' as const, passed: 0, total: 1 },
    { key: 'consistency' as const, label: m.home.groups.consistency, score: 0, state: 'unknown' as const, passed: 0, total: 1 },
    { key: 'leak' as const, label: m.home.groups.leak, score: 0, state: 'unknown' as const, passed: 0, total: 1 },
    { key: 'environment' as const, label: m.home.groups.environment, score: 0, state: 'unknown' as const, passed: 0, total: 1 },
  ]);

  let report = $state<ReportModel | null>(null);
  let scenario = $state<ScanScenario>('strict');
  let scenarioSwitchToken = 0;
  let isScanning = $state(true);
  let scanError = $state<string | null>(null);
  let dnsPending = $state(true);
  let ipRevealed = $state(true);
  let scanStage = $state<ScanStage>('identity');
  let completedStages = $state<ScanStage[]>([]);
  let revealedKeys = $state<DimensionKey[]>([]);
  let revealTimers: number[] = [];
  let lastSignals: ScanSignals | null = null;
  let scanHistory = $state<ScanSnapshot[]>([]);
  let baselineId = $state<string | null>(null);
  let historyOpen = $state(false);
  let sharePreview = $state.raw<ShareImagePreview | null>(null);

  let currentSnapshot = $derived(report && !isScanning ? buildSnapshot(report) : null);
  let scanDiff = $derived(computeScanDiff(currentSnapshot, scanHistory));

  const detectDefaultCmdOS = (): 'unix' | 'windows' => {
    if (typeof navigator === 'undefined') return 'unix';
    return /Windows/i.test(navigator.userAgent || '') ? 'windows' : 'unix';
  };

  let compareStatus = $state<CompareUIStatus>('idle');
  let compareSession = $state<CompareSession | null>(null);
  let compareUrl = $state('');
  let compareCmdOS = $state<'unix' | 'windows'>(detectDefaultCmdOS());
  let compareAutoCopied = $state(false);
  let compareExpiresAtMs = 0;
  let compareRemainingSec = $state(0);
  let compareError = $state<string | null>(null);
  let comparePollTimer: number | null = null;
  let compareTickTimer: number | null = null;
  let compareToken = 0;

  let completedCompare = $derived(
    compareSession?.status === 'completed' && compareSession.terminal && compareSession.comparison
      ? compareSession
      : null,
  );

  function buildCompareCommand(url: string, os: 'unix' | 'windows'): string {
    return `${os === 'windows' ? 'curl.exe' : 'curl'} -s ${url}`;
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
    compareError = null;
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
          trackEvent('terminal-compare-completed', { state: next.comparison.state });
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

  async function copyCompareText(text: string): Promise<boolean> {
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
    compareError = null;

    const createPromise = api.createCompareSession(report?.meta.scanId, locale);
    let copiedViaItem = false;
    let clipboardWritePromise: Promise<boolean> | null = null;

    if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
      const cmdBlobPromise = createPromise.then((created) => {
        const cmd = buildCompareCommand(resolveCompareUrl(created), compareCmdOS);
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
        copiedViaItem = await copyCompareText(buildCompareCommand(url, compareCmdOS));
      }
      if (token !== compareToken) return;

      compareSession = created;
      compareUrl = url;
      compareAutoCopied = copiedViaItem;
      compareExpiresAtMs = Date.now() + Math.max(1, created.ttl_seconds) * 1000;
      compareRemainingSec = Math.max(0, created.ttl_seconds);
      compareStatus = 'waiting';
      trackEvent('terminal-compare-start', { page: 'home' });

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
      compareError =
        err instanceof api.ApiError && err.status === 429
          ? m.home.identity.terminalCompare.limited
          : m.home.identity.terminalCompare.failed;
      showToast(compareError, 'error');
    }
  }

  async function handleCopyCompareCommand() {
    if (!compareUrl) return;
    const ok = await copyCompareText(buildCompareCommand(compareUrl, compareCmdOS));
    compareAutoCopied = ok;
    showToast(ok ? m.home.identity.terminalCompare.commandCopied : m.common.copyFailedShort, ok ? 'ok' : 'error');
  }

  async function handleChangeCompareOS(next: 'unix' | 'windows') {
    if (compareCmdOS === next) return;
    compareCmdOS = next;
    if (compareUrl) {
      const ok = await copyCompareText(buildCompareCommand(compareUrl, next));
      compareAutoCopied = ok;
      if (ok) showToast(m.home.identity.terminalCompare.commandCopied);
    }
  }

  function handleCloseCompare() {
    resetCompareState();
  }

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

  function riskText(level: string): string {
    return m.home.riskLevel[level as keyof typeof m.home.riskLevel] ?? level;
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

  async function collectSignals(onStageComplete?: (stage: DimensionKey) => void): Promise<ScanSignals> {
    const fingerprintPromise = collectFingerprints();
    const environmentPromise = collectEnvironment().then((value) => {
      onStageComplete?.('consistency');
      return value;
    });
    const fpjsPromise = collectFingerprintAudit();
    const [fingerprint, environment, fpjs] = await Promise.all([
      fingerprintPromise,
      environmentPromise,
      fpjsPromise,
    ]);
    onStageComplete?.('environment');

    let resolveFamily!: (family: '4' | '6' | null) => void;
    const primaryFamilyPromise = new Promise<'4' | '6' | null>((resolve) => {
      resolveFamily = resolve;
    });
    const rttPromise = collectRTT({
      onIPFamily: (family) => resolveFamily(family),
    }).finally(() => resolveFamily(null));

    const leaksPromise = collectLeaks(locale, primaryFamilyPromise).then((value) => {
      onStageComplete?.('leak');
      return value;
    });

    const [rtt, leaks] = await Promise.all([rttPromise, leaksPromise]);
    return { collectors: { fingerprint, environment, leaks, network: { rtt } }, fpjs };
  }

  function buildRequest(s: ScanSignals): ScanRequest {
    return {
      scan_id: crypto?.randomUUID ? crypto.randomUUID() : `scan_${Date.now()}`,
      scenario,
      create_dns_test: true,
      fingerprint: s.collectors.fingerprint as Record<string, unknown>,
      environment: s.collectors.environment as Record<string, unknown>,
      leaks: s.collectors.leaks as Record<string, unknown>,
      fpjs_audit: s.fpjs,
      network: { rtt: s.collectors.network?.rtt },
    };
  }

  function friendlyError(err: unknown): string {
    const e = m.home.errors;
    if (err instanceof api.ApiError) {
      if (err.status === 0) return e.network;
      if (err.status === 429) return e.limited;
      if (err.status >= 500) return e.server;
      return e.rejected;
    }
    return e.generic;
  }

  async function runScan(mode: 'auto' | 'manual' | 'retest' = 'retest') {
    if (mode === 'retest') trackEvent('scan-retest', { page: 'home' });
    else trackEvent('scan-start', { page: 'home', trigger: mode });
    resetCompareState();
    isScanning = true;
    scanError = null;
    dnsPending = true;
    report = null;
    resetScanProgress();
    try {
      const signals = await collectSignals(completeStage);
      lastSignals = signals;
      const resp = await api.createScan(buildRequest(signals), locale);
      const synced =
        resp.scenario && resp.scenario !== scenario
          ? await api.getScan(resp.scan_id, scenario, locale).catch(() => resp)
          : resp;
      report = buildReport(synced, signals.collectors, locale);
      completeStage('identity');
      queueReadyReveals();

      await enrichDNS(resp.dns_test);
      dnsPending = false;
      revealTimers.forEach((timer) => window.clearTimeout(timer));
      revealTimers = [];
      (['identity', 'consistency', 'environment', 'leak'] as DimensionKey[]).forEach((key) => {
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
      const msg = friendlyError(err);
      scanError = msg;
      report = null;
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
      let updated = dns.scan && scenario === targetScenario ? dns.scan : undefined;
      if (!updated || updated.scenario !== scenario) {
        updated = await api.getScan(scanId, scenario, locale);
      }
      if (report?.meta.scanId === scanId && lastSignals) {
        report = buildReport(updated, lastSignals.collectors, locale);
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

    const currentId = report?.meta.scanId;
    const signals = lastSignals;
    if (!currentId || !signals) return;

    const token = ++scenarioSwitchToken;
    try {
      const updated = await api.getScan(currentId, next, locale);
      if (token !== scenarioSwitchToken || report?.meta.scanId !== currentId) return;
      report = buildReport(updated, signals.collectors, locale);
      const snap = buildSnapshot(report);
      if (snap) {
        recordScanSnapshot(snap);
      }
    } catch (err) {
      if (token !== scenarioSwitchToken) return;
      if (err instanceof api.ApiError && err.status === 404) {
        runScan('retest');
      }
    }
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
    ipRevealed = !ipRevealed;
  }

  let distinctHistoryCount = $derived(new Set(scanHistory.map((s) => s.ip)).size);

  function recordScanSnapshot(snap: ScanSnapshot) {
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
  }

  function handleRemoveHistory(id: string) {
    scanHistory = removeScanSnapshot(scanHistory, id);
    if (baselineId && !scanHistory.some((item) => item.id === baselineId)) {
      baselineId = null;
      saveBaselineId(null);
    }
  }

  function handleClearHistory() {
    scanHistory = clearScanHistory();
    baselineId = null;
    historyOpen = false;
  }

  function handleSetBaseline(id: string | null) {
    baselineId = id;
    saveBaselineId(id);
  }

  function handleUpdateHistoryLabel(id: string, label: string) {
    scanHistory = updateScanLabel(scanHistory, id, label);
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
    if (e.key.toLowerCase() === 'r' && !isScanning && !historyOpen) {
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
    } catch {
    }
    if (isAutomatedCrawler()) {
      isScanning = false;
      dnsPending = false;
      scanStage = 'complete';
      return;
    }
    runScan('auto');
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) runScan('auto');
    };
    const onVisibilityChange = () => {
      if (!document.hidden && compareStatus === 'waiting' && compareSession?.code) {
        scheduleComparePoll(compareSession.code, compareToken);
      }
    };
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      revealTimers.forEach((timer) => window.clearTimeout(timer));
      stopCompareTimers();
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  });

  let toast: ReturnType<typeof ReportToast> | undefined = $state();
  let isCapturing = $state(false);
  let captureProgress = $state(0);
  let captureTimer: number | null = null;

  function showToast(message: string, tone: 'ok' | 'error' = 'ok') {
    toast?.show(message, tone);
  }

  function startCaptureProgress() {
    captureProgress = 0;
    if (captureTimer) window.clearInterval(captureTimer);
    captureTimer = window.setInterval(() => {
      captureProgress = Math.min(captureProgress + Math.max(1, (100 - captureProgress) * 0.12), 90);
    }, 180);
  }
  function stopCaptureProgress() {
    if (captureTimer) {
      window.clearInterval(captureTimer);
      captureTimer = null;
    }
  }

  let switchingShareLayout = $state(false);

  async function handleScreenshot(source: 'header' | 'bar' = 'header') {
    if (!report) return;
    const layout: ShareCardLayout = isMobileOrInAppBrowser() ? 'portrait' : 'landscape';
    try {
      isCapturing = true;
      startCaptureProgress();
      toast?.dismiss();
      const { renderShareCard } = await import('../lib/shareCard');
      const blob = await renderShareCard(report, {
        riskLabel: riskText(report.riskLevel),
        locale,
        terminalCompare: completedCompare,
        layout,
      });
      captureProgress = 100;
      const prefix = layout === 'portrait' ? 'detectradar-card' : 'detectradar';
      const result = await deliverShareImage(blob, prefix, 'home', locale, source, layout);
      if (result.mode === 'modal') {
        sharePreview = result.preview;
      } else {
        showToast(result.message);
      }
    } catch (error) {
      showToast(m.common.imageFailed((error as Error).message), 'error');
    } finally {
      isCapturing = false;
      stopCaptureProgress();
    }
  }

  async function handleSwitchShareLayout(nextLayout: ShareCardLayout) {
    if (!report || !sharePreview || switchingShareLayout || sharePreview.layout === nextLayout) return;
    switchingShareLayout = true;
    try {
      const { renderShareCard } = await import('../lib/shareCard');
      const blob = await renderShareCard(report, {
        riskLabel: riskText(report.riskLevel),
        locale,
        terminalCompare: completedCompare,
        layout: nextLayout,
      });
      const prefix = nextLayout === 'portrait' ? 'detectradar-card' : 'detectradar';
      sharePreview = {
        blob,
        url: URL.createObjectURL(blob),
        filename: buildShareFilename(prefix),
        page: 'home',
        layout: nextLayout,
      };
      trackEvent('share-layout-switch', { page: 'home', layout: nextLayout });
    } catch (error) {
      showToast(m.common.imageFailed((error as Error).message), 'error');
    } finally {
      switchingShareLayout = false;
    }
  }

  async function handleCopyText(source: 'header' | 'bar' = 'header') {
    if (!report || isScanning) return;
    trackEvent('share-copy-text', { page: 'home', source });
    showToast(await copyShareText(formatHomeShareText(report, locale, completedCompare), locale));
  }

  async function handleCopyMarkdown(source: 'header' | 'bar' = 'header') {
    if (!report || isScanning) return;
    trackEvent('share-copy-markdown', { page: 'home', source });
    showToast(
      await copyShareText(
        formatHomeForumMarkdown(report, locale, completedCompare),
        locale,
        m.common.markdownCopied,
      ),
    );
  }

  async function handleCopyBBCode(source: 'header' | 'bar' = 'header') {
    if (!report || isScanning) return;
    trackEvent('share-copy-bbcode', { page: 'home', source });
    showToast(
      await copyShareText(
        formatHomeForumBBCode(report, locale, completedCompare),
        locale,
        m.common.bbcodeCopied,
      ),
    );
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
  isScanning={isScanning}
  ready={!!report && !isScanning}
/>

<main class="report-main flex-1 pt-6 sm:pt-10">
  <div class="mb-5 sm:mb-8 flex flex-col gap-3.5 sm:flex-row sm:items-end sm:justify-between min-w-0">
    <div class="min-w-0">
      <h1 class="report-title text-2xl sm:text-3xl md:text-4xl mb-1.5 sm:mb-2">
        {m.home.titlePrefix}<span class="text-(--radar-400)">{m.home.titleAccent}</span>
      </h1>
      <p class="text-sm text-(--slate-400) leading-relaxed">{m.home.scenarios[scenario].subtitle}</p>
    </div>

    <div
      class="grid grid-cols-2 w-full sm:inline-flex sm:w-auto items-center gap-1 rounded-lg border border-white/10 bg-slate-900/80 p-1 shrink-0"
      role="radiogroup"
      aria-label={m.home.scenarioAria}
      data-nosnippet
    >
      {#each (['strict', 'daily'] as const) as mode}
        {@const active = scenario === mode}
        <button
          type="button"
          role="radio"
          aria-checked={active}
          onclick={() => selectScenario(mode)}
          class="px-3.5 py-1.5 rounded-md text-xs font-medium text-center whitespace-nowrap transition-colors cursor-pointer {active
            ? 'bg-slate-800 text-white shadow-sm ring-1 ring-white/10'
            : 'text-(--slate-400) hover:text-slate-200'}"
        >{m.home.scenarios[mode].label}</button>
      {/each}
    </div>
  </div>

  <div>
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
      <div class="lg:col-span-4">
        <RadarCard
          {locale}
          groups={report?.groups ?? placeholderGroups}
          verdictState={report?.verdict.state ?? 'unknown'}
          riskLabel={report ? riskText(report.riskLevel) : '—'}
          isScanning={isScanning}
          pendingKeys={dnsPending ? ['leak'] : []}
          settledKeys={revealedKeys}
          activeKey={activeDimension}
          scanStageLabel={displayStageLabel}
        />
      </div>
      <div class="lg:col-span-8">
        <DiagnosisCard
          {locale}
          report={report}
          isScanning={isScanning}
          active={activeDimension === 'identity'}
          {scanDiff}
          historyCount={distinctHistoryCount}
          onOpenHistory={() => (historyOpen = true)}
          onCopyPromo={handleCopyPromo}
          onStart={() => runScan('manual')}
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
      <div class="mb-6">
        <IdentityCard
          {locale}
          identity={report?.identity ?? emptyIdentity}
          rtt={report?.rtt}
          isScanning={isScanning}
          idle={!isScanning && !report}
          revealed={ipRevealed}
          settled={revealedKeys.includes('identity')}
          active={activeDimension === 'identity'}
          onToggleReveal={toggleReveal}
          onCopyFeedback={showToast}
          {compareStatus}
          {compareSession}
          {compareUrl}
          {compareCmdOS}
          {compareAutoCopied}
          {compareRemainingSec}
          onStartCompare={startCompare}
          onChangeCompareOS={handleChangeCompareOS}
          onCopyCompareCommand={handleCopyCompareCommand}
          onCloseCompare={handleCloseCompare}
        />
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <ReadoutCard
          {locale}
          title={m.home.groups.consistency}
          icon="globe"
          rows={report?.consistency ?? []}
          state={report?.groups[1]?.state ?? 'unknown'}
          referenceOnly={scenario === 'daily'}
          isScanning={isScanning}
          settled={revealedKeys.includes('consistency')}
          active={activeDimension === 'consistency'}
          skeletonRows={2}
        />
        <ReadoutCard
          {locale}
          title={m.home.groups.leak}
          icon="shield-halved"
          rows={report?.leaks ?? []}
          state={report?.groups[2]?.state ?? 'unknown'}
          isScanning={isScanning}
          settled={revealedKeys.includes('leak')}
          active={activeDimension === 'leak'}
          skeletonRows={3}
        />
        <ReadoutCard
          {locale}
          title={m.home.groups.environment}
          icon="fingerprint"
          rows={report?.environment ?? []}
          state={report?.groups[3]?.state ?? 'unknown'}
          isScanning={isScanning}
          settled={revealedKeys.includes('environment')}
          active={activeDimension === 'environment'}
          skeletonRows={5}
        />
      </div>

      {#if report && !isScanning}
        <div class="mt-7 flex flex-col items-center gap-4" data-nosnippet>
          <ResultShareBar
            {locale}
            capturing={isCapturing}
            onSaveImage={() => handleScreenshot('bar')}
            onCopyText={() => handleCopyText('bar')}
          />
          <FeedbackCard {locale} scanId={report.meta.scanId} />
        </div>
      {/if}
    {/if}
  </div>
</main>

<ReportToast bind:this={toast} suppressed={isCapturing} />

<ShareImageModal
  {locale}
  preview={sharePreview}
  switching={switchingShareLayout}
  onSwitchLayout={handleSwitchShareLayout}
  onClose={() => (sharePreview = null)}
  onFeedback={showToast}
/>

<HistoryDrawer
  {locale}
  open={historyOpen}
  history={scanHistory}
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

{#if isCapturing}
  <div class="fixed inset-0 z-50 pointer-events-none">
    <div class="absolute bottom-8 left-1/2 -translate-x-1/2 w-[320px]">
      <div class="glass-card rounded-lg px-4 py-3">
        <div class="text-xs text-(--slate-300) font-mono">{m.home.captureProgress(Math.round(captureProgress))}</div>
        <div class="mt-2 h-1.5 bg-slate-800 overflow-hidden rounded">
          <div class="h-full transition-all duration-200" style="width:{captureProgress}%; background:var(--radar-400)"></div>
        </div>
      </div>
    </div>
  </div>
{/if}
