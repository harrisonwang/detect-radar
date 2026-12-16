<script lang="ts">
  import { countryName, getMessages, type Locale } from '../../i18n';
  import { buildCompareCommand } from '../../lib/compareCommand';
  import { formatCompareLocation, formatCompareOperator } from '../../lib/comparePresentation';
  import { maskIP } from '../../lib/ipDisplay';
  import type { IdentityReadout, RTTReadout, SignalState } from '../../lib/report';
  import type { ChannelState, CompareEndpoint, CompareSession, CompareUIStatus, ConnectionCharacteristic } from '../../lib/types';
  import type { IconName } from '../../lib/icons';
  import { stateVar, stateSoft } from '../../lib/report';
  import ExitIPAddress from './ExitIPAddress.svelte';
  import Icon from '../Icon.svelte';

  interface Props {
    locale?: Locale;
    identity: IdentityReadout;
    rtt?: RTTReadout;
    classState?: ChannelState;
    reputationState?: ChannelState;
    isScanning?: boolean;
    idle?: boolean;
    settled?: boolean;
    revealed?: boolean;
    active?: boolean;
    onToggleReveal?: () => void;
    onCopyFeedback?: (message: string) => void;
    compareStatus?: CompareUIStatus;
    compareSession?: CompareSession | null;
    compareUrl?: string;
    compareCmdOS?: 'unix' | 'windows';
    compareAutoCopied?: boolean;
    compareRemainingSec?: number;
    onStartCompare?: () => void;
    onChangeCompareOS?: (next: 'unix' | 'windows') => void;
    onCopyCompareCommand?: () => void;
    onCloseCompare?: () => void;
  }
  let {
    locale = 'zh-CN',
    identity,
    rtt,
    classState = 'unknown',
    reputationState = 'unknown',
    isScanning = false,
    idle = false,
    settled = false,
    revealed = false,
    active = false,
    onToggleReveal,
    onCopyFeedback,
    compareStatus = 'idle',
    compareSession = null,
    compareUrl = '',
    compareCmdOS = 'unix',
    compareAutoCopied = false,
    compareRemainingSec = 0,
    onStartCompare,
    onChangeCompareOS,
    onCopyCompareCommand,
    onCloseCompare,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let idCopy = $derived(m.home.identity);
  let chCopy = $derived(m.home.channels);
  let tcCopy = $derived(idCopy.terminalCompare);
  let showCompareTrigger = $derived(Boolean(onStartCompare && !isScanning && !idle && identity.present));

  let cmdPopoverOpen = $state(false);
  let compareAnchorEl = $state<HTMLDivElement | null>(null);
  let compareStripEl = $state<HTMLDivElement | null>(null);
  let stackBadgeEl = $state<HTMLDivElement | null>(null);
  let originBadgeEl = $state<HTMLDivElement | null>(null);
  let usageBadgeEl = $state<HTMLDivElement | null>(null);
  let compareTipPinned = $state(false);
  let compareTipHovered = $state(false);
  let compareTipOpen = $derived(compareTipPinned || compareTipHovered);
  let stackTipPinned = $state(false);
  let stackTipHovered = $state(false);
  let stackTipOpen = $derived(stackTipPinned || stackTipHovered);
  let originTipPinned = $state(false);
  let originTipHovered = $state(false);
  let originTipOpen = $derived(originTipPinned || originTipHovered);
  let usageTipPinned = $state(false);
  let usageTipHovered = $state(false);
  let usageTipOpen = $derived(usageTipPinned || usageTipHovered);
  let connTipPinned = $state(false);
  let connTipHovered = $state(false);
  let connTipOpen = $derived(connTipPinned || connTipHovered);
  let connHelpEl = $state<HTMLDivElement | null>(null);
  let usageTipNote = $derived(m.common.usageTypeNote[identity.ipType] ?? '');

  const RIR_LABELS: Record<string, string> = {
    arin: 'ARIN',
    ripencc: 'RIPE NCC',
    apnic: 'APNIC',
    lacnic: 'LACNIC',
    afrinic: 'AFRINIC',
  };

  let originBadge = $derived.by(() => {
    const o = identity.ipOrigin;
    if (!o) return null;
    const oc = idCopy.ipOrigin;
    const regName = o.registry_country ? countryName(o.registry_country, locale) : '';
    const geoName = o.geo_country
      ? countryName(o.geo_country, locale)
      : identity.countryCode
        ? countryName(identity.countryCode, locale)
        : '';
    const asnName = o.asn_country ? countryName(o.asn_country, locale) : '';
    const rirLabel = o.rir ? (RIR_LABELS[o.rir.toLowerCase()] ?? o.rir.toUpperCase()) : '';

    switch (o.status) {
      case 'native': {
        const note =
          o.asn_country && o.geo_country && o.asn_country !== o.geo_country && asnName
            ? oc.tipNativeOverseasAsn(asnName)
            : '';
        return {
          label: oc.native,
          tone: 'neutral' as const,
          tip: oc.tipNative(geoName, rirLabel),
          note,
        };
      }
      case 'broadcast':
        return {
          label: oc.broadcast,
          tone: 'hint' as const,
          tip: oc.tipBroadcast(regName, geoName, rirLabel),
          note: oc.tipBroadcastNote,
        };
      case 'cloud_region':
        return {
          label: oc.broadcast,
          tone: 'hint' as const,
          tip: oc.tipCloudRegion(regName, geoName, rirLabel),
          note: oc.tipBroadcastNote,
        };
      case 'anycast':
        return {
          label: oc.anycast,
          tone: 'neutral' as const,
          tip: oc.tipAnycast,
          note: '',
        };
      case 'unknown':
        return {
          label: oc.unknown,
          tone: 'muted' as const,
          tip: oc.tipUnknown,
          note: '',
        };
      default:
        return null;
    }
  });

  function clearOtherTips(keep?: 'compare' | 'stack' | 'origin' | 'usage' | 'conn', clearPinned = false) {
    if (keep !== 'compare') {
      compareTipHovered = false;
      if (clearPinned) compareTipPinned = false;
    }
    if (keep !== 'stack') {
      stackTipHovered = false;
      if (clearPinned) stackTipPinned = false;
    }
    if (keep !== 'origin') {
      originTipHovered = false;
      if (clearPinned) originTipPinned = false;
    }
    if (keep !== 'usage') {
      usageTipHovered = false;
      if (clearPinned) usageTipPinned = false;
    }
    if (keep !== 'conn') {
      connTipHovered = false;
      if (clearPinned) connTipPinned = false;
    }
  }

  async function copySecondaryIP() {
    if (!identity.secondaryIp) return;
    try {
      await navigator.clipboard.writeText(identity.secondaryIp);
      onCopyFeedback?.(m.common.ipCopied);
    } catch {
      onCopyFeedback?.(m.common.copyFailedShort);
    }
  }

  let displayCommand = $derived(
    compareUrl ? buildCompareCommand(compareUrl, compareCmdOS) : '',
  );
  let completedDiff = $derived(
    compareStatus === 'completed' && compareSession?.terminal && compareSession.comparison
      ? compareSession.comparison
      : null,
  );
  let completedTerminal = $derived(completedDiff ? (compareSession?.terminal ?? null) : null);
  let isCompareMatched = $derived(completedDiff?.state === 'same_ip');
  let isCompareSplit = $derived(completedDiff?.state === 'different_exit');
  let comparePillLabel = $derived(
    isCompareMatched ? tcCopy.matchedBadge : isCompareSplit ? tcCopy.splitBadge : tcCopy.sameNetBadge,
  );

  let compareTipNote = $derived.by(() => {
    if (!completedDiff) return '';
    const reasonKey = completedDiff.reason as keyof typeof tcCopy.hint;
    const base = tcCopy.hint[reasonKey] ?? '';
    if (!base) return '';
    if (completedDiff.mtu_asymmetry && completedDiff.browser_est_mtu && completedDiff.terminal_est_mtu) {
      return `${base}${tcCopy.mtuDiffSuffix(completedDiff.browser_est_mtu, completedDiff.terminal_est_mtu)}`;
    }
    return base;
  });

  $effect(() => {
    if (compareStatus !== 'waiting') {
      cmdPopoverOpen = false;
    } else if (!compareAutoCopied && compareUrl) {
      cmdPopoverOpen = true;
    }
  });

  $effect(() => {
    void compareStatus;
    void compareSession;
    void identity;
    compareTipPinned = false;
    compareTipHovered = false;
    stackTipPinned = false;
    stackTipHovered = false;
    originTipPinned = false;
    originTipHovered = false;
    usageTipPinned = false;
    usageTipHovered = false;
  });

  function formatCountdown(sec: number): string {
    const safe = Math.max(0, Math.floor(sec));
    const min = Math.floor(safe / 60);
    const rem = safe % 60;
    return `${min}:${String(rem).padStart(2, '0')}`;
  }

  function formatPlaceOp(ep: CompareEndpoint): string {
    const loc = formatCompareLocation(ep, locale);
    const op = formatCompareOperator(ep, locale);
    const asn = ep.asn ? ` ${ep.asn}` : '';
    return `${loc} · ${op}${asn}`;
  }

  const ms = (x: number) => x.toFixed(1);

  function flag(code?: string): string {
    if (!code || code.length !== 2) return '';
    const cc = code.toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) return '';
    return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
  }

  function typeIcon(ipType: IdentityReadout['ipType']): IconName {
    switch (ipType) {
      case 'datacenter': return 'server';
      case 'residential': return 'house';
      case 'isp': return 'globe';
      case 'mobile': return 'mobile-screen';
      case 'business': return 'briefcase';
      case 'education': return 'graduation-cap';
      case 'government': return 'landmark';
      case 'satellite': return 'satellite-dish';
      default: return 'circle-question';
    }
  }

  let fraudWord = $derived(
    identity.fraudScore < 25
      ? idCopy.fraudLow
      : identity.fraudScore <= 50
        ? idCopy.fraudModLow
        : identity.fraudScore < 75
          ? idCopy.fraudHigh
          : idCopy.fraudCritical,
  );
  let fraudColor = $derived(identity.fraudScore > 50 ? 'var(--warn)' : 'var(--slate-400)');

  let humanPct = $derived(
    typeof identity.humanRatio === 'number' && Number.isFinite(identity.humanRatio)
      ? Math.round(Math.max(0, Math.min(100, identity.humanRatio)) * 10) / 10
      : null,
  );
  let botPct = $derived(humanPct != null ? Math.round((100 - humanPct) * 10) / 10 : null);
  let humanBarColor = $derived(
    identity.humanTier === 'high_auto_cloud' && classState !== 'exempt'
      ? 'var(--warn)'
      : 'rgba(148, 163, 184, 0.55)',
  );
  let humanValueColor = $derived(
    identity.humanTier === 'high_auto_cloud' && classState !== 'exempt'
      ? 'var(--warn)'
      : 'var(--slate-200)',
  );
  let asnDisplay = $derived.by(() => {
    const raw = (identity.asn ?? '').trim();
    if (!raw || raw === '—') return '—';
    if (/^as\d+$/i.test(raw)) return raw.toUpperCase();
    if (/^\d+$/.test(raw)) return `AS${raw}`;
    return raw;
  });
  let usageTextColor = $derived(
    classState === 'leak'
      ? 'var(--leak)'
      : classState === 'contradiction'
        ? 'var(--warn)'
        : classState === 'unknown'
          ? 'var(--slate-400)'
          : 'var(--slate-200)',
  );
  let usageIconColor = $derived(
    classState === 'leak'
      ? 'var(--leak)'
      : classState === 'contradiction'
        ? 'var(--warn)'
        : 'var(--slate-400)',
  );
  let overallDotState = $derived<SignalState>(
    reputationState === 'leak'
      ? 'leak'
      : classState === 'contradiction' || reputationState === 'contradiction'
        ? 'contradiction'
        : reputationState === 'unknown' && (classState === 'unknown' || classState === 'exempt')
          ? 'unknown'
          : 'coherent',
  );
  const pct = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));

  let rawChars = $derived(rtt?.characteristics ?? []);
  let chars = $derived.by(() => {
    const filtered = rawChars.filter((c) => c !== 'low_mtu' && c !== 'pppoe');
    if (filtered.length > 0) return filtered;
    return rawChars.length > 0 ? (['no_obvious_anomalies'] as ConnectionCharacteristic[]) : [];
  });
  let hasProxyRelay = $derived(chars.includes('suspected_proxy_relay'));
  let hasTunneling = $derived(chars.includes('suspected_tunneling'));

  let connSummary = $derived.by(() => {
    if (chars.length === 0) return null;
    if (hasProxyRelay && hasTunneling) {
      return {
        label: idCopy.connChar.suspected_both,
        note: idCopy.connCharNote.suspected_both,
        tone: 'hint' as const,
      };
    }
    if (hasProxyRelay) {
      return {
        label: idCopy.connChar.suspected_proxy_relay,
        note: idCopy.connCharNote.suspected_proxy_relay,
        tone: 'hint' as const,
      };
    }
    if (hasTunneling) {
      return {
        label: idCopy.connChar.suspected_tunneling,
        note: idCopy.connCharNote.suspected_tunneling,
        tone: 'hint' as const,
      };
    }
    if (chars.includes('no_obvious_anomalies')) {
      return {
        label: idCopy.connChar.no_obvious_anomalies,
        note:
          rtt?.mtuClamped && rtt?.serverMTU
            ? idCopy.connCharNote.no_obvious_anomalies_clamped
            : idCopy.connCharNote.no_obvious_anomalies,
        tone: 'neutral' as const,
      };
    }
    return {
      label: idCopy.connChar.inconclusive,
      note: idCopy.connCharNote.inconclusive,
      tone: 'muted' as const,
    };
  });

  $effect(() => {
    void rtt;
    connTipPinned = false;
    connTipHovered = false;
  });
  let reputationColsClass = $derived(
    identity.fraudScoreAvailable
      ? 'sm:grid-cols-2'
      : 'sm:grid-cols-[minmax(0,0.85fr)_minmax(0,0.85fr)_minmax(0,1.3fr)]',
  );
</script>

<svelte:window
  onclick={(e) => {
    const target = e.target as Node;
    if (connTipPinned && connHelpEl && !connHelpEl.contains(target)) {
      connTipPinned = false;
    }
    if (compareTipPinned && compareStripEl && !compareStripEl.contains(target)) {
      compareTipPinned = false;
    }
    if (stackTipPinned && stackBadgeEl && !stackBadgeEl.contains(target)) {
      stackTipPinned = false;
    }
    if (originTipPinned && originBadgeEl && !originBadgeEl.contains(target)) {
      originTipPinned = false;
    }
    if (usageTipPinned && usageBadgeEl && !usageBadgeEl.contains(target)) {
      usageTipPinned = false;
    }
    if (cmdPopoverOpen && compareAnchorEl && !compareAnchorEl.contains(target)) {
      cmdPopoverOpen = false;
    }
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      if (connTipPinned || connTipHovered) {
        connTipPinned = false;
        connTipHovered = false;
      }
      if (compareTipPinned || compareTipHovered) {
        compareTipPinned = false;
        compareTipHovered = false;
      }
      if (stackTipPinned || stackTipHovered) {
        stackTipPinned = false;
        stackTipHovered = false;
      }
      if (originTipPinned || originTipHovered) {
        originTipPinned = false;
        originTipHovered = false;
      }
      if (usageTipPinned || usageTipHovered) {
        usageTipPinned = false;
        usageTipHovered = false;
      }
      if (cmdPopoverOpen) {
        cmdPopoverOpen = false;
      }
    }
  }}
/>

<div class="glass-card rounded-xl" class:scan-focus={active}>
  <header class="relative px-6 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-2.5 min-w-0">
      <Icon name="id-card" class="text-(--slate-400)" />
      <p class="text-sm font-semibold text-white tracking-wide">{idCopy.title}</p>
    </div>

    <div class="flex items-center gap-2 shrink-0" data-nosnippet>
      {#if showCompareTrigger}
        <div class="tc-anchor" bind:this={compareAnchorEl}>
          {#if compareStatus === 'creating'}
            <div class="tc-charm is-listening" role="status" aria-live="polite">
              <span class="tc-sonar-dot" aria-hidden="true"></span>
              <span>{tcCopy.creating}</span>
            </div>
          {:else if compareStatus === 'waiting'}
            <div class="tc-listening-group" role="status" aria-live="polite">
              <button
                type="button"
                class="tc-listening-trigger"
                aria-expanded={cmdPopoverOpen}
                onclick={(e) => {
                  e.stopPropagation();
                  cmdPopoverOpen = !cmdPopoverOpen;
                }}
              >
                <span class="tc-sonar-dot" aria-hidden="true"></span>
                <span class="hidden sm:inline">
                  {compareAutoCopied ? tcCopy.listeningCopied : tcCopy.listeningManual}
                </span>
                <span class="sm:hidden">
                  {compareAutoCopied ? tcCopy.listeningCopiedCompact : tcCopy.listeningManualCompact}
                </span>
                {#if compareRemainingSec > 0}
                  <span class="font-mono tnum text-[11px] text-(--slate-400)">{formatCountdown(compareRemainingSec)}</span>
                {/if}
                <Icon
                  name="chevron-down"
                  class="text-[9px] text-(--slate-500) transition-transform {cmdPopoverOpen ? 'rotate-180' : ''}"
                />
              </button>
              <button
                type="button"
                class="tc-listening-close"
                aria-label={tcCopy.close}
                onclick={() => onCloseCompare?.()}
              >
                <Icon name="xmark" class="text-[11px]" />
              </button>
            </div>

            {#if cmdPopoverOpen && displayCommand}
              <div class="tc-cmd-popover" role="dialog" aria-label={tcCopy.trigger}>
                <div class="flex items-center justify-between gap-2 mb-2">
                  <span class="text-[11px] text-(--slate-400)">
                    {compareAutoCopied ? tcCopy.popoverHintCopied : tcCopy.popoverHintManual}
                  </span>
                  <div
                    class="inline-flex items-center gap-0.5 rounded-md border border-white/10 bg-slate-950/80 p-0.5 shrink-0"
                    role="group"
                    aria-label={tcCopy.osSwitchAria}
                  >
                    {#each ([['unix', tcCopy.osUnix], ['windows', tcCopy.osWindows]] as const) as [key, label]}
                      <button
                        type="button"
                        onclick={() => onChangeCompareOS?.(key)}
                        class="px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors cursor-pointer {compareCmdOS === key
                          ? 'bg-slate-800 text-white'
                          : 'text-(--slate-500) hover:text-slate-200'}"
                      >{label}</button>
                    {/each}
                  </div>
                </div>
                <button
                  type="button"
                  class="tc-popover-cmd"
                  onclick={() => onCopyCompareCommand?.()}
                  title={tcCopy.copyCommand}
                >
                  <code>{displayCommand}</code>
                  <span class="tc-popover-copy">
                    <Icon name={compareAutoCopied ? 'check' : 'copy'} class="text-[10px]" />
                    <span>{compareAutoCopied ? tcCopy.copiedShort : tcCopy.copyCommand}</span>
                  </span>
                </button>
              </div>
            {/if}
          {:else if compareStatus === 'completed'}
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                class="tc-subtle-btn"
                onclick={() => onStartCompare?.()}
                title={tcCopy.charmTooltip}
              >
                <Icon name="rotate-right" class="text-[10px]" />
                <span class="hidden sm:inline">{tcCopy.recompare}</span>
                <span class="sm:hidden">{tcCopy.recompareShort}</span>
              </button>
              <button
                type="button"
                class="tc-icon-close"
                aria-label={tcCopy.close}
                onclick={() => onCloseCompare?.()}
              >
                <Icon name="xmark" class="text-xs" />
              </button>
            </div>
          {:else if compareStatus === 'expired' || compareStatus === 'error'}
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                class="tc-charm"
                onclick={() => onStartCompare?.()}
              >
                <Icon name="rotate-right" class="text-[10px] text-(--slate-400)" />
                <span>{compareStatus === 'expired' ? tcCopy.expiredShort : tcCopy.failedShort}</span>
              </button>
              <button
                type="button"
                class="tc-icon-close"
                aria-label={tcCopy.close}
                onclick={() => onCloseCompare?.()}
              >
                <Icon name="xmark" class="text-xs" />
              </button>
            </div>
          {:else}
            <button
              type="button"
              class="tc-charm"
              title={tcCopy.charmTooltip}
              onclick={() => onStartCompare?.()}
            >
              <span class="tc-charm-prompt" aria-hidden="true">&gt;_</span>
              <span class="hidden sm:inline">{tcCopy.trigger}</span>
              <span class="sm:hidden">{tcCopy.triggerCompact}</span>
              <Icon name="copy" class="text-[11px] text-(--slate-400) ml-0.5 hidden sm:inline-block" />
            </button>
          {/if}
        </div>
      {/if}
      <span class="dot" style="background:{stateVar(overallDotState)}; --_soft:{stateSoft(overallDotState)}"></span>
    </div>
  </header>

  {#if isScanning && !settled}
    <div class="px-6 py-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-x-6 gap-y-4 items-start">
      <div class="lg:col-span-4 space-y-2.5">
        <div class="h-3.5 w-14 bg-slate-800/60 rounded animate-pulse"></div>
        <div class="h-7 w-40 bg-slate-800 rounded animate-pulse"></div>
      </div>
      <div class="lg:col-span-3 space-y-2.5">
        <div class="h-3.5 w-12 bg-slate-800/60 rounded animate-pulse"></div>
        <div class="h-6 w-28 bg-slate-800/50 rounded animate-pulse"></div>
      </div>
      <div class="lg:col-span-3 space-y-2.5">
        <div class="h-3.5 w-12 bg-slate-800/60 rounded animate-pulse"></div>
        <div class="h-6 w-32 bg-slate-800/50 rounded animate-pulse"></div>
      </div>
      <div class="lg:col-span-2 space-y-2.5">
        <div class="h-3.5 w-14 bg-slate-800/60 rounded animate-pulse"></div>
        <div class="h-6 w-20 bg-slate-800/50 rounded animate-pulse"></div>
      </div>
    </div>
    <div class="border-t border-slate-800/90 grid grid-cols-1 lg:grid-cols-2">
      <div class="px-6 py-4 border-b lg:border-b-0 lg:border-r border-slate-800/80 space-y-3">
        <div class="h-4 w-16 bg-slate-800/60 rounded animate-pulse"></div>
        <div class="grid grid-cols-3 gap-4">
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
        </div>
      </div>
      <div class="px-6 py-4 space-y-3">
        <div class="h-4 w-28 bg-slate-800/60 rounded animate-pulse"></div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
          <div class="h-9 bg-slate-800/50 rounded animate-pulse"></div>
        </div>
      </div>
    </div>
  {:else if idle}
    <div class="px-6 py-5 text-sm text-(--slate-500)" data-nosnippet>{m.common.idle}</div>
  {:else}
    <div class:scan-settle={settled} data-nosnippet>
      <!-- Band 1: Compact 4-Column Top-Aligned Exit IP Spec Strip (IP | Location | ISP | Exit Type) -->
      <div class="px-6 py-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-x-6 gap-y-4 items-start">
        <!-- Col 1: Exit IP (+ optional stack preference in label row & secondary IPv6) -->
        <div class="sm:col-span-2 lg:col-span-4 min-w-0" class:tc-ip-matched={isCompareMatched}>
          <div class="relative flex items-center gap-1.5 text-xs text-(--slate-500) mb-1.5 min-w-0" bind:this={stackBadgeEl}>
            <span class="shrink-0">{m.common.exitIP}</span>
            {#if identity.stackPreference}
              <span class="text-(--slate-600) shrink-0" aria-hidden="true">·</span>
              <button
                type="button"
                class="id-meta-tag is-muted truncate"
                aria-expanded={stackTipOpen}
                aria-describedby={stackTipOpen ? 'stack-pref-tip' : undefined}
                onpointerenter={(e) => {
                  if (e.pointerType !== 'touch') {
                    clearOtherTips('stack');
                    stackTipHovered = true;
                  }
                }}
                onpointerleave={(e) => {
                  if (e.pointerType !== 'touch') stackTipHovered = false;
                }}
                onfocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) {
                    clearOtherTips('stack');
                    stackTipHovered = true;
                  }
                }}
                onblur={() => {
                  stackTipHovered = false;
                }}
                onclick={(e) => {
                  e.stopPropagation();
                  clearOtherTips('stack', true);
                  stackTipPinned = !stackTipPinned;
                  if (!stackTipPinned) stackTipHovered = false;
                }}
              >
                <span class="truncate">{idCopy.stackPref[identity.stackPreference]}</span>
              </button>
              {#if stackTipOpen}
                <div id="stack-pref-tip" role="tooltip" class="tc-result-tip is-above">
                  {identity.stackPreference === 'ipv6' ? idCopy.stackPref.tipIpv6 : idCopy.stackPref.tipIpv4}
                </div>
              {/if}
            {/if}
          </div>
          <ExitIPAddress {locale} ip={identity.ip} {revealed} leaked={identity.primaryLeaked} {onToggleReveal} {onCopyFeedback} />
          {#if identity.secondaryIp && identity.secondaryFamily}
            {@const secAddr = revealed ? identity.secondaryIp : (identity.secondaryMasked ?? maskIP(identity.secondaryIp))}
            {@const secAction = revealed ? m.common.ipMask : m.common.ipReveal}
            <div class="mt-2 flex min-w-0 items-center gap-2">
              <span class="text-[10px] font-mono px-1.5 py-0.5 rounded border border-white/10 bg-slate-900/70 text-(--slate-400) shrink-0">
                {identity.secondaryFamily}
              </span>
              <button
                type="button"
                class="min-w-0 break-all text-left font-mono text-xs font-medium hover:text-(--radar-400) transition-colors cursor-pointer"
                style="color:{identity.secondaryLeaked ? 'var(--leak)' : 'var(--slate-300)'}"
                onclick={onToggleReveal}
                title={secAction}
                aria-label={`${identity.secondaryFamily}: ${secAddr}`}
              >{secAddr}</button>
              {#if onCopyFeedback}
                <button
                  type="button"
                  class="shrink-0 text-(--slate-500) hover:text-(--radar-400) transition-colors cursor-pointer"
                  onclick={copySecondaryIP}
                  title={m.common.copyFullIP}
                  aria-label={m.common.copyAction}
                >
                  <Icon name="copy" class="text-xs" />
                </button>
              {/if}
            </div>
          {/if}
        </div>

        <!-- Col 2: Location (+ optional IP origin in label row) -->
        <div class="lg:col-span-3 min-w-0">
          <div class="relative flex items-center gap-1.5 text-xs text-(--slate-500) mb-1.5 min-w-0" bind:this={originBadgeEl}>
            <span class="shrink-0">{idCopy.location}</span>
            {#if originBadge}
              <span class="text-(--slate-600) shrink-0" aria-hidden="true">·</span>
              <button
                type="button"
                class="id-meta-tag is-{originBadge.tone} truncate"
                aria-expanded={originTipOpen}
                aria-describedby={originTipOpen ? 'ip-origin-tip' : undefined}
                onpointerenter={(e) => {
                  if (e.pointerType !== 'touch') {
                    clearOtherTips('origin');
                    originTipHovered = true;
                  }
                }}
                onpointerleave={(e) => {
                  if (e.pointerType !== 'touch') originTipHovered = false;
                }}
                onfocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) {
                    clearOtherTips('origin');
                    originTipHovered = true;
                  }
                }}
                onblur={() => {
                  originTipHovered = false;
                }}
                onclick={(e) => {
                  e.stopPropagation();
                  clearOtherTips('origin', true);
                  originTipPinned = !originTipPinned;
                  if (!originTipPinned) originTipHovered = false;
                }}
              >
                <span class="truncate">{originBadge.label}</span>
              </button>
              {#if originTipOpen}
                <div id="ip-origin-tip" role="tooltip" class="tc-result-tip is-above">
                  <p class="text-(--slate-200)">{originBadge.tip}</p>
                  {#if originBadge.note}
                    <p class="mt-0.5 text-[11px] text-(--slate-400)">{originBadge.note}</p>
                  {/if}
                </div>
              {/if}
            {/if}
          </div>
          <div class="min-h-[32px] flex items-center text-[15px] font-medium text-(--slate-200) min-w-0">
            <span class="truncate" title={identity.geo}>
              {#if flag(identity.countryCode)}<span class="mr-1.5 emoji">{flag(identity.countryCode)}</span>{/if}{identity.geo}
            </span>
          </div>
        </div>

        <!-- Col 3: ISP / ASN -->
        <div class="lg:col-span-3 min-w-0">
          <div class="text-xs text-(--slate-500) mb-1.5">{idCopy.operator}</div>
          <div class="min-h-[32px] flex items-center gap-2 min-w-0">
            <span class="text-[15px] font-medium text-(--slate-200) truncate" title={identity.org}>{identity.org}</span>
            {#if asnDisplay !== '—'}
              <span class="text-xs font-mono text-(--slate-500) shrink-0" title={`${idCopy.asn}: ${asnDisplay}`}>{asnDisplay}</span>
            {/if}
          </div>
        </div>

        <!-- Col 4: Exit Type -->
        <div class="sm:col-span-2 lg:col-span-2 min-w-0 relative" bind:this={usageBadgeEl}>
          <div class="text-xs text-(--slate-500) mb-1.5">{idCopy.exitType}</div>
          <div class="min-h-[32px] flex items-center">
            <button
              type="button"
              class="inline-flex items-center gap-1.5 text-[15px] font-medium cursor-pointer transition-opacity hover:opacity-80 min-w-0"
              style="color:{usageTextColor}"
              aria-expanded={usageTipOpen}
              aria-describedby={usageTipOpen && usageTipNote ? 'usage-type-tip' : undefined}
              onpointerenter={(e) => {
                if (e.pointerType !== 'touch') {
                  clearOtherTips('usage');
                  usageTipHovered = true;
                }
              }}
              onpointerleave={(e) => {
                if (e.pointerType !== 'touch') usageTipHovered = false;
              }}
              onfocus={(e) => {
                if (e.currentTarget.matches(':focus-visible')) {
                  clearOtherTips('usage');
                  usageTipHovered = true;
                }
              }}
              onblur={() => {
                usageTipHovered = false;
              }}
              onclick={(e) => {
                e.stopPropagation();
                clearOtherTips('usage', true);
                usageTipPinned = !usageTipPinned;
                if (!usageTipPinned) usageTipHovered = false;
              }}
            >
              <Icon name={typeIcon(identity.ipType)} class="text-xs shrink-0" style="color:{usageIconColor}" />
              <span class="truncate">{identity.usageLabel}</span>
            </button>
          </div>

          {#if usageTipOpen && usageTipNote}
            <div id="usage-type-tip" role="tooltip" class="tc-result-tip is-end">
              {usageTipNote}
            </div>
          {/if}
        </div>
      </div>

      <!-- Optional Inline Terminal Compare Result Strip (shown only after user runs compare) -->
      {#if completedDiff && completedTerminal}
        {@const verdictText = tcCopy.verdict[completedDiff.reason as keyof typeof tcCopy.verdict] ?? comparePillLabel}
        {@const stripTone = isCompareMatched ? 'var(--sig)' : isCompareSplit ? 'var(--leak)' : 'var(--slate-300)'}
        <div
          class="tc-compare-strip border-t border-slate-800/75 bg-slate-950/35 px-6 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs"
          bind:this={compareStripEl}
        >
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            <span class="tc-charm-prompt shrink-0" aria-hidden="true">&gt;_</span>
            <span class="text-(--slate-500) shrink-0">{tcCopy.terminalExitLabel}</span>
            <span
              class="font-mono font-medium break-all"
              style="color:{isCompareSplit ? 'var(--leak)' : 'var(--slate-100)'}"
            >
              {#if flag(completedTerminal.country)}<span class="mr-1 emoji">{flag(completedTerminal.country)}</span>{/if}{revealed ? completedTerminal.ip : maskIP(completedTerminal.ip)}
            </span>
            <span class="text-(--slate-600) hidden sm:inline" aria-hidden="true">·</span>
            <span class="text-(--slate-400) truncate">{formatPlaceOp(completedTerminal)}</span>
            {#if completedTerminal.connection?.est_mtu}
              <span class="text-(--slate-600) hidden md:inline" aria-hidden="true">·</span>
              <span class="font-mono text-[11px] text-(--slate-500) hidden md:inline">{tcCopy.mtuLabel(completedTerminal.connection.est_mtu)}</span>
            {/if}
          </div>
          <div class="relative shrink-0">
            <button
              type="button"
              class="tc-strip-verdict"
              style="color:{stripTone}"
              aria-expanded={compareTipOpen}
              aria-describedby={compareTipOpen && compareTipNote ? 'tc-result-tip' : undefined}
              onpointerenter={(e) => {
                if (e.pointerType !== 'touch') {
                  clearOtherTips('compare');
                  compareTipHovered = true;
                }
              }}
              onpointerleave={(e) => {
                if (e.pointerType !== 'touch') compareTipHovered = false;
              }}
              onfocus={(e) => {
                if (e.currentTarget.matches(':focus-visible')) {
                  clearOtherTips('compare');
                  compareTipHovered = true;
                }
              }}
              onblur={() => {
                compareTipHovered = false;
              }}
              onclick={(e) => {
                e.stopPropagation();
                clearOtherTips('compare', true);
                compareTipPinned = !compareTipPinned;
                if (!compareTipPinned) compareTipHovered = false;
              }}
            >
              <Icon name={isCompareMatched ? 'circle-check' : isCompareSplit ? 'circle-exclamation' : 'circle-info'} class="text-[11px] shrink-0" />
              <span class="tc-strip-verdict-text">{verdictText}</span>
            </button>
            {#if compareTipOpen && compareTipNote}
              <div id="tc-result-tip" role="tooltip" class="tc-result-tip is-above is-end">
                {compareTipNote}
              </div>
            {/if}
          </div>
        </div>
      {/if}

      <!-- Band 2: 50/50 Split — Left: IP Reputation | Right: Connection Characteristics (aligns with Leak | Browser gutter below) -->
      <div class="border-t border-slate-800/90 grid grid-cols-1 {rtt ? 'lg:grid-cols-2' : ''}">
        <!-- Left 50%: IP Reputation -->
        <div class="px-6 py-4 min-w-0 {rtt ? 'border-b lg:border-b-0 lg:border-r border-slate-800/80' : ''}">
          <div class="flex items-center justify-between gap-2 mb-3.5 min-h-[24px]">
            <span class="text-xs font-medium text-(--slate-400) tracking-wide">{chCopy.labels.exit_reputation}</span>
          </div>

          <div class="grid grid-cols-2 {reputationColsClass} gap-x-4 gap-y-3.5 min-w-0">
            <div class="min-w-0" title={identity.blacklist.length > 0 ? identity.blacklist.join(', ') : undefined}>
              <div class="text-xs text-(--slate-500) mb-1">{idCopy.blacklist}</div>
              {#if identity.blacklist.length > 0}
                {@const blColor = reputationState === 'contradiction' ? 'var(--warn)' : 'var(--leak)'}
                <div class="text-sm font-medium flex items-center gap-1.5 whitespace-nowrap" style="color:{blColor}">
                  <span class="dot" style="background:{blColor}; --_soft:transparent"></span>
                  <span>{idCopy.blacklistHit(identity.blacklist.length)}</span>
                </div>
                <div class="text-[11px] text-(--slate-400) truncate mt-0.5">{identity.blacklist.join(' · ')}</div>
              {:else}
                <div class="text-sm text-(--slate-200)">{idCopy.blacklistClean}</div>
              {/if}
            </div>

            <div class="min-w-0">
              <div class="text-xs text-(--slate-500) mb-1">{chCopy.proxyTorLabel}</div>
              {#if identity.flags.length > 0}
                <div class="flex flex-wrap items-center gap-1.5">
                  {#each identity.flags as f}
                    <span class="inline-flex items-center text-xs font-medium px-2 py-0.5 rounded-md" style="color:var(--leak); background:var(--leak-soft)">{f}</span>
                  {/each}
                </div>
              {:else}
                <div class="text-sm text-(--slate-200)">{chCopy.proxyTorClean}</div>
              {/if}
            </div>

            <div
              class="min-w-0"
              title={humanPct != null && botPct != null
                ? idCopy.humanTooltip(pct(humanPct), pct(botPct))
                : idCopy.humanNoDataTooltip}
            >
              <div class="text-xs text-(--slate-500) mb-1 flex items-baseline gap-1.5">
                <span class="truncate">{idCopy.humanTraffic}</span>
                <span class="text-[10px] text-(--slate-600) shrink-0">{idCopy.humanTrafficPeriod}</span>
              </div>
              {#if humanPct != null}
                <div class="text-sm tnum font-medium" style="color:{humanValueColor}">{pct(humanPct)}%</div>
                <div class="human-thin-bar">
                  <div class="human-thin-fill" style="width:{humanPct}%; background:{humanBarColor}"></div>
                </div>
              {:else}
                <div class="text-sm text-(--slate-500)">{idCopy.humanNoData}</div>
              {/if}
            </div>

            {#if identity.fraudScoreAvailable}
              <div class="min-w-0">
                <div class="text-xs text-(--slate-500) mb-1">{idCopy.fraudScore}</div>
                <div class="text-sm flex flex-wrap items-baseline gap-x-1 sm:whitespace-nowrap">
                  <span class="tnum text-(--slate-200)">{identity.fraudScore}</span>
                  <span class="text-(--slate-600)">/ 100</span>
                  <span style="color:{fraudColor}">({fraudWord})</span>
                </div>
              </div>
            {/if}
          </div>
        </div>

        <!-- Right 50%: Connection Characteristics (4 clean metrics + Band 1 inline label grammar) -->
        {#if rtt}
          <div class="px-6 py-4 min-w-0">
            <div class="relative flex items-center gap-1.5 mb-3.5 min-h-[24px] min-w-0" bind:this={connHelpEl}>
              <span class="text-xs font-medium text-(--slate-400) tracking-wide shrink-0">{idCopy.rttTitle}</span>
              {#if connSummary}
                <span class="text-(--slate-600) shrink-0" aria-hidden="true">·</span>
                <button
                  type="button"
                  class="id-meta-tag is-{connSummary.tone} truncate"
                  aria-expanded={connTipOpen}
                  aria-describedby={connTipOpen && connSummary.note ? 'conn-char-tip' : undefined}
                  onpointerenter={(e) => {
                    if (e.pointerType !== 'touch') {
                      clearOtherTips('conn');
                      connTipHovered = true;
                    }
                  }}
                  onpointerleave={(e) => {
                    if (e.pointerType !== 'touch') connTipHovered = false;
                  }}
                  onfocus={(e) => {
                    if (e.currentTarget.matches(':focus-visible')) {
                      clearOtherTips('conn');
                      connTipHovered = true;
                    }
                  }}
                  onblur={() => {
                    connTipHovered = false;
                  }}
                  onclick={(e) => {
                    e.stopPropagation();
                    clearOtherTips('conn', true);
                    connTipPinned = !connTipPinned;
                    if (!connTipPinned) connTipHovered = false;
                  }}
                >
                  <span class="truncate">{connSummary.label}</span>
                </button>
                {#if connTipOpen && connSummary.note}
                  <div id="conn-char-tip" role="tooltip" class="tc-result-tip is-above">
                    {connSummary.note}
                  </div>
                {/if}
              {/if}
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 min-w-0">
              {#if rtt.clientMinMS != null}
                <div class="min-w-0" title={idCopy.rttClientTooltip(rtt.jitterMS != null ? ms(rtt.jitterMS) : null)}>
                  <div class="text-xs text-(--slate-500) mb-1 truncate">{idCopy.rttLatency}</div>
                  <div class="font-mono text-sm text-(--slate-200) font-medium tnum whitespace-nowrap">
                    {ms(rtt.clientMinMS)}<span class="text-[11px] font-normal text-(--slate-500) ml-0.5">ms</span>
                  </div>
                </div>
              {/if}
              {#if rtt.serverTCPMS != null}
                <div class="min-w-0" title={idCopy.rttTcpTooltip}>
                  <div class="text-xs text-(--slate-500) mb-1 truncate">{idCopy.rttTcp}</div>
                  <div class="font-mono text-sm text-(--slate-200) font-medium tnum whitespace-nowrap">
                    {ms(rtt.serverTCPMS)}<span class="text-[11px] font-normal text-(--slate-500) ml-0.5">ms</span>
                  </div>
                </div>
              {/if}
              {#if rtt.deltaMS != null}
                <div class="min-w-0" title={idCopy.rttDeltaTooltip}>
                  <div class="text-xs text-(--slate-500) mb-1 truncate">{idCopy.rttDelta}</div>
                  <div
                    class="font-mono text-sm font-medium tnum whitespace-nowrap"
                    style="color:{hasProxyRelay ? '#7dd3fc' : 'var(--slate-200)'}"
                  >
                    {hasProxyRelay && rtt.deltaMS > 0 ? `+${ms(rtt.deltaMS)}` : ms(rtt.deltaMS)}<span class="text-[11px] font-normal text-(--slate-500) ml-0.5">ms</span>
                  </div>
                </div>
              {/if}
              {#if rtt.estMTU != null}
                <div class="min-w-0" title={idCopy.rttMtuTooltip(rtt.peerMSS ?? null, rtt.ipVersion ?? null, rtt.mtuClamped, rtt.serverMTU ?? null)}>
                  <div class="text-xs text-(--slate-500) mb-1 truncate">{idCopy.rttMtu}</div>
                  <div
                    class="font-mono text-sm font-medium tnum whitespace-nowrap"
                    style="color:{hasTunneling ? '#7dd3fc' : 'var(--slate-200)'}"
                  >
                    {rtt.estMTU}
                  </div>
                </div>
              {/if}
            </div>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>
