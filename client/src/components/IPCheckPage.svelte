<script lang="ts">
  import { onMount } from 'svelte';
  import { apiLang, getMessages, isChineseLocale, localePath, type Locale } from '../i18n';
  import Icon from './Icon.svelte';
  import IPGeoMiniMap from './IPGeoMiniMap.svelte';
  import AppHeader from './report/AppHeader.svelte';
  import ReportToast from './report/ReportToast.svelte';
  import ResultShareBar from './report/ResultShareBar.svelte';
  import ShareImageModal from './report/ShareImageModal.svelte';
  import { ApiError, getBrowserExit, lookupIPProfile } from '../lib/api';
  import { trackEvent } from '../lib/analytics';
  import { isAutomatedCrawler } from '../lib/crawler';
  import { isPublicGlobalIP } from '../lib/ip';
  import { V4_IP_URL, V6_IP_URL } from '../lib/ipv6Check';
  import {
    buildLedgerViewModel,
    buildReputationChecklist,
    extractIPFromInput,
    formatBgpFootprint,
    formatCheckedDate,
    formatCoordinates,
    formatLocalTime,
    formatRirLabel,
    profileFromLiveExit,
    profileFromLookupResponse,
    type IPCheckProfile,
    type IPCheckTone,
    type LedgerTone,
  } from '../lib/ipCheck';
  import { displayIP } from '../lib/ipDisplay';
  import { ipPrivacy } from '../lib/ipPrivacy.svelte';
  import { isMobileOrInAppBrowser } from '../lib/shareImage';
  import { createShareController, type ShareLayout } from '../lib/shareController.svelte';
  import type { IPIntel, IPLookupResponse } from '../lib/types';

  interface Props {
    locale?: Locale;
  }
  let { locale = 'zh-CN' }: Props = $props();

  let m = $derived(getMessages(locale));
  let ic = $derived(m.ipCheck);
  let ld = $derived(ic.ledger);
  let dt = $derived(ic.detail);

  const RECENT_KEY = 'detectradar:ip_check_recent:v1';
  const MAX_RECENT = 6;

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
  let toast: ReturnType<typeof ReportToast> | undefined = $state();
  let revealIP = $derived(ipPrivacy.revealed);

  // DEV-only simulation state (tree-shaken in production builds)
  type DevDemoModule = typeof import('../lib/devDemo');
  let devDemoMod = $state.raw<DevDemoModule | null>(null);
  let devDemoId = $state<string | null>(null);
  let devDockOpen = $state(false);
  let devDemoTimer: number | null = null;
  let copyTimer: number | null = null;

  const share = createShareController({
    page: 'ip',
    getLocale: () => locale,
    onFeedback: (msg, tone) => toast?.show(msg, tone),
  });

  const TONE_COLOR: Record<IPCheckTone, string> = {
    clean: 'var(--sig)',
    neutral: '#cbd5e1',
    caution: 'var(--warn)',
    flagged: 'var(--leak)',
  };

  const TONE_SOFT: Record<IPCheckTone, string> = {
    clean: 'var(--sig-soft)',
    neutral: 'rgba(148, 163, 184, 0.16)',
    caution: 'var(--warn-soft)',
    flagged: 'var(--leak-soft)',
  };

  const LEDGER_TONE_CLASS: Record<LedgerTone, string> = {
    neutral: 'text-(--slate-200) font-normal',
    muted: 'text-(--slate-400) font-normal',
    good: 'text-emerald-300 font-medium',
    warn: 'text-(--warn) font-medium',
    leak: 'text-(--leak) font-medium',
    info: 'text-(--info) font-medium',
  };

  let selfPrimary = $derived(selfV4 ?? selfV6);
  let hasDualSelf = $derived(Boolean(selfV4 && selfV6));
  let ledger = $derived(profile ? buildLedgerViewModel(profile, locale) : null);
  let repAudit = $derived(profile ? buildReputationChecklist(profile, locale) : null);
  let coordText = $derived(profile ? formatCoordinates(profile.latitude, profile.longitude) : '');
  let localTimeText = $derived(profile ? formatLocalTime(profile.timezone) : '');

  interface RoutingRow {
    id: string;
    label: string;
    value: string;
    sub?: string;
    mono?: boolean;
    tone?: LedgerTone;
  }

  let routingRows = $derived.by((): RoutingRow[] => {
    if (!profile) return [];
    const rows: RoutingRow[] = [];
    if (profile.cidr) {
      rows.push({
        id: 'cidr',
        label: dt.cidrLabel,
        value: profile.cidr,
        mono: true,
        tone: 'neutral',
      });
    }
    if (profile.asn || profile.orgName || profile.operator) {
      const org = profile.orgName || profile.operator;
      rows.push({
        id: 'asn',
        label: dt.asnLabel,
        value: profile.asn ? (org ? `${profile.asn} · ${org}` : profile.asn) : org,
        sub: profile.asnDomain || undefined,
        tone: 'neutral',
      });
    }
    if (profile.asnRole && profile.asnRole !== 'unknown') {
      rows.push({
        id: 'role',
        label: dt.roleLabel,
        value: dt.roles[profile.asnRole] ?? dt.roles.unknown,
        tone: 'neutral',
      });
    }
    if (profile.registrant?.name) {
      const same = Boolean(profile.registrant.sameAsAsn);
      const regMeta = [profile.registrant.domain, profile.registrant.country]
        .filter(Boolean)
        .join(' · ');
      rows.push({
        id: 'registrant',
        label: dt.registrantLabel,
        value: same ? dt.sameAsAsn : profile.registrant.name,
        sub: regMeta || undefined,
        tone: same ? 'muted' : profile.origin === 'leased' ? 'warn' : 'neutral',
      });
    }
    const rirLabel = formatRirLabel(profile.rir);
    const regCC = (profile.registryCountry || '').trim().toUpperCase();
    if (rirLabel || regCC) {
      const rirParts = [rirLabel, regCC ? dt.rirRegCountry(regCC) : ''].filter(Boolean);
      rows.push({
        id: 'rir',
        label: dt.rirLabel,
        value: rirParts.join(' · '),
        tone: 'neutral',
      });
    }
    const bgpText = formatBgpFootprint(profile.bgp, locale);
    if (bgpText) {
      rows.push({
        id: 'bgp',
        label: dt.bgpScaleLabel,
        value: bgpText,
        mono: true,
        tone: 'muted',
      });
    }
    return rows;
  });

  function countryFlag(code?: string): string {
    if (!code || code.length !== 2) return '';
    const cc = code.toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) return '';
    return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
  }

  function loadRecentFromSession(): IPCheckProfile[] {
    try {
      const raw = window.sessionStorage.getItem(RECENT_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((x): x is IPCheckProfile => Boolean(x && typeof x.ip === 'string')).slice(0, MAX_RECENT);
    } catch {
      return [];
    }
  }

  function persistRecent(list: IPCheckProfile[]) {
    try {
      window.sessionStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, MAX_RECENT)));
    } catch {
    }
  }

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
    const mod = devDemoMod ?? (await import('../lib/devDemo'));
    devDemoMod = mod;
    devDemoId = id;
    inputError = '';
    infoNotice = '';

    const commit = () => {
      const next = mod.buildIPDevDemoProfile(id, locale, asSelf);
      profile = next;
      if (asSelf) {
        if (next.ipVersion === 'IPv6') selfV6 = next;
        else {
          selfV4 = next;
          if (!selfV6) selfV6 = mod.buildIPDevDemoSelfV6(locale);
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

  function syncQueryParam(targetIP?: string) {
    try {
      const url = new URL(window.location.href);
      if (targetIP) {
        url.searchParams.set('q', targetIP);
        url.searchParams.delete('demo');
      } else {
        url.searchParams.delete('q');
      }
      window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    } catch {
    }
  }

  async function fetchStackProfile(baseUrl: string): Promise<IPCheckProfile | null> {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    try {
      const lookupUrl = baseUrl.replace(/\/api\/v1\/ip$/, '/api/v1/ip/lookup');
      const sep = lookupUrl.includes('?') ? '&' : '?';
      const res = await fetch(`${lookupUrl}${sep}lang=${apiLang(locale)}`, {
        cache: 'no-store',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const data = (await res.json()) as IPLookupResponse;
        if (data?.ip && isPublicGlobalIP(data.ip)) {
          return profileFromLookupResponse({ ...data, is_self: true }, locale);
        }
      }
      // Graceful fallback to /api/v1/ip if lookup DB is not yet deployed on stack host
      const fbSep = baseUrl.includes('?') ? '&' : '?';
      const fb = await fetch(`${baseUrl}${fbSep}lang=${apiLang(locale)}`, {
        cache: 'no-store',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!fb.ok) return null;
      const data = (await fb.json()) as IPIntel;
      return data?.ip && isPublicGlobalIP(data.ip) ? profileFromLiveExit(data, locale) : null;
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  }

  async function loadCurrentExit() {
    loading = true;
    inputError = '';
    infoNotice = '';
    try {
      const rich = await lookupIPProfile(undefined, locale);
      if (rich?.ip && isPublicGlobalIP(rich.ip)) {
        const next = profileFromLookupResponse({ ...rich, is_self: true }, locale);
        profile = next;
        if (next.ipVersion === 'IPv6') selfV6 = next;
        else selfV4 = next;
        pushRecent(next);
        devDemoId = null;
        loading = false;

        if (!import.meta.env.DEV) {
          const otherUrl = next.ipVersion === 'IPv6' ? V4_IP_URL : V6_IP_URL;
          void fetchStackProfile(otherUrl).then((other) => {
            if (!other) return;
            if (other.ipVersion === 'IPv6' && !selfV6) selfV6 = other;
            else if (other.ipVersion === 'IPv4' && !selfV4) selfV4 = other;
          });
        }
        return;
      }
    } catch {
    }

    try {
      const live = await getBrowserExit(locale);
      if (live?.ip && isPublicGlobalIP(live.ip)) {
        const next = profileFromLiveExit(live, locale);
        profile = next;
        if (next.ipVersion === 'IPv6') selfV6 = next;
        else selfV4 = next;
        pushRecent(next);
        devDemoId = null;
        loading = false;

        if (!import.meta.env.DEV) {
          const otherUrl = next.ipVersion === 'IPv6' ? V4_IP_URL : V6_IP_URL;
          void fetchStackProfile(otherUrl).then((other) => {
            if (!other) return;
            if (other.ipVersion === 'IPv6' && !selfV6) selfV6 = other;
            else if (other.ipVersion === 'IPv4' && !selfV4) selfV4 = other;
          });
        }
        return;
      }
    } catch {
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
    if (!target || profile?.ip === target.ip) return;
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
      inputEl?.focus();
      return;
    }
    if (!parsed.isPublic) {
      inputError = ic.privateInput;
      inputEl?.focus();
      return;
    }

    inputError = '';
    infoNotice = '';

    if (track) {
      trackEvent('scan-start', { page: 'ip', trigger: 'manual' });
    }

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
      const res = await lookupIPProfile(parsed.ip, locale);
      if (res?.ip) {
        const next = profileFromLookupResponse(res, locale);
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
      if (err instanceof ApiError && err.status === 503) {
        loading = false;
        infoNotice = ic.lookupPendingNotice;
        return;
      }
      if (err instanceof ApiError && err.status === 400) {
        loading = false;
        inputError = ic.privateInput;
        return;
      }
      if (!import.meta.env.DEV) {
        loading = false;
        infoNotice = ic.lookupFailed;
        return;
      }
    }

    if (import.meta.env.DEV) {
      clearDevTimer();
      const mod = devDemoMod ?? (await import('../lib/devDemo'));
      devDemoMod = mod;
      const matchedId = mod.resolveIPDevDemoId(parsed.ip);
      devDemoId = matchedId ?? 'custom';
      devDemoTimer = window.setTimeout(() => {
        const next = mod.lookupIPDevDemoByAddress(parsed.ip, locale);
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

  function handleSubmit(e: SubmitEvent) {
    e.preventDefault();
    void runLookup(inputValue, true);
  }

  function handleBackToSelf() {
    inputValue = '';
    inputError = '';
    infoNotice = '';
    syncQueryParam();
    if (selfPrimary) {
      profile = { ...selfPrimary, isSelf: true };
      if (import.meta.env.DEV && devDemoMod) {
        devDemoId = devDemoMod.resolveIPDevDemoId(selfPrimary.ip);
      }
      return;
    }
    void loadCurrentExit();
  }

  function handleSelectRecent(item: IPCheckProfile) {
    if (profile?.ip === item.ip) return;
    inputError = '';
    infoNotice = '';
    profile = item;
    if (import.meta.env.DEV && devDemoMod) {
      devDemoId = devDemoMod.resolveIPDevDemoId(item.ip);
    }
  }

  async function handleCopyIP() {
    if (!profile?.ip) return;
    try {
      await navigator.clipboard.writeText(profile.ip);
      copiedIP = true;
      toast?.show(m.common.ipCopied);
      if (copyTimer !== null) window.clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => {
        copiedIP = false;
      }, 1600);
    } catch {
      toast?.show(m.common.copyFailedShort, 'error');
    }
  }

  async function handleSaveShareImage(source: 'header' | 'bar' = 'bar') {
    if (!profile || loading) return;
    const current = profile;
    const layout: ShareLayout = isMobileOrInAppBrowser() ? 'portrait' : 'landscape';
    const { renderIPShareCard } = await import('../lib/shareCards/ip');
    await share.capture(() => renderIPShareCard(current, locale, layout), {
      prefix: layout === 'portrait' ? 'detectradar-ip-card' : 'detectradar-ip',
      source,
      layout,
    });
  }

  async function handleDevPreviewShareImage() {
    if (!profile || loading) return;
    const current = profile;
    const layout: ShareLayout = isMobileOrInAppBrowser() ? 'portrait' : 'landscape';
    const { renderIPShareCard } = await import('../lib/shareCards/ip');
    await share.openPreview(() => renderIPShareCard(current, locale, layout), {
      prefix: layout === 'portrait' ? 'detectradar-ip-card' : 'detectradar-ip',
      layout,
    });
  }

  async function handleSwitchShareLayout(nextLayout: ShareLayout) {
    if (!profile || loading) return;
    const current = profile;
    const { renderIPShareCard } = await import('../lib/shareCards/ip');
    await share.switchLayout(
      nextLayout,
      (layout) => renderIPShareCard(current, locale, layout),
      (layout) => (layout === 'portrait' ? 'detectradar-ip-card' : 'detectradar-ip'),
    );
  }

  function handleWindowKeyDown(e: KeyboardEvent) {
    if (
      e.key === '/' &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.isComposing &&
      share.preview === null &&
      !(
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      )
    ) {
      e.preventDefault();
      inputEl?.focus();
    }
  }

  onMount(() => {
    ipPrivacy.sync();
    recentProfiles = loadRecentFromSession();
    ready = true;

    const params = new URLSearchParams(window.location.search);
    const qParam = params.get('q')?.trim() ?? '';
    const demoParam = params.get('demo')?.trim() ?? '';

    const cleanup = () => {
      share.destroy();
      if (devDemoTimer !== null) window.clearTimeout(devDemoTimer);
      if (copyTimer !== null) window.clearTimeout(copyTimer);
    };

    if (import.meta.env.DEV) {
      devDockOpen = window.innerWidth >= 768;
      void import('../lib/devDemo').then(async (mod) => {
        devDemoMod = mod;
        const resolved = mod.resolveIPDevDemoId(demoParam);
        if (resolved) {
          await applyDevPreset(resolved, false, resolved === 'res-native');
          return;
        }
        if (qParam) {
          inputValue = qParam;
          await runLookup(qParam, false);
          return;
        }
        await loadCurrentExit();
      });
      return cleanup;
    }

    if (isAutomatedCrawler()) {
      return cleanup;
    }

    if (qParam) {
      inputValue = qParam;
      void runLookup(qParam, false);
      return cleanup;
    }
    void loadCurrentExit();
    return cleanup;
  });
</script>

<svelte:window onkeydown={handleWindowKeyDown} />

<AppHeader
  page="ip"
  {locale}
  isScanning={loading}
  ready={ready && Boolean(profile)}
  onScreenshot={() => void handleSaveShareImage('header')}
/>

<main class="relative z-10 flex-1 mx-auto w-full max-w-5xl px-4 sm:px-6 lg:px-8 pt-5 sm:pt-10 pb-12 sm:pb-16 min-w-0">
  <header class="mb-3.5 sm:mb-5">
    <h1 class="text-xl sm:text-3xl font-bold tracking-[-0.02em] leading-snug text-white">
      <span class="text-(--radar-400)">{ic.titleAccent}</span>{ic.titleRest}
    </h1>
    <p class="mt-1 sm:mt-2 text-xs sm:text-sm text-(--slate-400) leading-relaxed text-balance">
      {ic.subtitle}
    </p>
  </header>

  <form onsubmit={handleSubmit} class="mb-4 sm:mb-5 w-full" novalidate>
    <div
      class="flex items-center gap-1.5 rounded-xl border bg-slate-950/80 p-1.5 pl-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition-colors {inputError
        ? 'border-rose-400/55 focus-within:border-rose-400/80'
        : 'border-white/10 focus-within:border-emerald-400/45'}"
    >
      <Icon name="crosshairs" class="text-xs text-(--slate-500) shrink-0 mr-1" />
      <input
        bind:this={inputEl}
        bind:value={inputValue}
        type="text"
        inputmode="url"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        placeholder={ic.inputPlaceholder}
        aria-label={ic.inputAria}
        aria-invalid={inputError ? 'true' : undefined}
        onfocus={() => (inputFocused = true)}
        onblur={() => (inputFocused = false)}
        oninput={() => {
          if (inputError) inputError = '';
        }}
        class="w-full min-w-0 bg-transparent py-1.5 text-sm text-white placeholder:text-(--slate-500) font-mono focus:outline-none"
      />
      {#if !inputValue && !inputFocused}
        <kbd
          aria-hidden="true"
          class="hidden sm:inline-flex items-center justify-center px-1.5 py-0.5 rounded border border-white/10 bg-white/[0.03] font-mono text-[11px] text-(--slate-500) select-none shrink-0"
        >/</kbd>
      {/if}
      {#if inputValue}
        <button
          type="button"
          onclick={() => {
            inputValue = '';
            inputError = '';
            inputEl?.focus();
          }}
          class="inline-flex items-center justify-center size-8 rounded-lg text-(--slate-400) hover:text-white hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
          aria-label={ic.clearInputAria}
          title={ic.clearInputAria}
        >
          <Icon name="xmark" class="text-xs" />
        </button>
      {/if}
      <button
        type="submit"
        disabled={loading}
        class="inline-flex items-center justify-center gap-1.5 min-h-9 px-4 rounded-lg bg-(--radar-500) hover:bg-(--radar-400) text-slate-950 font-semibold text-sm transition-[background-color,transform] duration-150 active:scale-[0.97] cursor-pointer shrink-0 disabled:opacity-55 disabled:cursor-not-allowed"
      >
        {#if loading}
          <Icon name="spinner" class="text-xs motion-safe:animate-spin" />
        {/if}
        <span>{loading ? ic.checkingLabel : ic.submitLabel}</span>
      </button>
    </div>
    {#if inputError}
      <p role="alert" class="mt-2 px-1 text-xs text-(--leak)">{inputError}</p>
    {/if}
  </form>

  <!-- Band 1: Core IP Profile Card -->
  <section
    class="glass-card ip-ledger-card"
    data-tone={profile?.verdictTone ?? 'clean'}
    aria-label={ic.resultAria}
    aria-live="polite"
    data-nosnippet
  >
    {#if infoNotice}
      <div class="result-notice">
        <Icon name="circle-info" />
        <span>{infoNotice}</span>
      </div>
    {/if}

    {#if profile && ledger}
      <div
        class="px-4 sm:px-7 pt-4 sm:pt-6 pb-4 sm:pb-6"
        style:--verdict-color={TONE_COLOR[profile.verdictTone]}
        style:--verdict-soft={TONE_SOFT[profile.verdictTone]}
      >
        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-(--slate-400)">
            <span class="font-medium">
              {profile.isSelf ? ic.selfBadge : ic.targetBadge}
            </span>
            {#if profile.isSelf && hasDualSelf}
              <div
                class="inline-flex items-center rounded-md border border-white/[0.09] bg-slate-950/65 p-0.5 font-mono text-[11px]"
                role="group"
                aria-label="IPv4 / IPv6"
              >
                <button
                  type="button"
                  onclick={() => handleSelectSelfStack('IPv4')}
                  aria-pressed={profile.ipVersion === 'IPv4'}
                  class="px-2 py-0.5 rounded-[4px] transition-colors cursor-pointer {profile.ipVersion === 'IPv4'
                    ? 'bg-white/[0.11] text-white font-medium'
                    : 'text-(--slate-400) hover:text-(--slate-200)'}"
                >IPv4</button>
                <button
                  type="button"
                  onclick={() => handleSelectSelfStack('IPv6')}
                  aria-pressed={profile.ipVersion === 'IPv6'}
                  class="px-2 py-0.5 rounded-[4px] transition-colors cursor-pointer {profile.ipVersion === 'IPv6'
                    ? 'bg-white/[0.11] text-white font-medium'
                    : 'text-(--slate-400) hover:text-(--slate-200)'}"
                >IPv6</button>
              </div>
            {:else}
              <span class="text-(--slate-600)" aria-hidden="true">·</span>
              <span class="font-mono text-(--slate-400)">{profile.ipVersion}</span>
            {/if}
            {#if !profile.isSelf}
              <span class="text-(--slate-600)" aria-hidden="true">·</span>
              <button
                type="button"
                onclick={handleBackToSelf}
                class="font-medium text-(--radar-400) hover:text-emerald-300 underline decoration-emerald-400/35 hover:decoration-emerald-300 underline-offset-4 transition-colors cursor-pointer"
              >
                {ic.backToSelf}
              </button>
            {/if}
          </div>
          <span class="font-mono tnum text-(--slate-500)">
            {formatCheckedDate(profile.checkedAt)}
          </span>
        </div>

        <div class="mt-3 flex flex-col min-[680px]:flex-row min-[680px]:items-baseline justify-between gap-x-5 gap-y-2 scan-settle">
          <div class="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <p
              class="font-mono tnum font-bold tracking-[-0.03em] text-white leading-tight min-w-0 {profile.ipVersion === 'IPv6'
                ? 'text-[1.16rem] sm:text-[1.7rem] truncate'
                : 'text-[1.4rem] min-[410px]:text-[1.58rem] sm:text-[2.15rem] whitespace-nowrap'}"
              title={profile.ip}
            >
              {displayIP(profile.ip, revealIP)}
            </p>
            <button
              type="button"
              onclick={() => ipPrivacy.toggle()}
              class="inline-flex items-center justify-center size-7 sm:size-8 rounded-lg text-(--slate-400) hover:text-white hover:bg-white/[0.06] active:scale-[0.96] transition-[color,background-color,transform] duration-150 cursor-pointer shrink-0"
              title={revealIP ? m.common.ipMask : m.common.ipReveal}
              aria-label={revealIP ? m.common.ipMask : m.common.ipReveal}
              aria-pressed={revealIP}
            >
              <Icon name={revealIP ? 'eye' : 'eye-slash'} class="text-xs" />
            </button>
            <button
              type="button"
              onclick={() => void handleCopyIP()}
              class="inline-flex items-center justify-center size-7 sm:size-8 rounded-lg text-(--slate-400) hover:text-white hover:bg-white/[0.06] active:scale-[0.96] transition-[color,background-color,transform] duration-150 cursor-pointer shrink-0"
              title={m.common.copyFullIP}
              aria-label={m.common.copyFullIP}
            >
              <Icon name={copiedIP ? 'check' : 'copy'} class="text-xs {copiedIP ? 'text-(--sig)' : ''}" />
            </button>
          </div>

          <p class="verdict-title shrink-0">
            <span class="dot" aria-hidden="true"></span>
            <span>{profile.verdictTitle}</span>
          </p>
        </div>

        <div class="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] sm:text-sm min-w-0">
          <span class="inline-flex items-center gap-1.5 text-(--slate-200) min-w-0">
            {#if countryFlag(profile.country)}
              <span class="emoji text-base leading-none shrink-0" aria-hidden="true">{countryFlag(profile.country)}</span>
            {/if}
            <span class="truncate">{profile.location}</span>
          </span>
          <span class="text-(--slate-600)" aria-hidden="true">·</span>
          <span class="inline-flex items-baseline gap-1.5 min-w-0">
            <span class="text-(--slate-300) truncate">{profile.operator}</span>
            {#if profile.asn}
              <span class="font-mono text-xs text-(--slate-400) shrink-0">{profile.asn}</span>
            {/if}
          </span>
        </div>

        {#if profile.rdns && revealIP}
          <p class="mt-1.5 text-xs font-mono text-(--slate-500) truncate" title={profile.rdns}>
            {ld.rdnsPrefix} {profile.rdns}
          </p>
        {/if}

        {#if profile.notes.length > 0}
          <ul class="mt-3 sm:mt-4 pt-3 sm:pt-3.5 border-t border-white/[0.07] space-y-1.5 sm:space-y-2 text-xs leading-relaxed">
            {#each profile.notes as note}
              <li class="flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-x-4 gap-y-1">
                <span class="min-w-0 text-(--slate-300)">{note.text}</span>
                {#if note.guidePath && note.guideLabel}
                  <a
                    href={localePath(note.guidePath, locale)}
                    class="text-(--radar-400) hover:text-emerald-300 hover:underline underline-offset-4 font-medium shrink-0 transition-colors"
                  >
                    {note.guideLabel}
                  </a>
                {/if}
              </li>
            {/each}
          </ul>
        {/if}
      </div>

      <div class="progress-track" class:is-active={loading} role="progressbar" aria-hidden={!loading}>
        <span></span>
      </div>

      <!-- 4-Row Core Summary Ledger -->
      <dl class="divide-y divide-white/[0.06] transition-opacity duration-200 {loading ? 'opacity-55' : ''}">
        <div class="ledger-row">
          <dt class="ledger-label">{ld.networkLabel}</dt>
          <dd class="ledger-value">
            <span class={LEDGER_TONE_CLASS[ledger.network.valueTone]}>{ledger.network.value}</span>{#if ledger.network.tag}<span class="mx-1.5 text-(--slate-600)" aria-hidden="true">·</span><span class={ledger.network.tagTone === 'neutral' ? 'text-(--slate-300) font-normal' : LEDGER_TONE_CLASS[ledger.network.tagTone]}>{ledger.network.tag}</span>{/if}
          </dd>
          <dd class="ledger-basis hidden sm:block">{ledger.network.basis}</dd>
          {#if ledger.network.mobileBasis}
            <dd class="sm:hidden col-span-2 text-right text-[11.5px] leading-snug text-(--slate-400)">{ledger.network.mobileBasis}</dd>
          {/if}
        </div>

        <div class="ledger-row">
          <dt class="ledger-label">{ld.originLabel}</dt>
          <dd class="ledger-value {LEDGER_TONE_CLASS[ledger.origin.tone]}">
            <span>{ledger.origin.value}</span>{#if ledger.origin.countryBadge}<span class="sm:hidden ml-1 font-mono text-xs font-normal text-(--slate-400)">({ledger.origin.countryBadge})</span>{/if}
          </dd>
          <dd class="ledger-basis hidden sm:block">{ledger.origin.basis}</dd>
          {#if ledger.origin.mobileBasis}
            <dd class="sm:hidden col-span-2 text-right text-[11.5px] leading-snug text-(--slate-400)">{ledger.origin.mobileBasis}</dd>
          {/if}
        </div>

        <div class="ledger-row">
          <dt class="ledger-label">{ld.reputationLabel}</dt>
          <dd class="ledger-value {LEDGER_TONE_CLASS[ledger.reputation.tone]}">{ledger.reputation.value}</dd>
          <dd class="ledger-basis hidden sm:block">{ledger.reputation.basis}</dd>
          {#if ledger.reputation.mobileBasis}
            <dd class="sm:hidden col-span-2 text-right text-[11.5px] leading-snug text-(--slate-400)">{ledger.reputation.mobileBasis}</dd>
          {/if}
        </div>

        <div class="ledger-row">
          <dt class="ledger-label">{ld.humanLabel}</dt>
          <dd class="ledger-value font-normal">
            {#if ledger.human.ratio !== null}
              <div class="flex flex-row-reverse sm:flex-row items-center justify-end sm:justify-start gap-2.5 sm:gap-3 min-w-0">
                <span class="font-mono tnum text-[13.5px] sm:text-sm text-(--slate-200)">
                  {ledger.human.ratio.toFixed(1)}%
                </span>
                <div class="h-1 w-16 sm:w-28 rounded-full bg-slate-800/90 overflow-hidden shrink-0" aria-hidden="true">
                  <div
                    class="h-full rounded-full transition-[width] duration-300"
                    style="width:{Math.max(6, Math.min(100, ledger.human.ratio))}%; background:{ledger.human.barColor}"
                  ></div>
                </div>
              </div>
            {:else}
              <span class="text-(--slate-400)">{ledger.human.emptyText}</span>
            {/if}
          </dd>
          <dd class="ledger-basis hidden sm:block">{ledger.human.basis}</dd>
        </div>
      </dl>
    {:else}
      <div class="px-5 sm:px-7 py-6 space-y-5 animate-pulse">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="space-y-2.5">
            <div class="h-3.5 w-28 rounded bg-slate-800"></div>
            <div class="h-8 w-56 max-w-full rounded bg-slate-800"></div>
          </div>
          <div class="h-5 w-32 rounded bg-slate-800/80"></div>
        </div>
        <div class="pt-4 border-t border-white/[0.06] space-y-4">
          <div class="h-4 w-full rounded bg-slate-800/70"></div>
          <div class="h-4 w-full rounded bg-slate-800/70"></div>
          <div class="h-4 w-full rounded bg-slate-800/70"></div>
          <div class="h-4 w-3/4 rounded bg-slate-800/70"></div>
        </div>
      </div>
    {/if}
  </section>

  <!-- Band 2: Two-Column Evidence Grid (Routing & Geo + Reputation Audit) -->
  {#if profile && ledger && repAudit}
    <div
      class="mt-4 sm:mt-5 grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-5 transition-opacity duration-200 {loading ? 'opacity-55' : ''}"
      data-nosnippet
    >
      <!-- Left: Routing & Autonomous System -->
      <section class="glass-card ip-detail-card flex flex-col">
        <div class="px-4 sm:px-6 py-3.5 border-b border-white/[0.06] flex items-center justify-between gap-3">
          <p class="inline-flex items-center gap-2 text-sm font-semibold text-white">
            <Icon name="network-wired" class="text-xs text-(--slate-400)" />
            <span>{dt.routingHeading}</span>
          </p>
          <span class="font-mono text-[11px] text-(--slate-500) tracking-wide">{dt.routingEyebrow}</span>
        </div>

        <dl class="divide-y divide-white/[0.05] flex-1">
          {#each routingRows as row (row.id)}
            <div class="detail-row">
              <dt class="detail-label">{row.label}</dt>
              <dd class="detail-val min-w-0">
                <span class="{row.mono ? 'font-mono tnum text-[13px]' : 'text-[13.5px]'} {LEDGER_TONE_CLASS[row.tone ?? 'neutral']} break-words">
                  {row.value}
                </span>
                {#if row.sub}
                  <span class="block mt-0.5 font-mono text-[11.5px] text-(--slate-500) truncate" title={row.sub}>
                    {row.sub}
                  </span>
                {/if}
              </dd>
            </div>
          {/each}
        </dl>
      </section>

      <!-- Right: Geographic Location + Public Reputation Audit -->
      <section class="glass-card ip-detail-card flex flex-col">
        <div class="px-4 sm:px-6 py-3.5 border-b border-white/[0.06] flex items-center justify-between gap-3">
          <p class="inline-flex items-center gap-2 text-sm font-semibold text-white">
            <Icon name="globe" class="text-xs text-(--slate-400)" />
            <span>{dt.geoHeading}</span>
          </p>
          <span class="font-mono text-[11px] text-(--slate-500) tracking-wide">{dt.geoEyebrow}</span>
        </div>

        <div class="px-4 sm:px-6 pt-4 pb-3.5 space-y-3">
          <IPGeoMiniMap
            latitude={profile.latitude}
            longitude={profile.longitude}
            locationLabel={profile.location}
            {coordText}
            postalText={profile.postal ? `${dt.postalPrefix} ${profile.postal}` : ''}
            tone={profile.verdictTone}
            emptyText={dt.mapNoCoord}
          />

          <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-xs">
            <span class="text-(--slate-400)">{dt.timezoneLabel}</span>
            <span class="font-mono tnum text-(--slate-200) text-right min-w-0">
              {#if ledger.timezone.tone !== 'muted'}
                <span>{ledger.timezone.value}</span>{#if ledger.timezone.shortOffset}<span class="text-(--slate-400)"><span class="mx-1.5 text-(--slate-600)" aria-hidden="true">·</span>{ledger.timezone.shortOffset}</span>{/if}{#if localTimeText}<span class="text-(--slate-400)"><span class="mx-1.5 text-(--slate-600)" aria-hidden="true">·</span>{dt.localTimePrefix} {localTimeText}</span>{/if}
              {:else}
                <span class="text-(--slate-500)">—</span>
              {/if}
            </span>
          </div>
        </div>

        <div class="mt-auto px-4 sm:px-6 py-3.5 border-t border-white/[0.06] bg-slate-950/25">
          <div class="flex items-center justify-between gap-3 mb-2.5">
            <p class="text-xs font-medium text-(--slate-300)">{dt.repAuditHeading}</p>
            <span class="font-mono tnum text-[11.5px] {LEDGER_TONE_CLASS[repAudit.summaryTone]}">
              {repAudit.summaryText}
            </span>
          </div>

          <ul class="grid grid-cols-2 gap-x-4 sm:gap-x-6 gap-y-1.5 text-xs">
            {#each repAudit.items as item (item.id)}
              <li class="flex items-baseline justify-between gap-2 min-w-0 py-0.5">
                <span class="text-(--slate-400) truncate">{item.label}</span>
                <span class="shrink-0 text-right {LEDGER_TONE_CLASS[item.tone]}">{item.value}</span>
              </li>
            {/each}
          </ul>
        </div>
      </section>
    </div>

    <!-- Band 3: Unified Share Action & Home Leak Cross-Link -->
    <div class="mt-6 flex flex-col items-center gap-3.5" data-nosnippet>
      <ResultShareBar
        {locale}
        capturing={share.capturing}
        disabled={loading}
        onSaveImage={() => void handleSaveShareImage('bar')}
      />
      <p class="text-center text-xs leading-relaxed text-(--slate-400)">
        <span>{ic.fullCheckLead}</span>
        <a
          href={localePath('/', locale)}
          onclick={() => trackEvent('tool-open', { from: 'ip', to: 'home', source: 'cta' })}
          class="ml-1 inline-flex items-center gap-0.5 font-medium text-(--slate-200) hover:text-(--radar-400) transition-colors whitespace-nowrap"
        >
          <span>{ic.fullCheckCta}</span>
          <Icon name="chevron-right" class="text-[9px] text-(--slate-500)" />
        </a>
      </p>
    </div>

    <!-- Band 4: Session Comparison (only renders once >= 2 distinct IPs have been checked) -->
    {#if recentProfiles.length >= 2}
      <section class="mt-7 glass-card ip-detail-card overflow-hidden" data-nosnippet>
        <div class="px-4 sm:px-6 py-3 border-b border-white/[0.06] flex items-center justify-between gap-3">
          <p class="inline-flex items-center gap-2 text-xs font-medium text-(--slate-200)">
            <Icon name="clock-rotate-left" class="text-[11px] text-(--slate-400)" />
            <span>{dt.recentHeading}</span>
            <span class="font-mono text-(--slate-500)">· {dt.recentCount(recentProfiles.length)}</span>
          </p>
          <button
            type="button"
            onclick={clearRecent}
            class="text-xs text-(--slate-400) hover:text-white transition-colors cursor-pointer"
          >
            {dt.recentClear}
          </button>
        </div>

        <ul class="divide-y divide-white/[0.05]">
          {#each recentProfiles as item (item.ip)}
            {@const itemLedger = buildLedgerViewModel(item, locale)}
            {@const isActive = profile.ip === item.ip}
            <li>
              <button
                type="button"
                onclick={() => handleSelectRecent(item)}
                class="w-full px-4 sm:px-6 py-2.5 text-left transition-colors cursor-pointer block {isActive
                  ? 'bg-white/[0.04]'
                  : 'hover:bg-white/[0.025]'}"
              >
                <!-- Desktop aligned 5-col row -->
                <span class="hidden sm:grid sm:grid-cols-[minmax(10.5rem,1.25fr)_minmax(8rem,1.1fr)_minmax(7.5rem,1fr)_minmax(5.5rem,0.7fr)_4.25rem] items-center gap-x-4">
                  <span class="flex items-center gap-2 min-w-0">
                    <span class="font-mono tnum text-[13px] text-white truncate" title={item.ip}>
                      {displayIP(item.ip, revealIP)}
                    </span>
                    {#if isActive}
                      <span class="px-1.5 py-0.5 rounded bg-emerald-400/12 text-[10px] font-medium text-(--radar-400) shrink-0">
                        {dt.recentCurrent}
                      </span>
                    {/if}
                  </span>

                  <span class="flex items-center gap-1.5 text-xs text-(--slate-300) min-w-0">
                    {#if countryFlag(item.country)}
                      <span class="emoji shrink-0" aria-hidden="true">{countryFlag(item.country)}</span>
                    {/if}
                    <span class="truncate">{item.location}</span>
                  </span>

                  <span class="flex flex-wrap items-center gap-x-1.5 text-xs min-w-0">
                    <span class="{LEDGER_TONE_CLASS[itemLedger.network.valueTone]} truncate">{itemLedger.network.value}</span>
                    {#if itemLedger.network.tag}
                      <span class="text-(--slate-600)" aria-hidden="true">·</span>
                      <span class="{itemLedger.network.tagTone === 'neutral' ? 'text-(--slate-400)' : LEDGER_TONE_CLASS[itemLedger.network.tagTone]} truncate">{itemLedger.network.tag}</span>
                    {/if}
                  </span>

                  <span class="text-xs {LEDGER_TONE_CLASS[itemLedger.origin.tone]} truncate">
                    {itemLedger.origin.value}
                  </span>

                  <span class="font-mono tnum text-xs text-right text-(--slate-300)">
                    {item.humanRatio !== null ? `${item.humanRatio.toFixed(1)}%` : '—'}
                  </span>
                </span>

                <!-- Mobile compact 2-line card row -->
                <span class="flex flex-col gap-1.5 sm:hidden">
                  <span class="flex items-center justify-between gap-2 min-w-0">
                    <span class="flex items-center gap-1.5 min-w-0">
                      <span class="font-mono tnum text-xs text-white truncate" title={item.ip}>
                        {displayIP(item.ip, revealIP)}
                      </span>
                      {#if isActive}
                        <span class="px-1.5 py-0.5 rounded bg-emerald-400/12 text-[10px] font-medium text-(--radar-400) shrink-0">
                          {dt.recentCurrent}
                        </span>
                      {/if}
                    </span>
                    <span class="font-mono tnum text-xs text-(--slate-300) shrink-0">
                      {item.humanRatio !== null ? `${item.humanRatio.toFixed(1)}%` : '—'}
                    </span>
                  </span>
                  <span class="flex items-center justify-between gap-2 text-xs min-w-0">
                    <span class="flex items-center gap-1 text-(--slate-400) min-w-0 truncate">
                      {#if countryFlag(item.country)}
                        <span class="emoji shrink-0" aria-hidden="true">{countryFlag(item.country)}</span>
                      {/if}
                      <span class="truncate">{item.location}</span>
                    </span>
                    <span class="flex items-center gap-1 shrink-0">
                      <span class={LEDGER_TONE_CLASS[itemLedger.network.valueTone]}>{itemLedger.network.value}</span>
                      <span class="text-(--slate-600)" aria-hidden="true">·</span>
                      <span class={LEDGER_TONE_CLASS[itemLedger.origin.tone]}>{itemLedger.origin.value}</span>
                    </span>
                  </span>
                </span>
              </button>
            </li>
          {/each}
        </ul>
      </section>
    {/if}
  {/if}
</main>

<ShareImageModal
  preview={share.preview}
  {locale}
  switching={share.switchingLayout}
  onSwitchLayout={handleSwitchShareLayout}
  onClose={() => share.closePreview()}
  onFeedback={(msg, tone) => toast?.show(msg, tone)}
/>

<ReportToast bind:this={toast} />

{#if import.meta.env.DEV && devDemoMod}
  {#if devDockOpen}
    <div
      class="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-24px)] rounded-xl border border-white/15 bg-slate-950/95 px-2.5 py-1.5 shadow-2xl backdrop-blur-md flex flex-wrap sm:flex-nowrap items-center justify-center gap-1.5 text-xs"
      data-nosnippet
      role="toolbar"
      aria-label="DEV IP 场景切换"
    >
      <span class="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-mono font-semibold text-[11px] shrink-0">DEV</span>

      <div class="inline-flex items-center gap-0.5 rounded-lg bg-slate-900 p-0.5 border border-white/10 shrink-0">
        {#each devDemoMod.IP_DEV_DEMO_PRESETS as p}
          {@const active = devDemoId === p.id}
          <button
            type="button"
            onclick={() => void applyDevPreset(p.id, false, false)}
            class="px-2 py-1 rounded-md font-medium whitespace-nowrap transition-colors cursor-pointer {active
              ? 'bg-slate-700 text-white'
              : 'text-slate-400 hover:text-white'}"
          >{isChineseLocale(locale) ? p.shortZh : p.shortEn}</button>
        {/each}
      </div>

      <button
        type="button"
        disabled={!profile}
        onclick={() => {
          if (profile) profile = { ...profile, isSelf: !profile.isSelf };
        }}
        class="px-2 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-slate-300 hover:text-white disabled:opacity-40 whitespace-nowrap cursor-pointer transition-colors"
      >{profile?.isSelf ? (isChineseLocale(locale) ? '指定态' : 'Lookup') : (isChineseLocale(locale) ? '本机态' : 'My IP')}</button>

      <button
        type="button"
        disabled={!devDemoId || devDemoId === 'custom'}
        onclick={() => devDemoId && devDemoId !== 'custom' && void applyDevPreset(devDemoId, true, Boolean(profile?.isSelf))}
        class="px-2 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-slate-300 hover:text-white disabled:opacity-40 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
      >{isChineseLocale(locale) ? '回放' : 'Replay'}</button>

      <button
        type="button"
        disabled={!profile || loading}
        onclick={() => void handleDevPreviewShareImage()}
        class="px-2 py-1.5 rounded-lg bg-emerald-500/15 border border-emerald-400/25 text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-40 whitespace-nowrap cursor-pointer disabled:cursor-not-allowed transition-colors"
      >{isChineseLocale(locale) ? '分享图' : 'Card'}</button>

      <button
        type="button"
        onclick={() => (devDockOpen = false)}
        class="px-1.5 py-1.5 rounded-lg text-slate-400 hover:text-white cursor-pointer shrink-0"
        aria-label={isChineseLocale(locale) ? '收起 DEV 栏' : 'Collapse DEV toolbar'}
      >✕</button>
    </div>
  {:else}
    <button
      type="button"
      onclick={() => (devDockOpen = true)}
      class="fixed bottom-4 left-4 z-40 rounded-full border border-emerald-400/30 bg-slate-950/90 px-3 py-1.5 text-xs font-mono text-emerald-300 shadow-lg backdrop-blur-md hover:bg-slate-900 cursor-pointer"
      data-nosnippet
    >DEV {devDemoId ? `· ${devDemoId}` : isChineseLocale(locale) ? '· IP 场景' : '· IP Demo'}</button>
  {/if}
{/if}

<style>
  .ip-ledger-card {
    border-radius: 0.875rem;
    overflow: hidden;
    transition: border-color 0.25s ease, box-shadow 0.25s ease;
  }
  .ip-detail-card {
    border-radius: 0.875rem;
    overflow: hidden;
    background: rgba(16, 25, 42, 0.78);
    border-color: rgba(255, 255, 255, 0.08);
    box-shadow: 0 10px 28px -14px rgba(0, 0, 0, 0.5);
  }
  .ip-ledger-card[data-tone="clean"] {
    background:
      radial-gradient(60% 50% at 0% 0%, rgba(74, 222, 128, 0.065), transparent 68%),
      rgba(16, 25, 42, 0.82);
    border-color: rgba(74, 222, 128, 0.18);
    box-shadow:
      inset 0 1px 0 rgba(74, 222, 128, 0.26),
      0 12px 32px -12px rgba(0, 0, 0, 0.55);
  }
  .ip-ledger-card[data-tone="neutral"] {
    background:
      radial-gradient(60% 50% at 0% 0%, rgba(148, 163, 184, 0.055), transparent 68%),
      rgba(16, 25, 42, 0.82);
    border-color: rgba(148, 163, 184, 0.18);
    box-shadow:
      inset 0 1px 0 rgba(226, 232, 240, 0.14),
      0 12px 32px -12px rgba(0, 0, 0, 0.55);
  }
  .ip-ledger-card[data-tone="caution"] {
    background:
      radial-gradient(60% 50% at 0% 0%, rgba(251, 191, 36, 0.06), transparent 68%),
      rgba(16, 25, 42, 0.82);
    border-color: rgba(251, 191, 36, 0.18);
    box-shadow:
      inset 0 1px 0 rgba(251, 191, 36, 0.22),
      0 12px 32px -12px rgba(0, 0, 0, 0.55);
  }
  .ip-ledger-card[data-tone="flagged"] {
    background:
      radial-gradient(60% 50% at 0% 0%, rgba(248, 113, 113, 0.075), transparent 68%),
      rgba(16, 25, 42, 0.82);
    border-color: rgba(248, 113, 113, 0.22);
    box-shadow:
      inset 0 1px 0 rgba(248, 113, 113, 0.26),
      0 12px 32px -12px rgba(0, 0, 0, 0.55);
  }
  .result-notice {
    display: flex;
    align-items: baseline;
    gap: 0.5rem;
    padding: 0.6rem 1.25rem;
    background: var(--warn-soft);
    border-bottom: 1px solid var(--line);
    color: var(--slate-200);
    font-size: 0.8125rem;
  }
  .result-notice :global(.dr-icon) {
    color: var(--warn);
    flex: none;
  }
  .verdict-title {
    display: inline-flex;
    align-items: center;
    gap: 0.55rem;
    color: var(--slate-100);
    font-size: 0.9375rem;
    font-weight: 500;
    letter-spacing: -0.01em;
    line-height: 1.4;
  }
  .verdict-title .dot {
    background: var(--verdict-color, var(--sig));
    --_soft: var(--verdict-soft, var(--sig-soft));
  }
  .progress-track {
    height: 1px;
    background: var(--line);
    overflow: hidden;
    position: relative;
  }
  .progress-track > span {
    display: block;
    width: 30%;
    height: 100%;
    background: var(--radar-400);
    opacity: 0;
    transition: opacity 0.15s ease;
  }
  .progress-track.is-active {
    height: 2px;
  }
  .progress-track.is-active > span {
    opacity: 0.7;
  }
  .ledger-row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: baseline;
    gap: 0.15rem 0.75rem;
    padding: 0.68rem 1rem;
  }
  .ledger-label {
    color: var(--slate-400);
    font-size: 0.8125rem;
    font-weight: 400;
    line-height: 1.4;
    white-space: nowrap;
  }
  .ledger-value {
    min-width: 0;
    font-size: 0.875rem;
    line-height: 1.45;
    text-align: right;
    justify-self: end;
  }
  .ledger-basis {
    min-width: 0;
    color: var(--slate-400);
    font-size: 0.75rem;
    line-height: 1.45;
  }
  .detail-row {
    display: grid;
    grid-template-columns: 5.5rem minmax(0, 1fr);
    align-items: baseline;
    gap: 0.2rem 0.85rem;
    padding: 0.72rem 1rem;
  }
  .detail-label {
    color: var(--slate-400);
    font-size: 0.8125rem;
    line-height: 1.45;
    white-space: nowrap;
  }
  .detail-val {
    text-align: right;
    line-height: 1.45;
  }
  @media (min-width: 40rem) {
    .verdict-title {
      font-size: 0.96875rem;
    }
    .ledger-label {
      font-size: 0.875rem;
    }
    .ledger-row {
      grid-template-columns: 8.25rem minmax(0, 1fr) auto;
      align-items: center;
      gap: 0.25rem 1.25rem;
      padding: 0.9rem 1.75rem;
    }
    .ledger-value {
      text-align: left;
      justify-self: stretch;
    }
    .ledger-basis {
      font-size: 0.8125rem;
      text-align: right;
    }
    .detail-row {
      grid-template-columns: 6.25rem minmax(0, 1fr);
      padding: 0.82rem 1.5rem;
    }
  }
  @media (prefers-reduced-motion: no-preference) {
    .progress-track.is-active > span {
      animation: ip-sampling 1.6s ease-in-out infinite alternate;
    }
    @keyframes ip-sampling {
      from {
        transform: translateX(-60%);
      }
      to {
        transform: translateX(220%);
      }
    }
  }
</style>
