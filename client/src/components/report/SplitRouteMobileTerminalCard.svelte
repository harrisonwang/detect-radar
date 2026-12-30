<script lang="ts">
  import { countryName, getLocaleConfig, getMessages, type Locale } from '../../i18n';
  import { displayIP, displayIPsInText } from '../../lib/ipDisplay';
  import { countryFlag, type SplitGroup } from '../../lib/splitRoute';
  import type { TerminalDiagnostics } from '../../lib/types';
  import {
    formatAILatency,
    isAIFail,
    shortRouteTag,
    type createSplitFocusBuilders,
    type SplitActiveFocus,
    type SplitStageModel,
  } from '../../features/split-route/splitStageViewModel';
  import Icon from '../Icon.svelte';

  interface Props {
    locale: Locale;
    group: SplitGroup;
    model: SplitStageModel;
    terminalDiagnostics: TerminalDiagnostics | null;
    revealed: boolean;
    pinnedFocus: SplitActiveFocus | null;
    focus: ReturnType<typeof createSplitFocusBuilders>;
    onCopyIP?: (ip: string) => void;
    onUpgradeAI?: () => void;
    onToggleFocus: (f: SplitActiveFocus, e: MouseEvent) => void;
    onCloseFocus: () => void;
  }

  let {
    locale,
    group: tg,
    model,
    terminalDiagnostics,
    revealed,
    pinnedFocus,
    focus,
    onCopyIP,
    onUpgradeAI,
    onToggleFocus,
    onCloseFocus,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let s = $derived(m.split);
  let tc = $derived(m.home.identity.terminalCompare);
  let isWide = $derived(getLocaleConfig(locale).isWideLabels);
  let proxyInfo = $derived(terminalDiagnostics ? terminalDiagnostics.proxy : undefined);
  let termCardFocus = $derived(pinnedFocus && pinnedFocus.branchKey === `terminal:${tg.key}` && pinnedFocus.headline ? pinnedFocus : null);
</script>

<div class="sr-msection-label mt-4">
  <span class="tc-charm-prompt" aria-hidden="true">&gt;_</span>
  <span>{s.terminal}</span>
</div>
<article class="sr-mcard" class:is-linked={model.terminalSameExit} class:is-linked-warn={!model.terminalSameExit && model.hasBrowserExits}>
  <header class="sr-mcard-head">
    <div class="sr-mcard-row1">
      <div class="sr-mcard-title">
        {#if countryFlag(tg.countryCode)}
          <span class="emoji shrink-0">{countryFlag(tg.countryCode)}</span>
        {/if}
        <span class="sr-mcard-place">{tg.place}</span>
        {#if model.terminalSameExit}
          <span class="sr-exit-tag is-same">{s.terminalSameExit}</span>
        {:else if model.hasBrowserExits}
          <span class="sr-exit-tag is-warn">{s.terminalSplitExit}</span>
        {/if}
      </div>
      {#if tg.ip && onCopyIP}
        <button
          type="button"
          class="sr-mcard-copy"
          title={s.page.copyIPTooltip}
          aria-label={s.page.copyIPTooltip}
          onclick={(e) => {
            e.stopPropagation();
            onCopyIP(tg.ip);
          }}
        >
          <Icon name="copy" class="text-[11px]" />
        </button>
      {/if}
    </div>
    <div class="sr-mcard-sub">
      {#if tg.ip}<span class="font-mono">{displayIP(tg.ip, revealed)}</span>{/if}
      {#if tg.asn}
        <span class="sr-msep" aria-hidden="true">·</span>
        <span class="font-mono">{tg.asn}</span>
      {/if}
      {#if proxyInfo}
        {@const rTag = shortRouteTag(proxyInfo, locale)}
        {#if rTag}<span class="sr-msep" aria-hidden="true">·</span><span>{rTag}</span>{/if}
        {#if proxyInfo.cli_mismatch}<span class="sr-msep" aria-hidden="true">·</span><span style="color: var(--warn)">{tc.cliMismatchTag}</span>{/if}
      {/if}
    </div>
  </header>

  {#if model.hasAIProbes}
    <div class="sr-mcard-body" class:is-wide={isWide}>
      {#each model.aiProbeGroups as pg (pg.key)}
        <div class="sr-mrow">
          <span class="sr-mcat">{pg.label}</span>
          <div class="sr-msites">
            {#each pg.probes as item (item.id)}
              {@const af = focus.ai(tg, item)}
              <button
                type="button"
                class="sr-msite"
                class:is-leak={isAIFail(item.status)}
                class:is-drifted={item.status === 'tls_error'}
                class:is-muted={item.status === 'unknown'}
                class:is-active={Boolean(pinnedFocus && pinnedFocus.id === af.id)}
                onclick={(e) => onToggleFocus(af, e)}
              >
                <span>{tc.diagProbeName[item.id] || item.id}</span>
                {#if item.status === 'available'}
                  {#if item.latency_ms}<span class="sr-ai-lat font-mono tnum">{formatAILatency(item.latency_ms)}</span>{/if}
                {:else}
                  <span class="sr-msite-tag">{tc.aiShortStatus[item.status] || item.status}</span>
                {/if}
              </button>
            {/each}
          </div>
        </div>
      {/each}
      {#if model.platformRegions.length > 0}
        <div class="sr-mrow">
          <span class="sr-mcat">{tc.platformRegionRow}</span>
          <div class="sr-msites">
            {#each model.platformRegions as item (item.id)}
              {@const rf = focus.region(tg, item)}
              {@const regionLabel = item.country ? countryName(item.country, locale) : tc.platformRegionUnavailable}
              <button
                type="button"
                class="sr-msite"
                class:is-drifted={item.status === 'mismatch'}
                class:is-muted={item.status === 'unavailable'}
                class:is-active={Boolean(pinnedFocus && pinnedFocus.id === rf.id)}
                onclick={(e) => onToggleFocus(rf, e)}
              >
                <span>{tc.platformRegionName[item.id] || item.id}</span>
                <span class="sr-msite-tag">{regionLabel}{item.status === 'mismatch' ? ' !' : ''}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}
    </div>
  {:else}
    <div class="sr-mcard-body">
      <p class="sr-term-scope-note flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>{s.terminalScopeNote}</span>
        {#if onUpgradeAI}
          <button type="button" onclick={onUpgradeAI} class="inline-flex items-center gap-1 font-medium text-(--accent) hover:underline underline-offset-4 cursor-pointer whitespace-nowrap">
            <span>{tc.upgradeAI}</span>
            <Icon name="chevron-right" class="text-[9px]" />
          </button>
        {/if}
      </p>
    </div>
  {/if}

  {#if termCardFocus}
    <div class="sr-mcard-detail">
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-xs">
          <span class="font-medium text-(--text-strong)">{termCardFocus.headline}</span>
          {#if termCardFocus.meta}
            <span class="text-(--text-secondary)">{displayIPsInText(termCardFocus.meta, revealed)}</span>
          {/if}
        </div>
        {#if termCardFocus.explain}
          <p class="mt-1 text-xs text-(--text-secondary) leading-relaxed">{termCardFocus.explain}</p>
        {/if}
        {#if termCardFocus.subNote}
          <p class="mt-1 text-xs text-(--text-muted) whitespace-pre-line leading-relaxed">{termCardFocus.subNote}</p>
        {/if}
      </div>
      <button
        type="button"
        class="sr-mcard-detail-close"
        aria-label={m.common.close}
        onclick={(e) => {
          e.stopPropagation();
          onCloseFocus();
        }}
      >
        <Icon name="xmark" class="text-[11px]" />
      </button>
    </div>
  {/if}
</article>
