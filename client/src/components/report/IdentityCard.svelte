<script lang="ts">
  import { untrack } from 'svelte';
  import { getMessages, localePath, type Locale } from '../../i18n';
  import { trackEvent } from '../../lib/analytics';
  import { compactIPv6, displayIP, maskIP } from '../../lib/ipDisplay';
  import type { IdentityReadout, RTTReadout } from '../../lib/report';
  import type { ChannelState, CompareCmdMode, CompareSession, CompareUIStatus } from '../../lib/types';
  import {
    buildCompareTipNote, buildDiagSummary, buildExitTagBadge, buildOriginBadge,
    flagEmoji, formatAsnDisplay, formatPlaceOp, usageTypeIcon,
  } from '../../features/home';
  import ExitIPAddress from './ExitIPAddress.svelte';
  import IdentityMetricsBand from './IdentityMetricsBand.svelte';
  import TerminalCompareAnchor from './TerminalCompareAnchor.svelte';
  import Icon from '../Icon.svelte';

  interface Props {
    locale?: Locale; identity: IdentityReadout; rtt?: RTTReadout;
    classState?: ChannelState; reputationState?: ChannelState;
    isScanning?: boolean; idle?: boolean; settled?: boolean; revealed?: boolean; active?: boolean;
    onToggleReveal?: () => void; onCopyFeedback?: (message: string) => void;
    compareStatus?: CompareUIStatus; compareSession?: CompareSession | null;
    compareCommand?: string; compareCmdOS?: 'unix' | 'windows'; compareCmdMode?: CompareCmdMode;
    compareScriptSourceUrl?: string; compareAutoCopied?: boolean;
    compareCopiedFeedback?: boolean; compareRemainingSec?: number;
    onStartCompare?: () => void; onChangeCompareOS?: (next: 'unix' | 'windows') => void;
    onChangeCompareMode?: (next: CompareCmdMode) => void;
    onCopyCompareCommand?: () => void; onCloseCompare?: () => void;
  }

  let {
    locale = 'zh-CN', identity, rtt, classState = 'unknown', reputationState = 'unknown',
    isScanning = false, idle = false, settled = false, revealed = false, active = false,
    onToggleReveal, onCopyFeedback, compareStatus = 'idle', compareSession = null,
    compareCommand = '', compareCmdOS = 'unix', compareCmdMode = 'basic',
    compareScriptSourceUrl = '', compareAutoCopied = false, compareCopiedFeedback = false,
    compareRemainingSec = 0, onStartCompare, onChangeCompareOS, onChangeCompareMode,
    onCopyCompareCommand, onCloseCompare,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let idCopy = $derived(m.home.identity);
  let tcCopy = $derived(idCopy.terminalCompare);
  let showCompareTrigger = $derived(Boolean(onStartCompare && !isScanning && !idle && identity.present));

  type TipId = 'compare' | 'stack' | 'origin' | 'usage' | 'conn';
  let compareStripEl = $state<HTMLDivElement | null>(null);
  let stackBadgeEl = $state<HTMLDivElement | null>(null);
  let originBadgeEl = $state<HTMLDivElement | null>(null);
  let usageBadgeEl = $state<HTMLDivElement | null>(null);
  let connHelpEl = $state<HTMLDivElement | null>(null);
  let pinnedTip = $state<TipId | null>(null);
  let hoveredTip = $state<TipId | null>(null);
  const isTipOpen = (id: TipId) => pinnedTip === id || hoveredTip === id;

  let usageTipNote = $derived(m.common.usageTypeNote[identity.ipType]);
  let exitTagBadge = $derived(buildExitTagBadge(identity, locale));
  let originBadge = $derived(buildOriginBadge(identity, locale));
  let asnDisplay = $derived(formatAsnDisplay(identity.asn));
  let usageTextColor = $derived(
    classState === 'leak' ? 'var(--leak)' : classState === 'contradiction' ? 'var(--warn)' : classState === 'unknown' ? 'var(--text-muted)' : 'var(--text-primary)',
  );
  let usageIconColor = $derived(
    classState === 'leak' ? 'var(--leak)' : classState === 'contradiction' ? 'var(--warn)' : 'var(--text-muted)',
  );

  let completedDiff = $derived(
    compareStatus === 'completed' && compareSession && compareSession.terminal && compareSession.comparison
      ? compareSession.comparison
      : null,
  );
  let completedTerminal = $derived(completedDiff && compareSession ? compareSession.terminal : null);
  let diagSummary = $derived(buildDiagSummary(completedDiff && compareSession ? compareSession.diagnostics : null, locale));
  let isCompareMatched = $derived(Boolean(completedDiff && completedDiff.state === 'same_ip'));
  let isCompareSplit = $derived(Boolean(completedDiff && completedDiff.state === 'different_exit'));
  let comparePillLabel = $derived(isCompareMatched ? tcCopy.matchedBadge : isCompareSplit ? tcCopy.splitBadge : tcCopy.sameNetBadge);
  let compareTipNote = $derived(buildCompareTipNote(completedDiff, locale));

  function tipHandlers(id: TipId) {
    return {
      onpointerenter: (e: PointerEvent) => { if (e.pointerType !== 'touch') hoveredTip = id; },
      onpointerleave: (e: PointerEvent) => { if (e.pointerType !== 'touch' && hoveredTip === id) hoveredTip = null; },
      onfocus: (e: FocusEvent & { currentTarget: HTMLButtonElement }) => { if (e.currentTarget.matches(':focus-visible')) hoveredTip = id; },
      onblur: () => { if (hoveredTip === id) hoveredTip = null; },
      onclick: (e: MouseEvent) => {
        e.stopPropagation();
        pinnedTip = pinnedTip === id ? null : id;
        if (pinnedTip !== id && hoveredTip === id) hoveredTip = null;
      },
    };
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

  $effect(() => {
    void compareStatus; void compareSession; void identity;
    untrack(() => {
      if (pinnedTip && pinnedTip !== 'conn') pinnedTip = null;
      if (hoveredTip && hoveredTip !== 'conn') hoveredTip = null;
    });
  });
  $effect(() => {
    void rtt;
    untrack(() => {
      if (pinnedTip === 'conn') pinnedTip = null;
      if (hoveredTip === 'conn') hoveredTip = null;
    });
  });
</script>

<svelte:window
  onclick={(e) => {
    if (!pinnedTip) return;
    const tipContainers: Record<TipId, HTMLDivElement | null> = {
      compare: compareStripEl, stack: stackBadgeEl, origin: originBadgeEl, usage: usageBadgeEl, conn: connHelpEl,
    };
    const el = tipContainers[pinnedTip];
    if (el && !el.contains(e.target as Node)) pinnedTip = null;
  }}
  onkeydown={(e) => { if (e.key === 'Escape') { pinnedTip = null; hoveredTip = null; } }}
/>

<div class="glass-card rounded-xl" class:scan-focus={active}>
  <header class="relative px-4 sm:px-6 py-4 border-b border-(--border-subtle) flex flex-wrap items-center justify-between gap-2">
    <div class="flex items-center gap-2.5 min-w-0">
      <Icon name="id-card" class="text-(--text-muted)" />
      <p class="text-sm font-semibold text-(--text-strong) tracking-wide">{idCopy.title}</p>
    </div>
    <div class="{compareStatus === 'idle' ? 'hidden sm:flex' : 'flex'} items-center gap-2 shrink-0" data-nosnippet>
      {#if showCompareTrigger}
        <TerminalCompareAnchor
          {locale} status={compareStatus} command={compareCommand}
          autoCopied={compareAutoCopied} copiedFeedback={compareCopiedFeedback}
          remainingSec={compareRemainingSec} cmdOS={compareCmdOS} cmdMode={compareCmdMode}
          scriptSourceUrl={compareScriptSourceUrl} showIdleCopyIcon={true}
          onStart={() => onStartCompare?.()} onClose={() => onCloseCompare?.()}
          onCopyCommand={() => onCopyCompareCommand?.()} onChangeOS={(os) => onChangeCompareOS?.(os)}
          onChangeMode={onChangeCompareMode ? (mode) => onChangeCompareMode(mode) : undefined}
        />
      {/if}
    </div>
  </header>

  {#if isScanning && !settled}
    <div class="px-4 sm:px-6 py-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-x-6 gap-y-4 items-start">
      <div class="lg:col-span-4 space-y-2.5"><div class="h-3.5 w-14 bg-(--bg-hover) rounded animate-pulse"></div><div class="h-7 w-40 bg-(--bg-hover) rounded animate-pulse"></div></div>
      <div class="lg:col-span-3 space-y-2.5"><div class="h-3.5 w-12 bg-(--bg-hover) rounded animate-pulse"></div><div class="h-6 w-28 bg-(--bg-hover-subtle) rounded animate-pulse"></div></div>
      <div class="lg:col-span-3 space-y-2.5"><div class="h-3.5 w-12 bg-(--bg-hover) rounded animate-pulse"></div><div class="h-6 w-32 bg-(--bg-hover-subtle) rounded animate-pulse"></div></div>
      <div class="lg:col-span-2 space-y-2.5"><div class="h-3.5 w-14 bg-(--bg-hover) rounded animate-pulse"></div><div class="h-6 w-20 bg-(--bg-hover-subtle) rounded animate-pulse"></div></div>
    </div>
    <div class="border-t border-(--border-subtle) grid grid-cols-1 lg:grid-cols-2">
      <div class="px-4 sm:px-6 py-4 border-b lg:border-b-0 lg:border-r border-(--border-subtle) space-y-3">
        <div class="h-4 w-16 bg-(--bg-hover) rounded animate-pulse"></div>
        <div class="grid grid-cols-3 gap-4"><div class="h-9 bg-(--bg-hover-subtle) rounded animate-pulse"></div><div class="h-9 bg-(--bg-hover-subtle) rounded animate-pulse"></div><div class="h-9 bg-(--bg-hover-subtle) rounded animate-pulse"></div></div>
      </div>
      <div class="px-4 sm:px-6 py-4 space-y-3">
        <div class="h-4 w-28 bg-(--bg-hover) rounded animate-pulse"></div>
        <div class="grid grid-cols-2 sm:grid-cols-4 gap-4"><div class="h-9 bg-(--bg-hover-subtle) rounded animate-pulse"></div><div class="h-9 bg-(--bg-hover-subtle) rounded animate-pulse"></div><div class="h-9 bg-(--bg-hover-subtle) rounded animate-pulse"></div><div class="h-9 bg-(--bg-hover-subtle) rounded animate-pulse"></div></div>
      </div>
    </div>
  {:else if idle}
    <div class="px-4 sm:px-6 py-5 text-sm text-(--text-muted)" data-nosnippet>{m.common.idle}</div>
  {:else}
    <div class:scan-settle={settled} data-nosnippet>
      <div class="px-4 sm:px-6 py-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-x-6 gap-y-4 items-start">
        <div class="sm:col-span-2 lg:col-span-4 min-w-0" class:tc-ip-matched={isCompareMatched}>
          <div class="relative flex items-center gap-1.5 text-xs text-(--text-muted) mb-1.5 min-w-0" bind:this={stackBadgeEl}>
            <span class="shrink-0">{m.common.exitIP}</span>
            {#if identity.stackPreference}
              <span class="text-(--text-faint) shrink-0" aria-hidden="true">·</span>
              <button type="button" class="id-meta-tag is-muted truncate" aria-expanded={isTipOpen('stack')} aria-describedby={isTipOpen('stack') ? 'stack-pref-tip' : undefined} {...tipHandlers('stack')}>
                <span class="truncate">{idCopy.stackPref[identity.stackPreference]}</span>
              </button>
              {#if isTipOpen('stack')}
                <div id="stack-pref-tip" role="tooltip" class="tc-result-tip is-above">{identity.stackPreference === 'ipv6' ? idCopy.stackPref.tipIpv6 : idCopy.stackPref.tipIpv4}</div>
              {/if}
            {/if}
          </div>
          <ExitIPAddress {locale} ip={identity.ip} {revealed} leaked={identity.primaryLeaked} {onToggleReveal} {onCopyFeedback} />
          {#if identity.secondaryIp && identity.secondaryFamily}
            {@const secAddr = revealed ? compactIPv6(identity.secondaryIp) : (identity.secondaryMasked ? identity.secondaryMasked : maskIP(identity.secondaryIp))}
            {@const secAction = revealed ? m.common.ipMask : m.common.ipReveal}
            {@const secTitle = revealed && secAddr !== identity.secondaryIp ? `${identity.secondaryIp} · ${secAction}` : secAction}
            <div class="mt-2 flex min-w-0 items-center gap-2" data-sec-leaked={identity.secondaryLeaked ? 'true' : undefined}>
              <span class="id-sec-tag text-[10px] font-mono px-1.5 py-0.5 rounded border border-(--border-default) bg-(--bg-subtle) text-(--text-muted) shrink-0">{identity.secondaryFamily}</span>
              <button type="button" class="id-sec-addr min-w-0 break-all text-left font-mono text-xs font-medium hover:text-(--accent) transition-colors cursor-pointer" style:--sec-color={identity.secondaryLeaked ? 'var(--leak)' : 'var(--text-secondary)'} onclick={onToggleReveal} title={secTitle} aria-label={`${identity.secondaryFamily}: ${secAddr}`}>{secAddr}</button>
              {#if onCopyFeedback}
                <button type="button" class="shrink-0 inline-flex items-center justify-center min-w-8 min-h-8 -my-1 rounded-md text-(--text-muted) hover:text-(--accent) hover:bg-(--bg-hover-subtle) transition-colors cursor-pointer" onclick={copySecondaryIP} title={m.common.copyFullIP} aria-label={m.common.copyAction}><Icon name="copy" class="text-xs" /></button>
              {/if}
            </div>
          {/if}
        </div>

        <div class="lg:col-span-3 min-w-0">
          <div class="relative flex items-center gap-1.5 text-xs text-(--text-muted) mb-1.5 min-w-0" bind:this={originBadgeEl}>
            <span class="shrink-0">{idCopy.location}</span>
            {#if originBadge}
              <span class="text-(--text-faint) shrink-0" aria-hidden="true">·</span>
              <button type="button" class="id-meta-tag is-{originBadge.tone} truncate" aria-expanded={isTipOpen('origin')} aria-describedby={isTipOpen('origin') ? 'ip-origin-tip' : undefined} {...tipHandlers('origin')}>
                <span class="truncate">{originBadge.label}</span>
              </button>
              {#if isTipOpen('origin')}
                <div id="ip-origin-tip" role="tooltip" class="tc-result-tip is-above">
                  <p class="text-(--text-primary)">{originBadge.tip}</p>
                  {#if originBadge.note}<p class="mt-0.5 text-[11px] text-(--text-muted)">{originBadge.note}</p>{/if}
                </div>
              {/if}
            {/if}
          </div>
          <div class="min-h-[32px] flex items-center text-[15px] font-medium text-(--text-primary) min-w-0">
            <span class="truncate" title={identity.geo}>{#if flagEmoji(identity.countryCode)}<span class="mr-1.5 emoji">{flagEmoji(identity.countryCode)}</span>{/if}{identity.geo}</span>
          </div>
        </div>

        <div class="lg:col-span-3 min-w-0">
          <div class="text-xs text-(--text-muted) mb-1.5">{idCopy.operator}</div>
          <div class="min-h-[32px] flex items-center gap-2 min-w-0">
            <span class="text-[15px] font-medium text-(--text-primary) truncate" title={identity.org}>{identity.org}</span>
            {#if asnDisplay !== '—'}<span class="text-xs font-mono text-(--text-dim) shrink-0" title={`${idCopy.asn}: ${asnDisplay}`}>{asnDisplay}</span>{/if}
          </div>
        </div>

        <div class="sm:col-span-2 lg:col-span-2 min-w-0 relative" bind:this={usageBadgeEl}>
          <div class="flex items-center gap-1.5 text-xs text-(--text-muted) mb-1.5 min-w-0">
            <span class="shrink-0">{idCopy.exitType}</span>
            {#if exitTagBadge}
              <span class="text-(--text-faint) shrink-0" aria-hidden="true">·</span>
              <button type="button" class="id-meta-tag is-{exitTagBadge.tone} truncate" aria-expanded={isTipOpen('usage')} aria-describedby={isTipOpen('usage') ? 'usage-type-tip' : undefined} {...tipHandlers('usage')}>
                <span class="truncate">{exitTagBadge.label}</span>
              </button>
            {/if}
          </div>
          <div class="min-h-[32px] flex items-center">
            <button type="button" class="inline-flex items-center gap-1.5 text-[15px] font-medium cursor-pointer transition-opacity hover:opacity-80 min-w-0" style="color:{usageTextColor}" aria-expanded={isTipOpen('usage')} aria-describedby={isTipOpen('usage') && (exitTagBadge || usageTipNote) ? 'usage-type-tip' : undefined} {...tipHandlers('usage')}>
              <Icon name={usageTypeIcon(identity.ipType)} class="text-xs shrink-0" style="color:{usageIconColor}" />
              <span class="id-usage-label truncate">{identity.usageLabel}</span>
            </button>
          </div>
          {#if isTipOpen('usage') && (exitTagBadge || usageTipNote)}
            <div id="usage-type-tip" role="tooltip" class="tc-result-tip is-end">
              {#if exitTagBadge}
                <p class="text-(--text-primary)">{exitTagBadge.tip}</p>
                {#if exitTagBadge.note}<p class="mt-0.5 text-[11px] text-(--text-muted)">{exitTagBadge.note}</p>{/if}
              {:else}
                {usageTipNote}
              {/if}
            </div>
          {/if}
        </div>
      </div>

      {#if completedDiff && completedTerminal}
        {@const verdictText = tcCopy.verdict[completedDiff.reason as keyof typeof tcCopy.verdict] || comparePillLabel}
        {@const stripTone = isCompareMatched ? 'var(--sig)' : isCompareSplit ? 'var(--leak)' : 'var(--text-secondary)'}
        <div class="tc-compare-strip border-t border-(--border-subtle) bg-(--bg-surface-muted) px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-xs" bind:this={compareStripEl}>
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            <span class="tc-charm-prompt shrink-0" aria-hidden="true">&gt;_</span>
            <span class="text-(--text-muted) shrink-0">{tcCopy.terminalExitLabel}</span>
            <span class="font-mono font-medium break-all" style="color:{isCompareSplit ? 'var(--leak)' : 'var(--text-strong)'}">
              {#if flagEmoji(completedTerminal.country)}<span class="mr-1 emoji">{flagEmoji(completedTerminal.country)}</span>{/if}{displayIP(completedTerminal.ip, revealed)}
            </span>
            <span class="text-(--text-faint) hidden sm:inline" aria-hidden="true">·</span>
            <span class="text-(--text-muted) truncate">{formatPlaceOp(completedTerminal, locale)}</span>
            {#if completedTerminal.connection?.est_mtu}
              <span class="text-(--text-faint) hidden md:inline" aria-hidden="true">·</span>
              <span class="font-mono text-[11px] text-(--text-dim) hidden md:inline">{tcCopy.mtuLabel(completedTerminal.connection.est_mtu)}</span>
            {/if}
            {#if diagSummary && (diagSummary.modeTag || diagSummary.aiText)}
              <span class="text-(--text-faint)" aria-hidden="true">·</span>
              <span class="inline-flex items-center gap-1.5 rounded px-1.5 py-0.5 text-[11px] border {diagSummary.hasIssue ? 'border-amber-400/30 bg-amber-400/10 text-(--warn-text)' : 'border-(--border-default) bg-(--bg-subtle) text-(--text-secondary)'}">
                {#if diagSummary.modeTag}<span>{diagSummary.modeTag}</span>{/if}
                {#if diagSummary.modeTag && diagSummary.aiText}<span class="opacity-50">·</span>{/if}
                {#if diagSummary.aiText}<span class="font-mono">{diagSummary.aiText}</span>{/if}
              </span>
              <a href={localePath('/split-routing-test/', locale)} onclick={() => trackEvent('tool-open', { from: 'home', to: 'split', source: 'terminal-diag' })} class="inline-flex items-center gap-0.5 text-[11px] font-medium text-(--accent) hover:underline underline-offset-4 whitespace-nowrap">
                <span>{tcCopy.openSplitTree}</span><Icon name="chevron-right" class="text-[9px]" />
              </a>
            {/if}
          </div>
          <div class="relative shrink-0">
            <button type="button" class="tc-strip-verdict" style="color:{stripTone}" aria-expanded={isTipOpen('compare')} aria-describedby={isTipOpen('compare') && compareTipNote ? 'tc-result-tip' : undefined} {...tipHandlers('compare')}>
              <Icon name={isCompareMatched ? 'circle-check' : isCompareSplit ? 'circle-exclamation' : 'circle-info'} class="text-[11px] shrink-0" />
              <span class="tc-strip-verdict-text">{verdictText}</span>
            </button>
            {#if isTipOpen('compare') && compareTipNote}
              <div id="tc-result-tip" role="tooltip" class="tc-result-tip is-above is-end">{compareTipNote}</div>
            {/if}
          </div>
        </div>
      {/if}

      <IdentityMetricsBand {locale} {identity} {rtt} {classState} {reputationState} connTipOpen={isTipOpen('conn')} bind:connHelpEl connTipHandlers={tipHandlers('conn')} />
    </div>
  {/if}
</div>
