import { onMount } from 'svelte';
import { getMessages, type Locale } from '../../i18n';
import { trackEvent } from '../../lib/analytics';
import { isAutomatedCrawler } from '../../lib/crawler';
import { dnsProvider, exitUsageLabel } from '../../lib/dnsPresentation';
import { detectInAppWebview } from '../../lib/inAppWebview';
import { ipPrivacy } from '../../lib/ipPrivacy.svelte';
import {
  compareIPv6,
  getIPv6Status,
  hasExplicitStackEnv,
  ipv6History,
  ipv6MTUAsymmetry,
  ipv6VerdictNote,
  measureIPv6,
  stackRegionLabel,
  type IPv6Check,
  type IPv6History,
  type IPv6Progress,
} from '../../lib/ipv6Check';
import { emptyHistory } from '../../lib/recentHistory';
import { createShareController, type ShareCopySource } from '../../lib/shareController.svelte';
import { formatIPv6ShareText } from '../../lib/shareSummary';

type DevDemoModule = typeof import('../../lib/devDemo');
type IPv6DevDemoId = import('../../lib/devDemo').IPv6DevDemoId;

export function createIpv6Controller(opts: {
  getLocale: () => Locale;
  showToast: (message: string, tone?: 'ok' | 'error') => void;
}) {
  let m = $derived(getMessages(opts.getLocale()));
  let statusMap = $derived(getIPv6Status(opts.getLocale()));

  let history = $state.raw<IPv6History>(emptyHistory<IPv6Check>());
  let ready = $state(false);
  let busy = $state(false);
  let transientBothFailed = $state(false);
  let liveProgress = $state.raw<IPv6Progress | null>(null);
  let revealExit = $derived(ipPrivacy.revealed);
  let inAppWebview = $state<string | null>(null);
  let devDemoMod = $state.raw<DevDemoModule | null>(null);
  let devDemoId = $state<IPv6DevDemoId | null>(null);
  let devDockOpen = $state(false);

  const share = createShareController({
    page: 'ipv6',
    getLocale: opts.getLocale,
    onFeedback: opts.showToast,
  });

  let current = $derived(history.current);
  let comparison = $derived(current && history.previous ? compareIPv6(history.previous, current, opts.getLocale()) : null);
  let verdict = $derived(current ? current.verdict : undefined);
  let verdictNote = $derived(current && verdict ? ipv6VerdictNote(verdict, current.v4, current.v6, opts.getLocale()) : '');
  let mtuAsym = $derived(current ? ipv6MTUAsymmetry(current.v4, current.v6) : null);
  let status = $derived(verdict ? statusMap[verdict.state] : statusMap.unknown);

  onMount(() => {
    if (isAutomatedCrawler()) { ready = true; return; }
    inAppWebview = detectInAppWebview();
    async function restore() {
      if (import.meta.env.DEV && !hasExplicitStackEnv) {
        devDockOpen = window.innerWidth >= 768;
        const mod = await import('../../lib/devDemo');
        devDemoMod = mod;
        const params = new URLSearchParams(window.location.search);
        devDemoId = mod.resolveIpv6DevDemoId(params.get('demo')) || 'matched-dual';
      }
      try {
        history = await ipv6History();
      } catch { /* code-guard: allow-empty-catch -- optional history lookup must not block live test */ }
      ready = true;
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const cur = history.current;
      const locale = opts.getLocale();
      if (!cur || (import.meta.env.DEV && devDemoId) || (nav && nav.type === 'navigate') || (cur.locale && cur.locale !== locale)) await run('auto');
    }
    void restore();
  });

  async function applyDevPreset(id: string) {
    if (!import.meta.env.DEV || !devDemoMod || busy || !ready) return;
    const resolved = devDemoMod.resolveIpv6DevDemoId(id);
    if (!resolved) return;
    devDemoId = resolved;
    await run('dev');
  }

  async function run(mode: 'auto' | 'manual' | 'retest' | 'dev' = 'retest') {
    if (busy || !ready) return;
    if (mode === 'retest') trackEvent('scan-retest', { page: 'ipv6' });
    else if (mode === 'manual') trackEvent('scan-start', { page: 'ipv6', trigger: mode });
    busy = true;
    transientBothFailed = false;
    liveProgress = null;
    try {
      const onProgress = (progress: IPv6Progress) => { liveProgress = progress; };
      const result =
        import.meta.env.DEV && devDemoMod && devDemoId && !hasExplicitStackEnv
          ? await devDemoMod.measureIpv6DevDemo(devDemoId, onProgress, opts.getLocale())
          : await measureIPv6(onProgress, {}, opts.getLocale());
      if (result.verdict.reason === 'both-failed' && history.current && history.current.verdict.reason !== 'both-failed') {
        transientBothFailed = true;
      } else {
        try {
          history = await ipv6History(result, history.current);
        } catch {
          history = { previous: history.current, current: result };
        }
      }
    } finally {
      liveProgress = null;
      busy = false;
    }
  }

  function buildSharePayload() {
    if (!current || !verdict) return null;
    const locale = opts.getLocale();
    const { v4, v6 } = current;
    return {
      verdictState: verdict.state,
      verdictTitle: status.title,
      verdictReason: verdict.reason,
      verdictNote,
      v4,
      v4NetworkName: v4 && v4.ip ? (dnsProvider(v4.network) || m.common.unknownNetwork) : m.ipv6.page.unreachableShort,
      v4Region: v4 && v4.ip ? stackRegionLabel(v4, locale) : '',
      v4TypeLabel: v4 && v4.ip ? exitUsageLabel(v4, locale) : '',
      v6,
      v6NetworkName: v6 && v6.ip ? (dnsProvider(v6.network) || m.common.unknownNetwork) : m.ipv6.page.unreachableShort,
      v6Region: v6 && v6.ip ? stackRegionLabel(v6, locale) : '',
      v6TypeLabel: v6 && v6.ip ? exitUsageLabel(v6, locale) : '',
    };
  }

  function prepareCardRender() {
    const payload = buildSharePayload();
    if (!current || busy || !payload) return null;
    const item = current;
    const locale = opts.getLocale();
    return async () => {
      const { renderIPv6ShareCard } = await import('../../lib/shareCards/ipv6');
      return renderIPv6ShareCard({ ...payload, time: item.time, locale });
    };
  }

  async function handleScreenshot(source: 'header' | 'bar' = 'header') {
    const render = prepareCardRender();
    if (!render) return;
    await share.capture(render, { prefix: 'detectradar-ipv6', source });
  }

  async function handleDevPreviewShareImage() {
    const render = prepareCardRender();
    if (!render) return;
    await share.openPreview(render, { prefix: 'detectradar-ipv6' });
  }

  async function handleCopyText(source: ShareCopySource = 'header') {
    const payload = buildSharePayload();
    if (!current || busy || !payload) return;
    const text = formatIPv6ShareText(
      { ...payload, comparisonSummary: comparison ? comparison.summary : undefined },
      opts.getLocale(),
    );
    await share.copy(text, { source });
  }

  return {
    share,
    get m() { return m; },
    get statusMap() { return statusMap; },
    get ready() { return ready; },
    get busy() { return busy; },
    get transientBothFailed() { return transientBothFailed; },
    get liveProgress() { return liveProgress; },
    get revealExit() { return revealExit; },
    get inAppWebview() { return inAppWebview; },
    get current() { return current; },
    get comparison() { return comparison; },
    get verdict() { return verdict; },
    get verdictNote() { return verdictNote; },
    get mtuAsym() { return mtuAsym; },
    get status() { return status; },
    get devDemoMod() { return devDemoMod; },
    get devDemoId() { return devDemoId; },
    get devDockOpen() { return devDockOpen; },
    set devDockOpen(v: boolean) { devDockOpen = v; },
    run, applyDevPreset, handleScreenshot, handleDevPreviewShareImage, handleCopyText,
    toggleReveal: () => ipPrivacy.toggle(),
  };
}
