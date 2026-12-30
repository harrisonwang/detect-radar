import { onMount } from 'svelte';
import { getMessages, type Locale } from '../../i18n';
import { trackEvent } from '../../lib/analytics';
import { isAutomatedCrawler } from '../../lib/crawler';
import { dnsProvider, dnsRegion, exitUsageLabel } from '../../lib/dnsPresentation';
import { detectInAppWebview } from '../../lib/inAppWebview';
import { canonicalIP } from '../../lib/ip';
import { ipPrivacy } from '../../lib/ipPrivacy.svelte';
import { emptyHistory } from '../../lib/recentHistory';
import { createShareController, type ShareCopySource } from '../../lib/shareController.svelte';
import { formatWebRTCShareText } from '../../lib/shareSummary';
import type { DNSExit, WebRTCNetworkInfo } from '../../lib/types';
import {
  compareWebRTC,
  getWebrtcStatus,
  localScopeLabel,
  measureWebRTC,
  webrtcHistory,
  webrtcVerdictNote,
  type WebRTCCheck,
  type WebRTCHistory,
  type WebRTCProgress,
} from '../../lib/webrtcCheck';

export function createWebrtcController(opts: {
  getLocale: () => Locale;
  showToast: (message: string, tone?: 'ok' | 'error') => void;
}) {
  let m = $derived(getMessages(opts.getLocale()));
  let statusMap = $derived(getWebrtcStatus(opts.getLocale()));

  let history = $state.raw<WebRTCHistory>(emptyHistory<WebRTCCheck>());
  let ready = $state(false);
  let busy = $state(false);
  let pendingExit = $state.raw<DNSExit | null>(null);
  let liveProgress = $state.raw<WebRTCProgress | null>(null);
  let revealExit = $derived(ipPrivacy.revealed);
  let inAppWebview = $state<string | null>(null);

  const share = createShareController({
    page: 'webrtc',
    getLocale: opts.getLocale,
    onFeedback: opts.showToast,
  });

  let current = $derived(history.current);
  let comparison = $derived(current && history.previous ? compareWebRTC(history.previous, current, opts.getLocale()) : null);
  let verdict = $derived(current ? current.verdict : undefined);
  let verdictNote = $derived(current ? webrtcVerdictNote(current, opts.getLocale()) : '');
  let status = $derived(verdict ? statusMap[verdict.state] : statusMap.unknown);
  let suspectSet = $derived(new Set((verdict ? verdict.suspectIPs : []).map((ip) => canonicalIP(ip))));

  let publicInfoByIP = $derived.by(() => {
    const map = new Map<string, WebRTCNetworkInfo>();
    const list = current && current.publicCandidates ? current.publicCandidates : [];
    for (const info of list) {
      const key = canonicalIP(info.ip);
      if (key && !map.has(key)) map.set(key, info);
    }
    return map;
  });

  let localScopeByIP = $derived.by(() => {
    const map = new Map<string, WebRTCCheck['candidates'][number]['localScope']>();
    if (!current) return map;
    for (const c of current.candidates) {
      if (c.kind === 'local' && c.localScope && !map.has(c.address)) map.set(c.address, c.localScope);
    }
    return map;
  });

  let removedAll = $derived(comparison ? [...comparison.removedPublicIPs, ...comparison.removedLocalIPs] : []);

  onMount(() => {
    if (isAutomatedCrawler()) { ready = true; return; }
    inAppWebview = detectInAppWebview();
    async function restore() {
      try {
        history = await webrtcHistory();
      } catch { /* code-guard: allow-empty-catch -- optional history lookup must not block live test */ }
      ready = true;
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      const cur = history.current;
      const locale = opts.getLocale();
      if (!cur || (nav && nav.type === 'navigate') || (cur.locale && cur.locale !== locale)) await run('auto');
    }
    void restore();
  });

  async function run(mode: 'auto' | 'manual' | 'retest' = 'retest') {
    if (busy || !ready) return;
    if (mode === 'retest') trackEvent('scan-retest', { page: 'webrtc' });
    else if (mode === 'manual') trackEvent('scan-start', { page: 'webrtc', trigger: mode });
    busy = true;
    pendingExit = null;
    liveProgress = null;
    try {
      const result = await measureWebRTC(
        (exit) => { pendingExit = exit; },
        (progress) => { liveProgress = progress; },
        opts.getLocale(),
      );
      try {
        history = await webrtcHistory(result, history.current);
      } catch {
        history = { previous: history.current, current: result };
      }
    } finally {
      liveProgress = null;
      busy = false;
    }
  }

  function buildSharePayload() {
    if (!current || !verdict) return null;
    const locale = opts.getLocale();
    const exit = current.exit;
    const hasExit = Boolean(exit && exit.ip);
    return {
      verdictState: verdict.state,
      verdictTitle: status.title,
      verdictReason: verdict.reason,
      verdictNote,
      exit,
      exitNetworkName: hasExit && exit ? (dnsProvider(exit.network) || m.common.unknownNetwork) : m.common.unavailable,
      exitRegion: hasExit && exit ? dnsRegion(exit.country, locale) : '',
      exitTypeLabel: hasExit && exit ? exitUsageLabel(exit, locale) : '',
      apiSupported: current.apiSupported,
      publicIPs: current.publicIPs,
      suspectIPs: verdict.suspectIPs,
      localIPs: current.localIPs.map((ip) => ({ ip, scope: localScopeLabel(localScopeByIP.get(ip), locale) })),
      mdnsCount: current.mdnsHosts.length,
      ipv6Global: current.ipv6Global,
    };
  }

  async function handleScreenshot(source: 'header' | 'bar' = 'header') {
    const payload = buildSharePayload();
    if (!current || busy || !payload) return;
    const item = current;
    const locale = opts.getLocale();
    await share.capture(
      async () => {
        const { renderWebRTCShareCard } = await import('../../lib/shareCards/webrtc');
        return renderWebRTCShareCard({ ...payload, time: item.time, locale });
      },
      { prefix: 'detectradar-webrtc', source },
    );
  }

  async function handleCopyText(source: ShareCopySource = 'header') {
    const payload = buildSharePayload();
    if (!current || busy || !payload) return;
    const text = formatWebRTCShareText(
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
    get pendingExit() { return pendingExit; },
    get liveProgress() { return liveProgress; },
    get revealExit() { return revealExit; },
    get inAppWebview() { return inAppWebview; },
    get current() { return current; },
    get comparison() { return comparison; },
    get verdict() { return verdict; },
    get verdictNote() { return verdictNote; },
    get status() { return status; },
    get suspectSet() { return suspectSet; },
    get publicInfoByIP() { return publicInfoByIP; },
    get localScopeByIP() { return localScopeByIP; },
    get removedAll() { return removedAll; },
    run, handleScreenshot, handleCopyText,
    toggleReveal: () => ipPrivacy.toggle(),
  };
}
