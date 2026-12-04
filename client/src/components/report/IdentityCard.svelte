<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import { formatCompareLocation, formatCompareOperator, formatCompareUsageType } from '../../lib/comparePresentation';
  import { maskIP } from '../../lib/ipDisplay';
  import type { IdentityReadout, RTTReadout, SignalState } from '../../lib/report';
  import type { CompareEndpoint, CompareSession, CompareUIStatus, ConnectionCharacteristic } from '../../lib/types';
  import type { IconName } from '../../lib/icons';
  import { stateVar, stateSoft } from '../../lib/report';
  import ExitIPAddress from './ExitIPAddress.svelte';
  import Icon from '../Icon.svelte';

  interface Props {
    locale?: Locale;
    identity: IdentityReadout;
    rtt?: RTTReadout;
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
  let tcCopy = $derived(idCopy.terminalCompare);
  let showCompareTrigger = $derived(Boolean(onStartCompare && !isScanning && !idle && identity.present));

  let cmdPopoverOpen = $state(false);
  let compareAnchorEl = $state<HTMLDivElement | null>(null);
  let compareTipPinned = $state(false);
  let compareTipHovered = $state(false);
  let compareBadgeEl = $state<HTMLDivElement | null>(null);
  let compareTipOpen = $derived(compareTipPinned || compareTipHovered);
  let stackTipPinned = $state(false);
  let stackTipHovered = $state(false);
  let stackTipOpen = $derived(stackTipPinned || stackTipHovered);
  let usageTipPinned = $state(false);
  let usageTipHovered = $state(false);
  let usageTipOpen = $derived(usageTipPinned || usageTipHovered);
  let usageTipNote = $derived(m.common.usageTypeNote[identity.ipType] ?? '');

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
    compareUrl ? `${compareCmdOS === 'windows' ? 'curl.exe' : 'curl'} -s ${compareUrl}` : '',
  );
  let completedDiff = $derived(
    compareStatus === 'completed' && compareSession?.terminal && compareSession.comparison
      ? compareSession.comparison
      : null,
  );
  let completedTerminal = $derived(completedDiff ? (compareSession?.terminal ?? null) : null);
  let isCompareMatched = $derived(completedDiff?.state === 'same_ip');
  let isCompareSplit = $derived(completedDiff?.state === 'different_exit');
  let comparePillTone = $derived<'sig' | 'leak' | 'neutral'>(
    isCompareMatched ? 'sig' : isCompareSplit ? 'leak' : 'neutral',
  );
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
    const asn = ep.asn ? ` (${ep.asn})` : '';
    return `${loc} · ${op}${asn}`;
  }

  function formatTypeMtu(ep: CompareEndpoint): string {
    const parts = [formatCompareUsageType(ep, locale)];
    if (ep.connection?.est_mtu) {
      parts.push(tcCopy.mtuLabel(ep.connection.est_mtu));
    }
    return parts.join(' · ');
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
      : identity.fraudScore < 50
        ? idCopy.fraudModLow
        : identity.fraudScore < 75
          ? idCopy.fraudHigh
          : idCopy.fraudCritical,
  );
  let fraudColor = $derived(identity.fraudScore >= 50 ? 'var(--leak)' : 'var(--slate-400)');

  let humanPct = $derived(
    typeof identity.humanRatio === 'number' && Number.isFinite(identity.humanRatio)
      ? Math.round(Math.max(0, Math.min(100, identity.humanRatio)) * 10) / 10
      : null,
  );
  let botPct = $derived(humanPct != null ? Math.round((100 - humanPct) * 10) / 10 : null);
  let humanWord = $derived(
    humanPct == null ? '' : humanPct >= 70 ? idCopy.humanHigh : humanPct >= 40 ? idCopy.humanMid : idCopy.humanLow,
  );
  let asnDisplay = $derived.by(() => {
    const raw = (identity.asn ?? '').trim();
    if (!raw || raw === '—') return '—';
    if (/^as\d+$/i.test(raw)) return raw.toUpperCase();
    if (/^\d+$/.test(raw)) return `AS${raw}`;
    return raw;
  });
  let usageBadgeState = $derived<SignalState>(
    identity.state === 'coherent' && identity.ipType === 'datacenter' ? 'unknown' : identity.state,
  );
  const pct = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));

  let rawChars = $derived(rtt?.characteristics ?? []);
  let chars = $derived.by(() => {
    const filtered = rawChars.filter((c) => c !== 'low_mtu' && c !== 'pppoe');
    if (filtered.length > 0) return filtered;
    return rawChars.length > 0 ? (['no_obvious_anomalies'] as ConnectionCharacteristic[]) : [];
  });
  let hasProxyRelay = $derived(chars.includes('suspected_proxy_relay'));

  let connTipPinned = $state<ConnectionCharacteristic | null>(null);
  let connTipHovered = $state<ConnectionCharacteristic | null>(null);
  let activeConnChar = $derived<ConnectionCharacteristic | null>(connTipPinned ?? connTipHovered);
  let connHelpEl = $state<HTMLDivElement | null>(null);

  function noteForChar(c: ConnectionCharacteristic): string {
    switch (c) {
      case 'suspected_tunneling':
        return idCopy.connCharNote.suspected_tunneling;
      case 'suspected_proxy_relay':
        return idCopy.connCharNote.suspected_proxy_relay;
      case 'no_obvious_anomalies':
        return rtt?.mtuClamped && rtt?.serverMTU
          ? idCopy.connCharNote.no_obvious_anomalies_clamped
          : idCopy.connCharNote.no_obvious_anomalies;
      case 'inconclusive':
        return idCopy.connCharNote.inconclusive;
      default:
        return '';
    }
  }

  let activeConnNote = $derived(activeConnChar ? noteForChar(activeConnChar) : '');

  $effect(() => {
    void rtt;
    connTipPinned = null;
    connTipHovered = null;
  });

  function charIcon(c: ConnectionCharacteristic): IconName {
    switch (c) {
      case 'no_obvious_anomalies':
        return 'circle-check';
      case 'suspected_tunneling':
        return 'shield-halved';
      case 'suspected_proxy_relay':
        return 'route';
      default:
        return 'circle-question';
    }
  }
</script>

<svelte:window
  onclick={(e) => {
    const target = e.target as Node;
    if (connTipPinned && connHelpEl && !connHelpEl.contains(target)) {
      connTipPinned = null;
    }
    if (compareTipPinned && compareBadgeEl && !compareBadgeEl.contains(target)) {
      compareTipPinned = false;
    }
    if (stackTipPinned && compareBadgeEl && !compareBadgeEl.contains(target)) {
      stackTipPinned = false;
    }
    if (usageTipPinned && compareBadgeEl && !compareBadgeEl.contains(target)) {
      usageTipPinned = false;
    }
    if (cmdPopoverOpen && compareAnchorEl && !compareAnchorEl.contains(target)) {
      cmdPopoverOpen = false;
    }
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape') {
      if (connTipPinned || connTipHovered) {
        connTipPinned = null;
        connTipHovered = null;
      }
      if (compareTipPinned || compareTipHovered) {
        compareTipPinned = false;
        compareTipHovered = false;
      }
      if (stackTipPinned || stackTipHovered) {
        stackTipPinned = false;
        stackTipHovered = false;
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

<div class="glass-card rounded-xl p-6" class:scan-focus={active}>
  <header class="relative flex flex-wrap items-center justify-between gap-2 mb-5">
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
      <span class="dot" style="background:{stateVar(identity.state)}; --_soft:{stateSoft(identity.state)}"></span>
    </div>
  </header>

  {#if isScanning && !settled}
    <div class="flex flex-col md:flex-row gap-6">
      <div class="md:w-[30%] space-y-3">
        <div class="h-8 w-44 bg-slate-800 rounded animate-pulse"></div>
        <div class="h-6 w-24 bg-slate-800/60 rounded animate-pulse"></div>
      </div>
      <div class="flex-1 grid grid-cols-2 lg:grid-cols-3 gap-4">
        {#each Array(6) as _}<div class="h-10 bg-slate-800/50 rounded animate-pulse"></div>{/each}
      </div>
    </div>
    <div class="mt-5 pt-4 border-t border-slate-800 space-y-2.5">
      <div class="h-3.5 w-28 bg-slate-800/70 rounded animate-pulse"></div>
      <div class="flex flex-wrap gap-6">
        <div class="h-4 w-24 bg-slate-800/50 rounded animate-pulse"></div>
        <div class="h-4 w-24 bg-slate-800/50 rounded animate-pulse"></div>
        <div class="h-4 w-20 bg-slate-800/50 rounded animate-pulse"></div>
      </div>
      <div class="h-5 w-28 bg-slate-800/40 rounded-full animate-pulse"></div>
    </div>
  {:else if idle}
    <div class="text-sm text-(--slate-500)" data-nosnippet>{m.common.idle}</div>
  {:else}
    <div class:scan-settle={settled} data-nosnippet>
      <div class="flex flex-col md:flex-row gap-6">
        <div
          class="md:w-[30%] md:border-r border-slate-800 md:pr-6 flex flex-col justify-center min-w-0"
          class:tc-ip-matched={isCompareMatched}
        >
          <div class="text-xs text-(--slate-500) mb-1.5">{m.common.exitIP}</div>
          <ExitIPAddress {locale} ip={identity.ip} {revealed} {onToggleReveal} {onCopyFeedback} />
          {#if identity.secondaryIp && identity.secondaryFamily}
            {@const secAddr = revealed ? identity.secondaryIp : (identity.secondaryMasked ?? maskIP(identity.secondaryIp))}
            {@const secAction = revealed ? m.common.ipMask : m.common.ipReveal}
            <div class="mt-2 flex min-w-0 items-center gap-2">
              <span class="text-[10px] font-mono px-1.5 py-0.5 rounded border border-white/10 bg-slate-900/70 text-(--slate-400) shrink-0">
                {identity.secondaryFamily}
              </span>
              <button
                type="button"
                class="min-w-0 break-all text-left font-mono text-xs sm:text-sm font-medium hover:text-(--radar-400) transition-colors cursor-pointer"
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
          <div class="relative mt-3.5 flex flex-wrap items-center gap-2" bind:this={compareBadgeEl}>
            <button
              type="button"
              class="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-md cursor-pointer transition-opacity hover:opacity-90"
              style="color:{stateVar(usageBadgeState)}; background:{stateSoft(usageBadgeState)}"
              aria-expanded={usageTipOpen}
              aria-describedby={usageTipOpen && usageTipNote ? 'usage-type-tip' : undefined}
              onpointerenter={(e) => {
                if (e.pointerType !== 'touch') {
                  compareTipHovered = false;
                  stackTipHovered = false;
                  usageTipHovered = true;
                }
              }}
              onpointerleave={(e) => {
                if (e.pointerType !== 'touch') usageTipHovered = false;
              }}
              onfocus={(e) => {
                if (e.currentTarget.matches(':focus-visible')) {
                  compareTipHovered = false;
                  stackTipHovered = false;
                  usageTipHovered = true;
                }
              }}
              onblur={() => {
                usageTipHovered = false;
              }}
              onclick={(e) => {
                e.stopPropagation();
                compareTipPinned = false;
                stackTipPinned = false;
                usageTipPinned = !usageTipPinned;
                if (!usageTipPinned) usageTipHovered = false;
              }}
            >
              <Icon name={typeIcon(identity.ipType)} />
              <span>{identity.usageLabel}</span>
            </button>
            {#if usageTipOpen && usageTipNote && !compareTipOpen && !stackTipOpen}
              <div id="usage-type-tip" role="tooltip" class="tc-result-tip">
                {usageTipNote}
              </div>
            {/if}
            {#each identity.flags as f}
              <span class="inline-flex items-center text-xs font-medium px-2 py-1 rounded-md" style="color:var(--leak); background:var(--leak-soft)">{f}</span>
            {/each}
            {#if identity.stackPreference}
              <button
                type="button"
                class="tc-result-pill is-neutral"
                aria-expanded={stackTipOpen}
                aria-describedby={stackTipOpen ? 'stack-pref-tip' : undefined}
                onpointerenter={(e) => {
                  if (e.pointerType !== 'touch') {
                    compareTipHovered = false;
                    usageTipHovered = false;
                    stackTipHovered = true;
                  }
                }}
                onpointerleave={(e) => {
                  if (e.pointerType !== 'touch') stackTipHovered = false;
                }}
                onfocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) {
                    compareTipHovered = false;
                    usageTipHovered = false;
                    stackTipHovered = true;
                  }
                }}
                onblur={() => {
                  stackTipHovered = false;
                }}
                onclick={(e) => {
                  e.stopPropagation();
                  compareTipPinned = false;
                  usageTipPinned = false;
                  stackTipPinned = !stackTipPinned;
                  if (!stackTipPinned) stackTipHovered = false;
                }}
              >
                <span>{idCopy.stackPref[identity.stackPreference]}</span>
              </button>
              {#if stackTipOpen && !compareTipOpen && !usageTipOpen}
                <div id="stack-pref-tip" role="tooltip" class="tc-result-tip">
                  {identity.stackPreference === 'ipv6' ? idCopy.stackPref.tipIpv6 : idCopy.stackPref.tipIpv4}
                </div>
              {/if}
            {/if}
            {#if completedDiff && completedTerminal}
              <button
                type="button"
                class="tc-result-pill is-{comparePillTone}"
                aria-expanded={compareTipOpen}
                aria-describedby={compareTipOpen ? 'tc-result-tip' : undefined}
                onpointerenter={(e) => {
                  if (e.pointerType !== 'touch') {
                    usageTipHovered = false;
                    stackTipHovered = false;
                    compareTipHovered = true;
                  }
                }}
                onpointerleave={(e) => {
                  if (e.pointerType !== 'touch') compareTipHovered = false;
                }}
                onfocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) {
                    usageTipHovered = false;
                    stackTipHovered = false;
                    compareTipHovered = true;
                  }
                }}
                onblur={() => {
                  compareTipHovered = false;
                }}
                onclick={(e) => {
                  e.stopPropagation();
                  usageTipPinned = false;
                  stackTipPinned = false;
                  compareTipPinned = !compareTipPinned;
                  if (!compareTipPinned) compareTipHovered = false;
                }}
              >
                <span class="tc-result-dot" aria-hidden="true"></span>
                <span>{comparePillLabel}</span>
              </button>
              {#if compareTipOpen}
                <div id="tc-result-tip" role="tooltip" class="tc-result-tip">
                  <div class="tc-result-tip-head">
                    <span class="tc-charm-prompt" aria-hidden="true">&gt;_</span>
                    <span class="text-(--slate-400)">{tcCopy.terminalExitLabel}</span>
                    <span
                      class="font-mono font-semibold break-all"
                      style="color:{isCompareSplit ? 'var(--leak)' : '#ffffff'}"
                    >
                      {#if flag(completedTerminal.country)}<span class="mr-1 emoji">{flag(completedTerminal.country)}</span>{/if}{revealed ? completedTerminal.ip : maskIP(completedTerminal.ip)}
                    </span>
                  </div>
                  <div class="tc-result-tip-meta">
                    <span>{formatPlaceOp(completedTerminal)}</span>
                    <span class="text-(--slate-600)">·</span>
                    <span class="font-mono">{formatTypeMtu(completedTerminal)}</span>
                  </div>
                  {#if compareTipNote}
                    <p class="tc-result-tip-note">{compareTipNote}</p>
                  {/if}
                </div>
              {/if}
            {/if}
          </div>
        </div>

        <div class="flex-1 grid grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-5 min-w-0">
          <div class="min-w-0">
            <div class="text-xs text-(--slate-500) mb-1 flex items-center gap-1.5">
              <Icon name="location-dot" class="text-[10px]" /> {idCopy.location}
            </div>
            <div class="text-sm text-(--slate-200) truncate" title={identity.geo}>
              {#if flag(identity.countryCode)}<span class="mr-1 emoji">{flag(identity.countryCode)}</span>{/if}{identity.geo}
            </div>
          </div>

          <div class="min-w-0">
            <div class="text-xs text-(--slate-500) mb-1 flex items-center gap-1.5">
              <Icon name="building" class="text-[10px]" /> {idCopy.operator}
            </div>
            <div class="text-sm text-(--slate-200) truncate" title={identity.org}>{identity.org}</div>
          </div>

          <div class="min-w-0">
            <div class="text-xs text-(--slate-500) mb-1 flex items-center gap-1.5">
              <Icon name="network-wired" class="text-[10px]" /> {idCopy.asn}
            </div>
            <div class="text-sm font-mono text-(--slate-200) truncate" title={asnDisplay}>{asnDisplay}</div>
          </div>

          <div class="min-w-0">
            <div class="text-xs text-(--slate-500) mb-1 flex items-center gap-1.5">
              <Icon name="shield-halved" class="text-[10px]" /> {idCopy.fraudScore}
            </div>
            <div class="text-sm flex flex-wrap items-baseline gap-x-1 sm:whitespace-nowrap">
              <span class="tnum text-(--slate-200)">{identity.fraudScore}</span>
              <span class="text-(--slate-600)">/ 100</span>
              <span style="color:{fraudColor}">({fraudWord})</span>
            </div>
          </div>

          <div class="min-w-0">
            <div class="text-xs text-(--slate-500) mb-1 flex items-center gap-1.5">
              <Icon name="list-check" class="text-[10px]" /> {idCopy.blacklist}
            </div>
            <div class="text-sm flex flex-wrap items-center gap-1.5 sm:whitespace-nowrap">
              <span class="dot" style="background:{identity.blacklist.length ? 'var(--leak)' : 'var(--sig)'}; --_soft:transparent"></span>
              <span style="color:{identity.blacklist.length ? 'var(--leak)' : 'var(--slate-200)'}">{identity.blacklist.length ? idCopy.blacklistHit(identity.blacklist.length) : idCopy.blacklistClean}</span>
            </div>
          </div>

          <div
            class="min-w-0"
            title={humanPct != null && botPct != null
              ? idCopy.humanTooltip(pct(humanPct), pct(botPct))
              : idCopy.humanNoDataTooltip}
          >
            <div class="text-xs text-(--slate-500) mb-1 flex items-center gap-1.5">
              <Icon name="users" class="text-[10px]" /> {idCopy.humanTraffic}
              <span class="text-[10px] text-(--slate-600)">{idCopy.humanTrafficPeriod}</span>
            </div>
            {#if humanPct != null}
              <div class="text-sm flex flex-wrap items-baseline gap-x-1 sm:whitespace-nowrap">
                <span class="tnum text-(--slate-200)">{pct(humanPct)}%</span>
                <span class="text-(--slate-400)">({humanWord})</span>
              </div>
            {:else}
              <div class="text-sm text-(--slate-500)">{idCopy.humanNoData}</div>
            {/if}
          </div>
        </div>
      </div>

      {#if rtt}
        <div class="mt-5 pt-4 border-t border-slate-800 min-w-0">
          <div class="flex items-center justify-between gap-2 mb-2.5">
            <span class="text-xs font-mono text-(--slate-500) tracking-wider">{idCopy.rttTitle}</span>
            <span class="text-[10px] text-(--slate-600) shrink-0" title={idCopy.rttBetaTooltip}>{idCopy.rttBeta}</span>
          </div>
          <div class="flex flex-wrap gap-x-7 gap-y-2">
            {#if rtt.clientMinMS != null}
              <div title={idCopy.rttClientTooltip(rtt.jitterMS != null ? ms(rtt.jitterMS) : null)}>
                <span class="text-xs text-(--slate-500)">{idCopy.rttLatency}</span>
                <span class="text-sm text-(--slate-200) tnum ml-1.5">{ms(rtt.clientMinMS)}</span>
                <span class="text-xs text-(--slate-600)">ms</span>
              </div>
            {/if}
            {#if rtt.serverTCPMS != null}
              <div title={idCopy.rttTcpTooltip}>
                <span class="text-xs text-(--slate-500)">{idCopy.rttTcp}</span>
                <span class="text-sm text-(--slate-200) tnum ml-1.5">{ms(rtt.serverTCPMS)}</span>
                <span class="text-xs text-(--slate-600)">ms</span>
              </div>
            {/if}
            {#if rtt.deltaMS != null}
              <div title={idCopy.rttDeltaTooltip}>
                <span class="text-xs text-(--slate-500)">{idCopy.rttDelta}</span>
                <span class="text-sm text-(--slate-200) tnum ml-1.5">{hasProxyRelay && rtt.deltaMS > 0 ? `+${ms(rtt.deltaMS)}` : ms(rtt.deltaMS)}</span>
                <span class="text-xs text-(--slate-600)">ms</span>
              </div>
            {/if}
            {#if rtt.estMTU != null}
              <div title={idCopy.rttMtuTooltip(rtt.peerMSS ?? null, rtt.ipVersion ?? null, rtt.mtuClamped, rtt.serverMTU ?? null)}>
                <span class="text-xs text-(--slate-500)">{idCopy.rttMtu}</span>
                <span class="text-sm text-(--slate-200) tnum ml-1.5">{rtt.estMTU}</span>
              </div>
            {/if}
          </div>
          {#if chars.length}
            <div class="relative mt-3 flex flex-wrap items-center gap-1.5" bind:this={connHelpEl}>
              {#each chars as c}
                {@const isOpen = activeConnChar === c}
                <button
                  type="button"
                  class="conn-char-pill"
                  aria-expanded={isOpen}
                  aria-describedby={isOpen && activeConnNote ? 'conn-char-tip' : undefined}
                  onpointerenter={(e) => {
                    if (e.pointerType !== 'touch') connTipHovered = c;
                  }}
                  onpointerleave={(e) => {
                    if (e.pointerType !== 'touch' && connTipHovered === c) connTipHovered = null;
                  }}
                  onfocus={(e) => {
                    if (e.currentTarget.matches(':focus-visible')) connTipHovered = c;
                  }}
                  onblur={() => {
                    if (connTipHovered === c) connTipHovered = null;
                  }}
                  onclick={(e) => {
                    e.stopPropagation();
                    const next = connTipPinned === c ? null : c;
                    connTipPinned = next;
                    if (!next) connTipHovered = null;
                  }}
                >
                  <Icon name={charIcon(c)} class="text-[10px] text-(--slate-400)" />
                  <span>{idCopy.connChar[c]}</span>
                </button>
              {/each}
              {#if activeConnNote}
                <div id="conn-char-tip" role="tooltip" class="conn-help-tip">
                  {activeConnNote}
                </div>
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</div>
