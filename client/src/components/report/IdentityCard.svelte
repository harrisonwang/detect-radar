<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import { formatCompareLocation, formatCompareOperator, formatCompareUsageType } from '../../lib/comparePresentation';
  import { maskIP } from '../../lib/ipDisplay';
  import type { IdentityReadout, RTTReadout, SignalState } from '../../lib/report';
  import type { CompareEndpoint, CompareSession, CompareUIStatus, ConnectionCharacteristic } from '../../lib/types';
  import { stateVar, stateSoft } from '../../lib/report';
  import ExitIPAddress from './ExitIPAddress.svelte';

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
  let isCompareDiverged = $derived(Boolean(completedDiff && completedTerminal && completedDiff.state !== 'same_ip'));
  let isCompareSplit = $derived(completedDiff?.state === 'different_exit');

  let divergedNote = $derived.by(() => {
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

  function typeIcon(ipType: IdentityReadout['ipType']): string {
    switch (ipType) {
      case 'datacenter': return 'fa-server';
      case 'residential': return 'fa-house';
      case 'mobile': return 'fa-mobile-screen';
      default: return 'fa-circle-question';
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

  let chars = $derived(rtt?.characteristics ?? []);
  let hasPPPoE = $derived(chars.includes('pppoe'));
  let hasLowMTU = $derived(chars.includes('low_mtu'));
  let hasTunneling = $derived(chars.includes('suspected_tunneling'));
  let hasProxyRelay = $derived(chars.includes('suspected_proxy_relay'));
  let hasNoAnomalies = $derived(chars.includes('no_obvious_anomalies'));
  let hasInconclusive = $derived(chars.includes('inconclusive'));

  let connTipPinned = $state(false);
  let connTipHovered = $state(false);
  let connTipOpen = $derived(connTipPinned || connTipHovered);
  let connHelpEl = $state<HTMLDivElement | null>(null);

  let connNote = $derived.by(() => {
    if (!rtt) return '';
    if (hasPPPoE && hasProxyRelay) return idCopy.connCharNote.pppoe_proxy;
    if (hasTunneling && hasProxyRelay) return idCopy.connCharNote.tunnel_proxy;
    if (hasPPPoE) return idCopy.connCharNote.pppoe;
    if (hasTunneling) return idCopy.connCharNote.suspected_tunneling;
    if (hasLowMTU) return idCopy.connCharNote.low_mtu;
    if (hasProxyRelay) return idCopy.connCharNote.suspected_proxy_relay;
    if (hasNoAnomalies) {
      return rtt.mtuClamped && rtt.serverMTU
        ? idCopy.connCharNote.no_obvious_anomalies_clamped(rtt.serverMTU)
        : idCopy.connCharNote.no_obvious_anomalies;
    }
    if (hasInconclusive) return idCopy.connCharNote.inconclusive;
    return '';
  });

  $effect(() => {
    void rtt;
    void connNote;
    connTipPinned = false;
    connTipHovered = false;
  });

  function charIcon(c: ConnectionCharacteristic): string {
    switch (c) {
      case 'no_obvious_anomalies':
        return 'fa-circle-check';
      case 'pppoe':
        return 'fa-plug';
      case 'low_mtu':
        return 'fa-compress';
      case 'suspected_tunneling':
        return 'fa-layer-group';
      case 'suspected_proxy_relay':
        return 'fa-route';
      default:
        return 'fa-circle-question';
    }
  }
</script>

<svelte:window
  onclick={(e) => {
    const target = e.target as Node;
    if (connTipPinned && connHelpEl && !connHelpEl.contains(target)) {
      connTipPinned = false;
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
      if (cmdPopoverOpen) {
        cmdPopoverOpen = false;
      }
    }
  }}
/>

<div class="glass-card rounded-xl p-6" class:scan-focus={active}>
  <header class="relative flex flex-wrap items-center justify-between gap-2 mb-5">
    <div class="flex items-center gap-2.5 min-w-0">
      <i class="fa-solid fa-id-card text-(--slate-400)"></i>
      <p class="text-sm font-semibold text-white tracking-wide">{idCopy.title}</p>
    </div>

    <div class="flex items-center gap-2.5 shrink-0">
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
                <i
                  class="fa-solid fa-chevron-down text-[9px] text-(--slate-500) transition-transform {cmdPopoverOpen ? 'rotate-180' : ''}"
                  aria-hidden="true"
                ></i>
              </button>
              <button
                type="button"
                class="tc-listening-close"
                aria-label={tcCopy.close}
                onclick={() => onCloseCompare?.()}
              >
                <i class="fa-solid fa-xmark text-[11px]" aria-hidden="true"></i>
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
                    <i class="{compareAutoCopied ? 'fa-solid fa-check' : 'fa-regular fa-copy'} text-[10px]" aria-hidden="true"></i>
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
                <i class="fa-solid fa-rotate-right text-[10px]" aria-hidden="true"></i>
                <span class="hidden sm:inline">{tcCopy.recompare}</span>
                <span class="sm:hidden">{tcCopy.recompareShort}</span>
              </button>
              <button
                type="button"
                class="tc-icon-close"
                aria-label={tcCopy.close}
                onclick={() => onCloseCompare?.()}
              >
                <i class="fa-solid fa-xmark text-xs" aria-hidden="true"></i>
              </button>
            </div>
          {:else if compareStatus === 'expired' || compareStatus === 'error'}
            <div class="flex items-center gap-1.5">
              <button
                type="button"
                class="tc-charm"
                onclick={() => onStartCompare?.()}
              >
                <i class="fa-solid fa-rotate-right text-[10px] text-(--slate-400)" aria-hidden="true"></i>
                <span>{compareStatus === 'expired' ? tcCopy.expiredShort : tcCopy.failedShort}</span>
              </button>
              <button
                type="button"
                class="tc-icon-close"
                aria-label={tcCopy.close}
                onclick={() => onCloseCompare?.()}
              >
                <i class="fa-solid fa-xmark text-xs" aria-hidden="true"></i>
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
              <span>{tcCopy.trigger}</span>
              <i class="fa-regular fa-copy text-[11px] text-(--slate-400) ml-0.5" aria-hidden="true"></i>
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
  {:else if idle}
    <p class="text-sm text-(--slate-500)">{m.common.idle}</p>
  {:else}
    <div class:scan-settle={settled}>
      <div class="flex flex-col md:flex-row gap-6">
        <div
          class="md:w-[30%] md:border-r border-slate-800 md:pr-6 flex flex-col justify-center min-w-0"
          class:tc-ip-matched={isCompareMatched}
        >
          <div class="text-xs text-(--slate-500) mb-1.5">{m.common.exitIP}</div>
          <ExitIPAddress {locale} ip={identity.ip} {revealed} {onToggleReveal} {onCopyFeedback} />
          <div class="mt-3.5 flex flex-wrap items-center gap-2">
            <span
              class="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-md"
              style="color:{stateVar(usageBadgeState)}; background:{stateSoft(usageBadgeState)}"
            >
              <i class="fa-solid {typeIcon(identity.ipType)}"></i>{identity.usageLabel}
            </span>
            {#if isCompareMatched}
              <span
                class="tc-matched-badge"
                title={tcCopy.matchedTooltip(completedTerminal?.connection?.est_mtu)}
              >
                <span class="dot" style="width:6px; height:6px; background:var(--sig); --_soft:transparent" aria-hidden="true"></span>
                <span>{tcCopy.matchedBadge}</span>
              </span>
            {/if}
          </div>
        </div>

        <div class="flex-1 grid grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-5 min-w-0">
          <div class="min-w-0">
            <div class="text-xs text-(--slate-500) mb-1 flex items-center gap-1.5">
              <i class="fa-solid fa-location-dot text-[10px]"></i> {idCopy.location}
            </div>
            <div class="text-sm text-(--slate-200) truncate" title={identity.geo}>
              {#if flag(identity.countryCode)}<span class="mr-1 emoji">{flag(identity.countryCode)}</span>{/if}{identity.geo}
            </div>
          </div>

          <div class="min-w-0">
            <div class="text-xs text-(--slate-500) mb-1 flex items-center gap-1.5">
              <i class="fa-solid fa-building text-[10px]"></i> {idCopy.operator}
            </div>
            <div class="text-sm text-(--slate-200) truncate" title={identity.org}>{identity.org}</div>
          </div>

          <div class="min-w-0">
            <div class="text-xs text-(--slate-500) mb-1 flex items-center gap-1.5">
              <i class="fa-solid fa-network-wired text-[10px]"></i> {idCopy.asn}
            </div>
            <div class="text-sm font-mono text-(--slate-200) truncate" title={asnDisplay}>{asnDisplay}</div>
          </div>

          <div class="min-w-0">
            <div class="text-xs text-(--slate-500) mb-1 flex items-center gap-1.5">
              <i class="fa-solid fa-shield-halved text-[10px]"></i> {idCopy.fraudScore}
            </div>
            <div class="text-sm flex flex-wrap items-baseline gap-x-1 sm:whitespace-nowrap">
              <span class="tnum text-(--slate-200)">{identity.fraudScore}</span>
              <span class="text-(--slate-600)">/ 100</span>
              <span style="color:{fraudColor}">({fraudWord})</span>
            </div>
          </div>

          <div class="min-w-0">
            <div class="text-xs text-(--slate-500) mb-1 flex items-center gap-1.5">
              <i class="fa-solid fa-list-check text-[10px]"></i> {idCopy.blacklist}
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
              <i class="fa-solid fa-users text-[10px]"></i> {idCopy.humanTraffic}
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

      {#if identity.flags.length || identity.exposure.length}
        <div class="mt-3 flex flex-wrap gap-1.5">
          {#each identity.flags as f}
            <span class="text-[10px] font-mono px-1.5 py-0.5 rounded" style="color:var(--leak); background:var(--leak-soft)">{f}</span>
          {/each}
          {#each identity.exposure as e}
            <span class="text-[10px] font-mono px-1.5 py-0.5 rounded" style="color:var(--warn); background:var(--warn-soft)">{e}</span>
          {/each}
        </div>
      {/if}

      {#if isCompareDiverged && completedTerminal}
        <div class="mt-5 pt-4 border-t border-slate-800 scan-settle">
          <div class="tc-inline-diff" class:is-split={isCompareSplit}>
            <div class="tc-inline-main">
              <div class="tc-inline-label">
                <span class="tc-charm-prompt" aria-hidden="true">&gt;_</span>
                <span>{tcCopy.terminalExitLabel}</span>
                <span class="tc-inline-tag" class:is-leak={isCompareSplit}>
                  {isCompareSplit ? tcCopy.splitTag : tcCopy.sameNetTag}
                </span>
              </div>
              <div class="tc-inline-data">
                <span
                  class="font-mono text-sm font-semibold break-all"
                  style="color:{isCompareSplit ? 'var(--leak)' : '#ffffff'}"
                >
                  {#if flag(completedTerminal.country)}<span class="mr-1 emoji">{flag(completedTerminal.country)}</span>{/if}{revealed ? completedTerminal.ip : maskIP(completedTerminal.ip)}
                </span>
                <span class="text-xs text-(--slate-300) break-words">{formatPlaceOp(completedTerminal)}</span>
                <span class="text-xs font-mono text-(--slate-400) shrink-0">{formatTypeMtu(completedTerminal)}</span>
              </div>
            </div>
            {#if divergedNote}
              <p class="tc-inline-note">{divergedNote}</p>
            {/if}
          </div>
        </div>
      {/if}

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
                <span class="conn-char-pill">
                  <i class="fa-solid {charIcon(c)} text-[10px] text-(--slate-400)" aria-hidden="true"></i>
                  <span>{idCopy.connChar[c]}</span>
                </span>
              {/each}
              {#if connNote}
                <button
                  type="button"
                  class="conn-help-btn"
                  aria-label={idCopy.connCharHelpLabel}
                  aria-expanded={connTipOpen}
                  aria-describedby={connTipOpen ? 'conn-char-tip' : undefined}
                  onpointerenter={(e) => {
                    if (e.pointerType !== 'touch') connTipHovered = true;
                  }}
                  onpointerleave={(e) => {
                    if (e.pointerType !== 'touch') connTipHovered = false;
                  }}
                  onfocus={(e) => {
                    if (e.currentTarget.matches(':focus-visible')) connTipHovered = true;
                  }}
                  onblur={() => {
                    connTipHovered = false;
                  }}
                  onclick={(e) => {
                    e.stopPropagation();
                    const next = !connTipPinned;
                    connTipPinned = next;
                    if (!next) connTipHovered = false;
                  }}
                >
                  <i class="fa-solid fa-circle-question text-[12px]" aria-hidden="true"></i>
                </button>
                {#if connTipOpen}
                  <div id="conn-char-tip" role="tooltip" class="conn-help-tip">
                    {connNote}
                  </div>
                {/if}
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    </div>
  {/if}
</div>
