import { getMessages, type Locale } from '../../i18n';
import { ApiError, fetchDualStackEndpoint, getBrowserExit, lookupIPProfile } from '../../lib/api';
import { trackEvent } from '../../lib/analytics';
import { isAutomatedCrawler } from '../../lib/crawler';
import { isPublicGlobalIP } from '../../lib/ip';
import { V4_IP_URL, V6_IP_URL } from '../../lib/ipv6Check';
import {
  buildLedgerViewModel,
  buildReputationChecklist,
  extractIPFromInput,
  formatCoordinates,
  formatLocalTime,
  profileFromLiveExit,
  profileFromLookupResponse,
  type IPCheckProfile,
} from '../../lib/ipCheck';
import { ipPrivacy } from '../../lib/ipPrivacy.svelte';
import { isEditableTarget } from '../../lib/safeBrowser';
import { isMobileOrInAppBrowser } from '../../lib/shareImage';
import { createShareController, type ShareLayout } from '../../lib/shareController.svelte';
import { buildRoutingRows, loadRecentFromSession, MAX_RECENT, persistRecent, syncQueryParam } from './ipCheckHelpers';

type DevDemoModule = typeof import('../../lib/devDemo');

export function createIpCheckController(opts: {
  getLocale: () => Locale;
  onFeedback: (msg: string, tone?: 'ok' | 'error') => void;
}) {
  let ready = $state(false);
  let loading = $state(false);
  let inputValue = $state('');
  let inputFocused = $state(false);
  let inputError = $state('');
  let infoNotice = $state('');
  let profile = $state.raw<IPCheckProfile | null>(null);
  let selfV4 = $state.raw<IPCheckProfile | null>(null);
  let selfV6 = $state.raw<IPCheckProfile | null>(null);
  let recentProfiles = $state.raw<IPCheckProfile[]>([]);
  let copiedIP = $state(false);
  let inputEl = $state<HTMLInputElement | null>(null);

  let devDemoMod = $state.raw<DevDemoModule | null>(null);
  let devDemoId = $state<string | null>(null);
  let devDockOpen = $state(false);
  let devDemoTimer: number | null = null;
  let copyTimer: number | null = null;

  const share = createShareController({
    page: 'ip',
    getLocale: opts.getLocale,
    onFeedback: opts.onFeedback,
  });

  let m = $derived(getMessages(opts.getLocale()));
  let ic = $derived(m.ipCheck);
  let revealIP = $derived(ipPrivacy.revealed);
  let selfPrimary = $derived(selfV4 || selfV6);
  let hasDualSelf = $derived(Boolean(selfV4 && selfV6));
  let ledger = $derived(profile ? buildLedgerViewModel(profile, opts.getLocale()) : null);
  let repAudit = $derived(profile ? buildReputationChecklist(profile, opts.getLocale()) : null);
  let coordText = $derived(profile ? formatCoordinates(profile.latitude, profile.longitude) : '');
  let localTimeText = $derived(profile ? formatLocalTime(profile.timezone) : '');
  let routingRows = $derived(profile ? buildRoutingRows(profile, opts.getLocale()) : []);

  function pushRecent(next: IPCheckProfile) {
    const updated = [next, ...recentProfiles.filter((item) => item.ip !== next.ip)].slice(0, MAX_RECENT);
    recentProfiles = updated;
    persistRecent(updated);
  }

  function clearRecent() {
    recentProfiles = profile ? [profile] : [];
    persistRecent(recentProfiles);
  }

  function clearDevTimer() {
    if (devDemoTimer !== null) {
      window.clearTimeout(devDemoTimer);
      devDemoTimer = null;
    }
  }

  async function applyDevPreset(id: string, animate = false, asSelf = false) {
    if (!import.meta.env.DEV) return;
    clearDevTimer();
    const mod = devDemoMod || (await import('../../lib/devDemo'));
    devDemoMod = mod;
    devDemoId = id;
    inputError = '';
    infoNotice = '';
    const commit = () => {
      const next = mod.buildIPDevDemoProfile(id, opts.getLocale(), asSelf);
      profile = next;
      if (asSelf) {
        if (next.ipVersion === 'IPv6') selfV6 = next;
        else {
          selfV4 = next;
          if (!selfV6) selfV6 = mod.buildIPDevDemoSelfV6(opts.getLocale());
        }
      }
      pushRecent(next);
      loading = false;
    };
    if (animate) {
      loading = true;
      devDemoTimer = window.setTimeout(commit, 320);
    } else {
      commit();
    }
  }

  function commitSelfProfile(next: IPCheckProfile) {
    profile = next;
    if (next.ipVersion === 'IPv6') selfV6 = next;
    else selfV4 = next;
    pushRecent(next);
    devDemoId = null;
    loading = false;
    if (!import.meta.env.DEV) {
      const otherUrl = next.ipVersion === 'IPv6' ? V4_IP_URL : V6_IP_URL;
      void fetchDualStackEndpoint(otherUrl, opts.getLocale()).then((res) => {
        if (!res || !isPublicGlobalIP(res.data.ip)) return;
        const other = res.kind === 'lookup'
          ? profileFromLookupResponse({ ...res.data, is_self: true }, opts.getLocale())
          : profileFromLiveExit(res.data, opts.getLocale());
        if (other.ipVersion === 'IPv6' && !selfV6) selfV6 = other;
        else if (other.ipVersion === 'IPv4' && !selfV4) selfV4 = other;
      });
    }
  }

  async function loadCurrentExit() {
    loading = true;
    inputError = '';
    infoNotice = '';
    try {
      const rich = await lookupIPProfile(undefined, opts.getLocale());
      if (rich && rich.ip && isPublicGlobalIP(rich.ip)) {
        commitSelfProfile(profileFromLookupResponse({ ...rich, is_self: true }, opts.getLocale()));
        return;
      }
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
    }
    try {
      const live = await getBrowserExit(opts.getLocale());
      if (live && live.ip && isPublicGlobalIP(live.ip)) {
        commitSelfProfile(profileFromLiveExit(live, opts.getLocale()));
        return;
      }
    } catch (err) {
      if (!(err instanceof ApiError)) throw err;
    }
    if (import.meta.env.DEV) {
      await applyDevPreset('res-native', false, true);
      return;
    }
    loading = false;
    infoNotice = ic.lookupFailed;
  }

  function handleSelectSelfStack(version: 'IPv4' | 'IPv6') {
    const target = version === 'IPv6' ? selfV6 : selfV4;
    if (!target || (profile && profile.ip === target.ip)) return;
    inputValue = '';
    inputError = '';
    infoNotice = '';
    syncQueryParam();
    profile = { ...target, isSelf: true };
    pushRecent(profile);
  }

  async function runLookup(rawTarget: string, track = true) {
    const parsed = extractIPFromInput(rawTarget);
    if (!parsed) {
      inputError = ic.invalidInput;
      if (inputEl) inputEl.focus();
      return;
    }
    if (!parsed.isPublic) {
      inputError = ic.privateInput;
      if (inputEl) inputEl.focus();
      return;
    }
    inputError = '';
    infoNotice = '';
    if (track) trackEvent('scan-start', { page: 'ip', trigger: 'manual' });

    if (selfV4 && selfV4.ip === parsed.ip) {
      profile = { ...selfV4, isSelf: true, checkedAt: Date.now() };
      syncQueryParam();
      pushRecent(profile);
      return;
    }
    if (selfV6 && selfV6.ip === parsed.ip) {
      profile = { ...selfV6, isSelf: true, checkedAt: Date.now() };
      syncQueryParam();
      pushRecent(profile);
      return;
    }

    loading = true;
    try {
      const res = await lookupIPProfile(parsed.ip, opts.getLocale());
      if (res && res.ip) {
        const next = profileFromLookupResponse(res, opts.getLocale());
        profile = next;
        if (next.isSelf) {
          if (next.ipVersion === 'IPv6') selfV6 = next;
          else selfV4 = next;
        }
        devDemoId = null;
        syncQueryParam(next.isSelf ? undefined : next.ip);
        pushRecent(next);
        loading = false;
        return;
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 503) { loading = false; infoNotice = ic.lookupPendingNotice; return; }
      if (err instanceof ApiError && err.status === 400) { loading = false; inputError = ic.privateInput; return; }
      if (!import.meta.env.DEV) { loading = false; infoNotice = ic.lookupFailed; return; }
    }

    if (import.meta.env.DEV) {
      clearDevTimer();
      const mod = devDemoMod || (await import('../../lib/devDemo'));
      devDemoMod = mod;
      devDemoId = mod.resolveIPDevDemoId(parsed.ip) || 'custom';
      devDemoTimer = window.setTimeout(() => {
        const next = mod.lookupIPDevDemoByAddress(parsed.ip, opts.getLocale());
        profile = next;
        syncQueryParam(next.ip);
        pushRecent(next);
        loading = false;
      }, 280);
      return;
    }
    loading = false;
    infoNotice = ic.lookupFailed;
  }

  function handleBackToSelf() {
    inputValue = '';
    inputError = '';
    infoNotice = '';
    syncQueryParam();
    if (selfPrimary) {
      profile = { ...selfPrimary, isSelf: true };
      if (import.meta.env.DEV && devDemoMod) devDemoId = devDemoMod.resolveIPDevDemoId(selfPrimary.ip);
      return;
    }
    void loadCurrentExit();
  }

  function handleSelectRecent(item: IPCheckProfile) {
    if (profile && profile.ip === item.ip) return;
    inputError = '';
    infoNotice = '';
    profile = item;
    if (import.meta.env.DEV && devDemoMod) devDemoId = devDemoMod.resolveIPDevDemoId(item.ip);
  }

  async function handleCopyIP() {
    if (!profile || !profile.ip) return;
    try {
      await navigator.clipboard.writeText(profile.ip);
      copiedIP = true;
      opts.onFeedback(m.common.ipCopied);
      if (copyTimer !== null) window.clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => { copiedIP = false; }, 1600);
    } catch {
      opts.onFeedback(m.common.copyFailedShort, 'error');
    }
  }

  async function handleSaveShareImage(source: 'header' | 'bar' = 'bar') {
    if (!profile || loading) return;
    const current = profile;
    const layout: ShareLayout = isMobileOrInAppBrowser() ? 'portrait' : 'landscape';
    const { renderIPShareCard } = await import('../../lib/shareCards/ip');
    await share.capture(() => renderIPShareCard(current, opts.getLocale(), layout), {
      prefix: layout === 'portrait' ? 'detectradar-ip-card' : 'detectradar-ip',
      source,
      layout,
    });
  }

  async function handleDevPreviewShareImage() {
    if (!profile || loading) return;
    const current = profile;
    const layout: ShareLayout = isMobileOrInAppBrowser() ? 'portrait' : 'landscape';
    const { renderIPShareCard } = await import('../../lib/shareCards/ip');
    await share.openPreview(() => renderIPShareCard(current, opts.getLocale(), layout), {
      prefix: layout === 'portrait' ? 'detectradar-ip-card' : 'detectradar-ip',
      layout,
    });
  }

  async function handleSwitchShareLayout(nextLayout: ShareLayout) {
    if (!profile || loading) return;
    const current = profile;
    const { renderIPShareCard } = await import('../../lib/shareCards/ip');
    await share.switchLayout(
      nextLayout,
      (layout) => renderIPShareCard(current, opts.getLocale(), layout),
      (layout) => (layout === 'portrait' ? 'detectradar-ip-card' : 'detectradar-ip'),
    );
  }

  function handleWindowKeyDown(e: KeyboardEvent) {
    if (
      e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing && share.preview === null &&
      !isEditableTarget(e.target)
    ) {
      e.preventDefault();
      if (inputEl) inputEl.focus();
    }
  }

  function mount() {
    ipPrivacy.sync();
    recentProfiles = loadRecentFromSession();
    ready = true;
    const params = new URLSearchParams(window.location.search);
    const qParam = (params.get('q') || '').trim();
    const demoParam = (params.get('demo') || '').trim();
    const cleanup = () => {
      share.destroy();
      clearDevTimer();
      if (copyTimer !== null) window.clearTimeout(copyTimer);
    };
    if (import.meta.env.DEV) {
      devDockOpen = window.innerWidth >= 768;
      void import('../../lib/devDemo').then(async (mod) => {
        devDemoMod = mod;
        const resolved = mod.resolveIPDevDemoId(demoParam);
        if (resolved) { await applyDevPreset(resolved, false, resolved === 'res-native'); return; }
        if (qParam) { inputValue = qParam; await runLookup(qParam, false); return; }
        await loadCurrentExit();
      });
      return cleanup;
    }
    if (isAutomatedCrawler()) return cleanup;
    if (qParam) { inputValue = qParam; void runLookup(qParam, false); return cleanup; }
    void loadCurrentExit();
    return cleanup;
  }

  return {
    share,
    get ready() { return ready; },
    get loading() { return loading; },
    get inputValue() { return inputValue; },
    set inputValue(v: string) { inputValue = v; },
    get inputFocused() { return inputFocused; },
    set inputFocused(v: boolean) { inputFocused = v; },
    get inputError() { return inputError; },
    set inputError(v: string) { inputError = v; },
    get infoNotice() { return infoNotice; },
    get profile() { return profile; },
    get recentProfiles() { return recentProfiles; },
    get copiedIP() { return copiedIP; },
    get inputEl() { return inputEl; },
    set inputEl(v: HTMLInputElement | null) { inputEl = v; },
    get revealIP() { return revealIP; },
    get hasDualSelf() { return hasDualSelf; },
    get ledger() { return ledger; },
    get repAudit() { return repAudit; },
    get coordText() { return coordText; },
    get localTimeText() { return localTimeText; },
    get routingRows() { return routingRows; },
    get devDemoMod() { return devDemoMod; },
    get devDemoId() { return devDemoId; },
    get devDockOpen() { return devDockOpen; },
    set devDockOpen(v: boolean) { devDockOpen = v; },
    toggleDevSelf() { if (profile) profile = { ...profile, isSelf: !profile.isSelf }; },
    applyDevPreset,
    clearRecent,
    handleSelectSelfStack,
    runLookup,
    handleBackToSelf,
    handleSelectRecent,
    handleCopyIP,
    handleSaveShareImage,
    handleDevPreviewShareImage,
    handleSwitchShareLayout,
    handleWindowKeyDown,
    mount,
  };
}
