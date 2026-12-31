import { onMount } from 'svelte';
import { getMessages, joinList, type Locale } from '../../i18n';
import { trackEvent } from '../../lib/analytics';
import { isAutomatedCrawler } from '../../lib/crawler';
import {
  compareDNS,
  DNSCheckError,
  dnsNetworks,
  dnsProviderGroups,
  measureDNS,
  withDNSAssessment,
  type DNSProgress,
} from '../../lib/dnsCheck';
import { dnsHistory, emptyDNSHistory, type DNSHistory } from '../../lib/dnsHistory';
import { dnsProvider, dnsRegion, dnsVerdictNote, exitUsageLabel, getDnsStatus } from '../../lib/dnsPresentation';
import { detectInAppWebview } from '../../lib/inAppWebview';
import { ipPrivacy } from '../../lib/ipPrivacy.svelte';
import { formatDNSAiPrompt } from '../../lib/dnsAiPrompt';
import { createShareController, type ShareCopySource } from '../../lib/shareController.svelte';
import { copyShareText, formatDNSShareText } from '../../lib/shareSummary';
import type { DNSExit } from '../../lib/types';

export function createDnsController(opts: {
  getLocale: () => Locale;
  showToast: (message: string, tone?: 'ok' | 'error') => void;
}) {
  let m = $derived(getMessages(opts.getLocale()));
  let statusMap = $derived(getDnsStatus(opts.getLocale()));
  let failures = $derived({
    empty: { title: m.dns.failures.emptyTitle, note: m.dns.failures.emptyNote },
    limited: { title: m.dns.failures.failedTitle, note: m.dns.failures.limitedNote },
    unavailable: { title: m.dns.failures.failedTitle, note: m.dns.failures.unavailableNote },
  });

  let history = $state.raw<DNSHistory>(emptyDNSHistory);
  let ready = $state(false);
  let busy = $state(false);
  let failure = $state<'empty' | 'limited' | 'unavailable' | null>(null);
  let pendingExit = $state.raw<DNSExit | null>(null);
  let liveProgress = $state.raw<DNSProgress | null>(null);
  let revealExit = $derived(ipPrivacy.revealed);
  let inAppWebview = $state<string | null>(null);

  const share = createShareController({
    page: 'dns',
    getLocale: opts.getLocale,
    onFeedback: opts.showToast,
  });

  let current = $derived(history.current);
  let networks = $derived(current ? dnsNetworks(current) : null);
  let providers = $derived(networks ? dnsProviderGroups(networks.values(), opts.getLocale()) : []);
  let comparison = $derived(
    current && history.previous && networks
      ? compareDNS(history.previous, current, networks, busy ? 'previous' : 'current', opts.getLocale())
      : null,
  );
  let verdictState = $derived(current && current.verdict ? current.verdict.state : 'unknown');
  let status = $derived(statusMap[verdictState]);
  let error = $derived(failure ? failures[failure] : null);

  let publicDNSAbroad = $derived.by(() => {
    const exitCountry = current && current.exit ? current.exit.country : '';
    if (verdictState !== 'clear' || !exitCountry || providers.length === 0) return false;
    return (
      providers.every((p) => p.type === 'public') &&
      providers.some((p) => p.regions.some((r) => r.country && r.country !== exitCountry))
    );
  });

  let mixedPublicAndIsp = $derived.by(() => {
    const reason = current && current.verdict ? current.verdict.reason : undefined;
    if (verdictState !== 'suspected' || (reason !== 'cross-region-isp' && reason !== 'mainland-carrier' && reason !== 'proxy-isp-bypass')) {
      return null;
    }
    const pubNames = providers.filter((p) => p.type === 'public' && !p.suspect).map((p) => p.name).filter(Boolean);
    const ispNames = providers.filter((p) => p.suspect).map((p) => p.name).filter(Boolean);
    if (pubNames.length === 0 || ispNames.length === 0) return null;
    const locale = opts.getLocale();
    return { pub: joinList(pubNames.slice(0, 2), locale), isp: joinList(ispNames.slice(0, 2), locale) };
  });

  let note = $derived(
    publicDNSAbroad
      ? m.dns.publicDNSAbroadNote
      : mixedPublicAndIsp
        ? m.dns.verdictNote.mixedPublicAndIsp(mixedPublicAndIsp.pub, mixedPublicAndIsp.isp)
        : dnsVerdictNote(
            current ? current.verdict : undefined,
            busy || error ? 'previous' : 'current',
            opts.getLocale(),
            current && current.exit ? current.exit.type : undefined,
          ),
  );

  let flowProviders = $derived(
    providers.map((p) => ({
      name: p.name,
      country: p.regions[0] ? p.regions[0].country : '',
      type: p.type,
      suspect: p.suspect,
      count: p.regions.reduce((sum, r) => sum + r.samples.length, 0),
    })),
  );

  let ecsLeakSubnet = $derived.by(() => {
    const reason = current && current.verdict ? current.verdict.reason : undefined;
    if (verdictState !== 'suspected' || (reason !== 'ecs-cross-region-isp' && reason !== 'ecs-proxy-isp-bypass')) return '';
    for (const p of providers) {
      const hit = p.ecsList.find((e) => e.suspect);
      if (hit) return hit.subnet;
    }
    return '';
  });

  let liveProviders = $derived.by(() => {
    if (!liveProgress || liveProgress.resolvers.length === 0) return [];
    const locale = opts.getLocale();
    const seen = new Map<string, { name: string; region: string }>();
    for (const r of liveProgress.resolvers) {
      const name = dnsProvider(r.isp) || r.isp || r.ip;
      const region = r.country ? dnsRegion(r.country, locale) : '';
      const key = `${name}|${region}`;
      if (!seen.has(key)) seen.set(key, { name, region });
    }
    return [...seen.values()];
  });

  onMount(() => {
    if (isAutomatedCrawler()) { ready = true; return; }
    inAppWebview = detectInAppWebview();
    async function restore() {
      const locale = opts.getLocale();
      try {
        const stored = await dnsHistory();
        const [cur, prev] = await Promise.all([
          stored.current ? withDNSAssessment(stored.current, locale) : null,
          stored.previous ? withDNSAssessment(stored.previous, locale) : null,
        ]);
        history = { current: cur, previous: prev };
      } catch { /* code-guard: allow-empty-catch -- optional history lookup must not block live test */ }
      ready = true;
      const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
      if (!history.current || (nav && nav.type === 'navigate')) await run('auto');
    }
    void restore();
  });

  async function run(mode: 'auto' | 'manual' | 'retest' = 'retest') {
    if (busy || !ready) return;
    if (mode === 'retest') trackEvent('scan-retest', { page: 'dns' });
    else if (mode === 'manual') trackEvent('scan-start', { page: 'dns', trigger: mode });
    busy = true;
    failure = null;
    pendingExit = null;
    liveProgress = null;
    try {
      const result = await measureDNS(
        (exit) => { pendingExit = exit; },
        (progress) => { liveProgress = progress; },
        opts.getLocale(),
      );
      try {
        history = await dnsHistory(result, history.current);
      } catch {
        history = { previous: history.current, current: result };
      }
    } catch (cause) {
      failure = cause instanceof DNSCheckError ? cause.kind : 'unavailable';
    } finally {
      liveProgress = null;
      busy = false;
    }
  }

  function buildSharePayload() {
    if (!current) return null;
    const locale = opts.getLocale();
    const exit = current.exit;
    const hasExit = Boolean(exit && exit.ip);
    return {
      verdictState,
      verdictTitle: status.title,
      note,
      exit,
      exitNetworkName: hasExit && exit ? (dnsProvider(exit.network) || m.common.unknownNetwork) : m.common.unavailable,
      exitRegion: hasExit && exit ? dnsRegion(exit.country, locale) : '',
      exitTypeLabel: hasExit && exit ? exitUsageLabel(exit, locale) : '',
      providers: providers.map((p) => ({
        name: p.name,
        regions: joinList(p.regions.map((r) => dnsRegion(r.country, locale)), locale),
        type: p.type,
        suspect: p.suspect,
      })),
    };
  }

  async function handleScreenshot(source: 'header' | 'bar' = 'header') {
    const payload = buildSharePayload();
    if (!current || busy || !payload) return;
    const item = current;
    const locale = opts.getLocale();
    await share.capture(
      async () => {
        const { renderDNSShareCard } = await import('../../lib/shareCards/dns');
        return renderDNSShareCard({ ...payload, time: item.time, resolverCount: item.resolvers.length, ecsLeakSubnet, locale });
      },
      { prefix: 'detectradar-dns', source },
    );
  }

  async function handleCopyText(source: ShareCopySource = 'header') {
    const payload = buildSharePayload();
    if (!current || busy || !payload) return;
    const text = formatDNSShareText(
      { ...payload, verdict: current.verdict, comparisonSummary: comparison ? comparison.summary : undefined },
      opts.getLocale(),
    );
    await share.copy(text, { source });
  }

  async function handleCopyAiPrompt(source: 'verdict' | 'persisted-hint' = 'verdict') {
    const payload = buildSharePayload();
    if (!current || busy || !payload) return;
    const text = formatDNSAiPrompt(
      {
        ...payload,
        verdict: current.verdict,
        comparisonSummary: comparison ? comparison.summary : undefined,
        ecsLeakSubnet,
        mixedPublicAndIsp: Boolean(mixedPublicAndIsp),
      },
      opts.getLocale(),
    );
    trackEvent('copy-ai-prompt', {
      page: 'dns',
      source,
      reason: current.verdict ? current.verdict.reason : 'unknown',
    });
    opts.showToast(await copyShareText(text, opts.getLocale(), m.dns.page.copyAiPromptCopied));
  }

  return {
    share,
    get m() { return m; },
    get statusMap() { return statusMap; },
    get ready() { return ready; },
    get busy() { return busy; },
    get failure() { return failure; },
    get pendingExit() { return pendingExit; },
    get liveProgress() { return liveProgress; },
    get revealExit() { return revealExit; },
    get inAppWebview() { return inAppWebview; },
    get current() { return current; },
    get providers() { return providers; },
    get comparison() { return comparison; },
    get verdictState() { return verdictState; },
    get status() { return status; },
    get error() { return error; },
    get mixedPublicAndIsp() { return mixedPublicAndIsp; },
    get note() { return note; },
    get flowProviders() { return flowProviders; },
    get ecsLeakSubnet() { return ecsLeakSubnet; },
    get liveProviders() { return liveProviders; },
    run, handleScreenshot, handleCopyText, handleCopyAiPrompt,
    toggleReveal: () => ipPrivacy.toggle(),
  };
}
