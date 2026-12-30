import { buildReport, type ReportModel } from '../../lib/report';
import { safeUpdateCurrentUrl } from '../../lib/safeBrowser';
import { buildSnapshot, type ScanSnapshot } from '../../lib/scanHistory';
import { STAGE_ORDER, type DimensionKey, type ScanStage } from '../../lib/scanOrchestrator';
import type { ShareCardLayout } from '../../lib/shareCards/home';
import { isMobileOrInAppBrowser } from '../../lib/shareImage';
import type { Locale } from '../../i18n';
import type { ScanScenario } from '../../lib/types';

export type DevDemoModule = typeof import('../../lib/devDemo');

interface HomeDevDemoOptions {
  getLocale: () => Locale;
  getScenario: () => ScanScenario;
  getReport: () => ReportModel | null;
  getShareIncludeDiff: () => boolean;
  onResetScan: () => void;
  onApplyState: (state: {
    report: ReportModel;
    isScanning: boolean;
    dnsPending: boolean;
    completedStages: ScanStage[];
    revealedKeys: DimensionKey[];
    scanStage: ScanStage;
  }) => void;
  onPatchStage: (patch: {
    isScanning?: boolean;
    dnsPending?: boolean;
    completedStages?: ScanStage[];
    revealedKeys?: DimensionKey[];
    scanStage?: ScanStage;
  }) => void;
  onRunLiveRetest: () => void;
  onOpenPoster: (layout: ShareCardLayout, render: () => Promise<Blob>) => Promise<void>;
  renderCard: (report: ReportModel, layout: ShareCardLayout, includeDiff: boolean) => Promise<Blob>;
}

export function createHomeDevDemo(opts: HomeDevDemoOptions) {
  let mod = $state.raw<DevDemoModule | null>(null);
  let activeId = $state<string | null>(null);
  let prevId = $state<string | null>(null);
  let dockOpen = $state(false);
  let comparePreview = $state(false);
  let timers: number[] = [];

  function clearTimers() {
    timers.forEach((t) => window.clearTimeout(t));
    timers = [];
  }

  function syncUrl(id: string | null) {
    if (!import.meta.env.DEV) return;
    safeUpdateCurrentUrl((url) => {
      if (id) url.searchParams.set('demo', id);
      else url.searchParams.delete('demo');
    });
  }

  async function apply(id: string | null, animate = false) {
    if (!import.meta.env.DEV) return;
    clearTimers();
    if (!id) {
      activeId = null;
      syncUrl(null);
      opts.onRunLiveRetest();
      return;
    }
    const loaded = mod ?? (await import('../../lib/devDemo'));
    mod = loaded;
    if (activeId && activeId !== id) prevId = activeId;
    activeId = id;
    syncUrl(id);
    opts.onResetScan();
    const locale = opts.getLocale();
    const scenario = opts.getScenario();
    const built = buildReport(loaded.buildDevDemoScan(id, scenario, locale), loaded.buildDevDemoCollectors(id), locale);
    if (!animate) {
      opts.onApplyState({
        report: built,
        isScanning: false,
        dnsPending: false,
        completedStages: [...STAGE_ORDER],
        revealedKeys: ['identity', 'consistency', 'environment', 'leak'],
        scanStage: 'complete',
      });
      return;
    }
    opts.onApplyState({
      report: built,
      isScanning: true,
      dnsPending: true,
      completedStages: [],
      revealedKeys: [],
      scanStage: 'identity',
    });
    const sched = (ms: number, fn: () => void) => { timers.push(window.setTimeout(fn, ms)); };
    sched(380, () => opts.onPatchStage({ completedStages: ['identity'], revealedKeys: ['identity'], scanStage: 'consistency' }));
    sched(820, () => opts.onPatchStage({
      completedStages: ['identity', 'consistency', 'environment'],
      revealedKeys: ['identity', 'consistency', 'environment'],
      scanStage: 'leak',
    }));
    sched(3400, () => opts.onPatchStage({
      dnsPending: false,
      completedStages: [...STAGE_ORDER],
      revealedKeys: ['identity', 'consistency', 'environment', 'leak'],
      scanStage: 'complete',
      isScanning: false,
    }));
  }

  function rebuildForScenario(next: ScanScenario): ReportModel | null {
    if (!import.meta.env.DEV || !activeId || !mod) return null;
    const locale = opts.getLocale();
    return buildReport(mod.buildDevDemoScan(activeId, next, locale), mod.buildDevDemoCollectors(activeId), locale);
  }

  async function previewPoster() {
    const currentReport = opts.getReport();
    if (!import.meta.env.DEV || !currentReport) return;
    const includeDiff = opts.getShareIncludeDiff();
    const layout: ShareCardLayout = isMobileOrInAppBrowser() ? 'portrait' : 'landscape';
    await opts.onOpenPoster(layout, () => opts.renderCard(currentReport, layout, includeDiff));
  }

  function boot(onFallbackLive: () => void) {
    if (!import.meta.env.DEV) {
      onFallbackLive();
      return;
    }
    void import('../../lib/devDemo').then((loaded) => {
      mod = loaded;
      const resolved = loaded.resolveDevDemoId(new URLSearchParams(window.location.search).get('demo'));
      if (resolved) {
        dockOpen = true;
        void apply(resolved, false);
      } else {
        onFallbackLive();
      }
    });
  }

  let prevSnap = $derived.by((): ScanSnapshot | null => {
    const report = opts.getReport();
    if (!import.meta.env.DEV || !comparePreview || !mod || !report) return null;
    const activeCount = report.findings.filter((f) => f.severity !== 'info').length;
    const fallbackPrevId = activeCount === 0 ? 'd-worst' : 'ss-clean';
    const prevPresetId = prevId && prevId !== activeId ? prevId : fallbackPrevId;
    const locale = opts.getLocale();
    const scenario = opts.getScenario();
    const prevReport = buildReport(
      mod.buildDevDemoScan(prevPresetId, scenario, locale),
      mod.buildDevDemoCollectors(prevPresetId),
      locale,
    );
    const snap = buildSnapshot(prevReport);
    return snap ? { ...snap, id: `${snap.id}-prev`, ts: Date.now() - 180_000 } : null;
  });

  return {
    get mod() { return mod; },
    get activeId() { return activeId; },
    get dockOpen() { return dockOpen; },
    set dockOpen(v: boolean) { dockOpen = v; },
    get comparePreview() { return comparePreview; },
    set comparePreview(v: boolean) { comparePreview = v; },
    get prevSnap() { return prevSnap; },
    apply,
    rebuildForScenario,
    previewPoster,
    boot,
    clearTimers,
  };
}
