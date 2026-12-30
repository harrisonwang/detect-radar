import { onMount } from 'svelte';
import { getMessages, type Locale } from '../../i18n';
import * as api from '../../lib/api';
import { trackEvent } from '../../lib/analytics';
import { collectDNSLeak } from '../../lib/collectors/leaks';
import { consumeQueryCompareCode } from '../../lib/compareCommand';
import { createCompareController } from '../../lib/compareController.svelte';
import { isAutomatedCrawler } from '../../lib/crawler';
import { detectInAppWebview } from '../../lib/inAppWebview';
import { ipPrivacy } from '../../lib/ipPrivacy.svelte';
import { BLIP_FINDINGS, QUADRANT_SECTION_ID, blipIdsForFinding, scrollToAndFlash } from '../../lib/radarLinks';
import type { RadarQuadrantId } from '../../lib/radarSolver';
import { buildReport, type ReportModel } from '../../lib/report';
import { isRetestShortcut, prefersReducedMotion, safeLocalGet, safeLocalSet } from '../../lib/safeBrowser';
import {
  buildSnapshot,
  computeScanDiff,
  isPositiveScanImprovement,
  loadScanHistory,
  snapshotBlips,
  snapshotGrade,
  upsertScanSnapshot,
  type ScanSnapshot,
} from '../../lib/scanHistory';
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
} from '../../lib/scanOrchestrator';
import type { ShareCardLayout } from '../../lib/shareCards/home';
import { createShareController, type ShareCopySource } from '../../lib/shareController.svelte';
import { isMobileOrInAppBrowser } from '../../lib/shareImage';
import { formatHomeForumBBCode, formatHomeForumMarkdown, formatHomeShareText } from '../../lib/shareSummary';
import type {
  DNSLeakTestResponse,
  FeedbackCategory,
  RadarChannelKey,
  ScanResponse,
  ScanScenario,
} from '../../lib/types';
import { createHomeDevDemo } from './createHomeDevDemo.svelte';

const SCENARIO_KEY = 'detectradar:scenario';
const RECENT_RETEST_WINDOW_MS = 60 * 60 * 1000;

export function createHomeController(opts: {
  getLocale: () => Locale;
  showToast: (message: string, tone?: 'ok' | 'error') => void;
  dismissToast: () => void;
}) {
  let m = $derived(getMessages(opts.getLocale()));
  let emptyIdentity = $derived(createEmptyIdentity(opts.getLocale()));

  let report = $state<ReportModel | null>(null);
  let scenario = $state<ScanScenario>('strict');
  let isScanning = $state(true);
  let retesting = $state(false);
  let scanError = $state<string | null>(null);
  let dnsPending = $state(true);
  let ipRevealed = $derived(ipPrivacy.revealed);
  let inAppWebview = $state<string | null>(null);
  let scanStage = $state<ScanStage>('identity');
  let completedStages = $state<ScanStage[]>([]);
  let revealedKeys = $state<DimensionKey[]>([]);
  let revealTimers: number[] = [];
  let lastSignals: ScanSignals | null = null;
  let lastScanResp: ScanResponse | null = null;
  let scanHistory = $state<ScanSnapshot[]>([]);
  let shareIncludeDiff = $state(true);
  let lastShareScanId = '';
  let feedbackOpen = $state(false);
  let lastScanTrigger = $state<'auto' | 'manual' | 'retest'>('auto');
  let scanStartedAt = $state(Date.now());

  const compare = createCompareController({
    page: 'home',
    getLocale: opts.getLocale,
    onFeedback: opts.showToast,
  });

  const share = createShareController({
    page: 'home',
    getLocale: opts.getLocale,
    onFeedback: opts.showToast,
    onBeforeCapture: opts.dismissToast,
    trackProgress: true,
  });

  const clearRevealTimers = () => {
    revealTimers.forEach((timer) => window.clearTimeout(timer));
    revealTimers = [];
  };

  const cardPrefix = (layout: ShareCardLayout) => (layout === 'portrait' ? 'detectradar-card' : 'detectradar');

  async function renderHomeCard(currentReport: ReportModel, layout: ShareCardLayout, withDiff = shareIncludeDiff): Promise<Blob> {
    const { renderShareCard } = await import('../../lib/shareCards/home');
    return renderShareCard(currentReport, {
      locale: opts.getLocale(),
      terminalCompare: compare.completed,
      scanDiff: withDiff ? eligibleShareDiff : null,
      layout,
    });
  }

  const dev = createHomeDevDemo({
    getLocale: opts.getLocale, getScenario: () => scenario,
    getReport: () => report, getShareIncludeDiff: () => shareIncludeDiff,
    onResetScan: () => { clearRevealTimers(); compare.reset(); scanError = null; },
    onApplyState: (s) => {
      report = s.report; isScanning = s.isScanning; dnsPending = s.dnsPending;
      completedStages = s.completedStages; revealedKeys = s.revealedKeys; scanStage = s.scanStage;
    },
    onPatchStage: (p) => {
      if (p.isScanning !== undefined) isScanning = p.isScanning;
      if (p.dnsPending !== undefined) dnsPending = p.dnsPending;
      if (p.completedStages) completedStages = p.completedStages;
      if (p.revealedKeys) revealedKeys = p.revealedKeys;
      if (p.scanStage) scanStage = p.scanStage;
    },
    onRunLiveRetest: () => { void runScan('retest'); },
    onOpenPoster: (layout, render) => share.openPreview(render, { prefix: cardPrefix(layout), layout }),
    renderCard: renderHomeCard,
  });

  let currentSnapshot = $derived(report && !isScanning ? buildSnapshot(report) : null);
  let effectiveHistory = $derived(dev.prevSnap && currentSnapshot ? [currentSnapshot, dev.prevSnap] : scanHistory);
  let scanDiff = $derived(computeScanDiff(currentSnapshot, effectiveHistory, scenario));
  let eligibleShareDiff = $derived(isPositiveScanImprovement(scanDiff) ? scanDiff : null);
  let shareDiffToggleLabel = $derived.by(() => {
    if (!eligibleShareDiff) return undefined;
    const sm = m.common.shareModal;
    if (eligibleShareDiff.gradeChanged && eligibleShareDiff.prevGrade !== '?' && eligibleShareDiff.currentGrade !== '?') {
      return sm.includeDiffGrade(`${eligibleShareDiff.prevGrade} → ${eligibleShareDiff.currentGrade}`);
    }
    return sm.includeDiff;
  });
  $effect(() => {
    const id = report ? report.meta.scanId : '';
    if (id && id !== lastShareScanId) {
      lastShareScanId = id;
      shareIncludeDiff = true;
    }
  });
  let radarGhostSnap = $derived.by((): ScanSnapshot | null => {
    if (import.meta.env.DEV && dev.activeId) return dev.prevSnap;
    const prev = isScanning ? (scanHistory[0] ?? null) : (scanDiff ? scanDiff.prev : null);
    if (!prev) return null;
    if (lastScanTrigger !== 'auto') return prev;
    return scanStartedAt - prev.ts <= RECENT_RETEST_WINDOW_MS ? prev : null;
  });
  let radarPrevBlips = $derived(radarGhostSnap ? snapshotBlips(radarGhostSnap, scenario) : []);
  let radarHasPrevScan = $derived(Boolean(radarGhostSnap && snapshotGrade(radarGhostSnap, scenario) !== '?'));
  let scanStageLabel = $derived(m.home.stages[scanStage] || m.home.stages.complete);
  let displayStageLabel = $derived(
    isScanning
      ? scanStage === 'analysis' && dnsPending && report ? m.home.stages.leak : scanStageLabel
      : dnsPending ? m.home.stages.leak : '',
  );
  let activeDimension = $derived(
    isScanning
      ? scanStage === 'analysis' && dnsPending && report ? 'leak' : scanStage === 'analysis' ? null : scanStage
      : dnsPending ? 'leak' : null,
  );

  function channelStateOf(key: RadarChannelKey) {
    const found = report ? report.channels.find((c) => c.key === key) : undefined;
    return found ? found.state : 'unknown';
  }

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
    const finding = report ? report.findings.find((f) => ids.includes(f.id)) : undefined;
    trackEvent('radar-locate', {
      page: 'home',
      source: target.blipId ? 'blip' : 'quadrant',
      target: target.blipId || target.quadrant,
      dest: finding ? 'finding' : 'section',
    });
    if (finding) { locateRequest = { findingId: finding.id, nonce: ++locateNonce }; return; }
    const section = document.getElementById(QUADRANT_SECTION_ID[target.quadrant]);
    const card = section ? section.querySelector<HTMLElement>('.glass-card') : null;
    scrollToAndFlash(section, card || section);
  }

  function completeStage(stage: ScanStage) {
    if (completedStages.includes(stage)) return;
    completedStages = [...completedStages, stage];
    const next = STAGE_ORDER.find((key) => !completedStages.includes(key));
    if (next) scanStage = next;
  }

  function queueReadyReveals() {
    const order: DimensionKey[] = ['identity', 'consistency', 'environment'];
    order.forEach((key, index) => {
      if (!completedStages.includes(key)) return;
      revealTimers = [...revealTimers, window.setTimeout(() => {
        if (!report || revealedKeys.includes(key)) return;
        revealedKeys = [...revealedKeys, key];
        scanStage = key;
      }, 120 + index * 170)];
    });
    revealTimers = [
      ...revealTimers,
      window.setTimeout(() => { if (isScanning && dnsPending) scanStage = 'analysis'; }, 120 + order.length * 170),
    ];
  }

  function recordScanSnapshot(snap: ScanSnapshot) {
    if (import.meta.env.DEV && (dev.activeId || snap.id.startsWith('dev-demo-'))) return;
    const diff = computeScanDiff(snap, scanHistory, scenario);
    if (diff && snap.ts > diff.prev.ts && snap.ts - diff.prev.ts <= RECENT_RETEST_WINDOW_MS) {
      const resolvedLeaks = diff.resolvedFindings.filter(
        (id) => id === 'dns-leak' || id === 'webrtc-leak' || id === 'ipv6-leak',
      );
      const resolved_leak =
        resolvedLeaks.length === 0 ? 'none' : resolvedLeaks.length === 1 ? resolvedLeaks[0].replace('-leak', '') : 'multi';
      const still_leaked = snap.leaks.dns === 'leak' || snap.leaks.webrtc === 'leak' || snap.leaks.ipv6 === 'leak';
      trackEvent('scan-outcome-diff', {
        ip_changed: diff.ipChanged,
        outcome: diff.gradeImproved ? 'improved' : diff.gradeWorsened ? 'worsened' : 'same',
        resolved_leak,
        still_leaked,
      });
    }
    scanHistory = upsertScanSnapshot(scanHistory, snap);
  }

  async function enrichDNS(dnsTest?: DNSLeakTestResponse) {
    const scanId = report ? report.meta.scanId : '';
    const locale = opts.getLocale();
    const dns = await collectDNSLeak(scanId, locale, { initialTest: dnsTest, includeScan: true, scenario });
    if (!report || !scanId || dns.status !== 'success' || !dns.data || dns.data.resolvers.length === 0) return;
    let updated = dns.scan;
    if (!updated) {
      try {
        updated = await api.getScan(scanId, scenario, locale);
      } catch (err) {
        if (err instanceof api.ApiError) return;
        throw err;
      }
    }
    if (report && report.meta.scanId === scanId && lastSignals) {
      lastSignals.collectors.leaks.dns = { status: dns.status, data: dns.data, timing: dns.timing };
      lastScanResp = updated;
      report = buildReport({ ...updated, scenario }, lastSignals.collectors, locale);
    }
  }

  async function runScan(mode: 'auto' | 'manual' | 'retest' = 'retest') {
    if (import.meta.env.DEV && dev.activeId) { await dev.apply(dev.activeId, true); return; }
    if (mode === 'retest') trackEvent('scan-retest', { page: 'home' });
    else if (mode === 'manual') trackEvent('scan-start', { page: 'home', trigger: mode });
    lastScanTrigger = mode;
    scanStartedAt = Date.now();
    compare.reset();
    retesting = mode === 'retest' && report !== null;
    isScanning = true;
    scanError = null;
    dnsPending = true;
    if (!retesting) report = null;
    clearRevealTimers();
    completedStages = [];
    revealedKeys = [];
    scanStage = 'identity';
    const locale = opts.getLocale();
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
      clearRevealTimers();
      ALL_DIMENSIONS.forEach((key) => { if (!revealedKeys.includes(key)) revealedKeys = [...revealedKeys, key]; });
      scanStage = 'leak';
      if (!prefersReducedMotion()) await new Promise<void>((resolve) => window.setTimeout(resolve, 200));
      completeStage('analysis');
      scanStage = 'complete';
      isScanning = false;
      if (report) { const snap = buildSnapshot(report); if (snap) recordScanSnapshot(snap); }
    } catch (err) {
      clearRevealTimers();
      const msg = friendlyScanError(err, locale);
      scanError = msg;
      report = null;
      retesting = false;
      dnsPending = false;
      opts.showToast(msg, 'error');
      isScanning = false;
      scanStage = 'complete';
    }
  }

  async function selectScenario(next: ScanScenario) {
    if (scenario === next) return;
    scenario = next;
    safeLocalSet(SCENARIO_KEY, next);
    trackEvent('scenario-switch', { to: next });
    const rebuilt = dev.rebuildForScenario(next);
    if (rebuilt) { report = rebuilt; return; }
    if (lastScanResp && lastSignals) {
      report = buildReport({ ...lastScanResp, scenario: next }, lastSignals.collectors, opts.getLocale());
    }
  }

  async function handleCopyPromo(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      opts.showToast(m.home.diagnosis.promoCopied(code));
    } catch {
      opts.showToast(m.common.copyFailedShort, 'error');
    }
  }

  async function submitFeedback(payload: { category: FeedbackCategory; note?: string; replyEmail?: string }) {
    if (!report) return;
    await api.submitScanFeedback(report.meta.scanId, payload.category, payload.note, payload.replyEmail, opts.getLocale());
  }

  function handleGlobalKeydown(e: KeyboardEvent) {
    const canRun = !isScanning && compare.status !== 'waiting' && share.preview === null;
    if (isRetestShortcut(e, canRun)) {
      e.preventDefault();
      void runScan('retest');
    }
  }

  async function handleToggleShareDiff() {
    if (!report || !eligibleShareDiff || share.switchingLayout) return;
    const next = !shareIncludeDiff;
    shareIncludeDiff = next;
    const currentReport = report;
    trackEvent('share-diff-toggle', { page: 'home', enabled: next });
    await share.rerenderPreview((layout) => renderHomeCard(currentReport, layout, next), cardPrefix);
  }

  async function handleScreenshot(source: 'header' | 'bar' = 'header') {
    if (!report) return;
    const currentReport = report;
    const layout: ShareCardLayout = isMobileOrInAppBrowser() ? 'portrait' : 'landscape';
    await share.capture(() => renderHomeCard(currentReport, layout), { prefix: cardPrefix(layout), source, layout });
  }

  async function handleSwitchShareLayout(nextLayout: ShareCardLayout) {
    if (!report) return;
    const currentReport = report;
    await share.switchLayout(nextLayout, (layout) => renderHomeCard(currentReport, layout), cardPrefix);
  }

  async function handleCopyText(source: ShareCopySource = 'header') {
    if (!report || isScanning) return;
    await share.copy(formatHomeShareText(report, opts.getLocale(), compare.completed), { source, event: 'share-copy-text' });
  }

  async function handleCopyMarkdown(source: 'header' | 'bar' = 'header') {
    if (!report || isScanning) return;
    await share.copy(formatHomeForumMarkdown(report, opts.getLocale(), compare.completed), {
      source, event: 'share-copy-markdown', successMsg: m.common.markdownCopied,
    });
  }

  async function handleCopyBBCode(source: 'header' | 'bar' = 'header') {
    if (!report || isScanning) return;
    await share.copy(formatHomeForumBBCode(report, opts.getLocale(), compare.completed), {
      source, event: 'share-copy-bbcode', successMsg: m.common.bbcodeCopied,
    });
  }

  onMount(() => {
    scanHistory = loadScanHistory();
    if (safeLocalGet(SCENARIO_KEY) === 'daily') scenario = 'daily';
    inAppWebview = detectInAppWebview();
    if (isAutomatedCrawler()) { isScanning = false; dnsPending = false; scanStage = 'complete'; return; }
    const queryCompareCode = consumeQueryCompareCode();
    if (queryCompareCode) void compare.hydrate(queryCompareCode);
    dev.boot(() => { void runScan('auto'); });
    const onPageShow = (e: PageTransitionEvent) => { if (e.persisted) void runScan('auto'); };
    const onVisibilityChange = () => { compare.onVisibilityChange(); };
    window.addEventListener('pageshow', onPageShow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      dev.clearTimers();
      clearRevealTimers();
      compare.destroy();
      share.destroy();
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  });

  return {
    compare, share,
    get m() { return m; }, get emptyIdentity() { return emptyIdentity; },
    get report() { return report; }, get scenario() { return scenario; },
    get isScanning() { return isScanning; }, get retesting() { return retesting; },
    get scanError() { return scanError; }, get dnsPending() { return dnsPending; },
    get ipRevealed() { return ipRevealed; }, get inAppWebview() { return inAppWebview; },
    get revealedKeys() { return revealedKeys; }, get scanDiff() { return scanDiff; },
    get shareIncludeDiff() { return shareIncludeDiff; },
    get shareDiffToggleLabel() { return shareDiffToggleLabel; },
    get feedbackOpen() { return feedbackOpen; }, set feedbackOpen(v: boolean) { feedbackOpen = v; },
    get radarPrevBlips() { return radarPrevBlips; }, get radarHasPrevScan() { return radarHasPrevScan; },
    get displayStageLabel() { return displayStageLabel; }, get activeDimension() { return activeDimension; },
    get linkedFindingIds() { return linkedFindingIds; }, get findingFocusBlip() { return findingFocusBlip; },
    get locateRequest() { return locateRequest; },
    set radarFocusBlip(v: string | null) { radarFocusBlip = v; },
    set hoveredFindingId(v: string | null) { hoveredFindingId = v; },
    get devDemoMod() { return dev.mod; }, get devDemoId() { return dev.activeId; },
    get devDockOpen() { return dev.dockOpen; }, set devDockOpen(v: boolean) { dev.dockOpen = v; },
    get devComparePreview() { return dev.comparePreview; }, set devComparePreview(v: boolean) { dev.comparePreview = v; },
    channelStateOf, locateFromRadar, runScan, selectScenario, handleCopyPromo,
    toggleReveal: () => ipPrivacy.toggle(),
    openFeedback: () => { feedbackOpen = true; trackEvent('feedback-open', { source: 'diagnosis', locale: opts.getLocale() }); },
    submitFeedback, handleGlobalKeydown, applyDevDemo: dev.apply, previewDevPoster: dev.previewPoster,
    handleToggleShareDiff, handleScreenshot, handleSwitchShareLayout,
    handleCopyText, handleCopyMarkdown, handleCopyBBCode,
  };
}
