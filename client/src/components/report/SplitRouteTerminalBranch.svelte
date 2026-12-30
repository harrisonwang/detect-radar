<script lang="ts">
  import { countryName, getLocaleConfig, getMessages, type Locale } from '../../i18n';
  import { displayIP } from '../../lib/ipDisplay';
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
  import SplitBrandMark from './SplitBrandMark.svelte';

  interface Props {
    locale: Locale;
    group: SplitGroup;
    model: SplitStageModel;
    terminalDiagnostics: TerminalDiagnostics | null;
    revealed: boolean;
    activeFocus: SplitActiveFocus | null;
    focus: ReturnType<typeof createSplitFocusBuilders>;
    terminalOriginEl?: HTMLDivElement | null;
    onCopyIP?: (ip: string) => void;
    onUpgradeAI?: () => void;
    onEnterFocus: (f: SplitActiveFocus, el: HTMLElement, pointerType?: string) => void;
    onLeaveFocus: (f: SplitActiveFocus, pointerType?: string) => void;
    onTogglePin: (f: SplitActiveFocus, el: HTMLElement, e: MouseEvent) => void;
  }

  let {
    locale,
    group: tg,
    model,
    terminalDiagnostics,
    revealed,
    activeFocus,
    focus,
    terminalOriginEl = $bindable(null),
    onCopyIP,
    onUpgradeAI,
    onEnterFocus,
    onLeaveFocus,
    onTogglePin,
  }: Props = $props();

  let s = $derived(getMessages(locale).split);
  let tc = $derived(getMessages(locale).home.identity.terminalCompare);
  let isWide = $derived(getLocaleConfig(locale).isWideLabels);
  let proxyInfo = $derived(terminalDiagnostics ? terminalDiagnostics.proxy : undefined);
  let bKey = $derived(`terminal:${tg.key}`);
  let highlightTerminal = $derived(Boolean(activeFocus && activeFocus.origin === 'terminal'));
  let branchActive = $derived(Boolean(activeFocus && activeFocus.branchKey === bKey));
  let branchLinked = $derived(Boolean(activeFocus && activeFocus.linkedBranchKey === bKey));
  let branchDimmed = $derived(Boolean(activeFocus) && !branchActive && !branchLinked);
  let tf = $derived(focus.terminalGroup(tg));
</script>

<div class="sr-section-divider" aria-hidden="true"></div>
<div class="sr-origin-slot is-top">
  <div class="sr-origin-pill" class:is-active={highlightTerminal} bind:this={terminalOriginEl}>
    <span class="tc-charm-prompt" aria-hidden="true">&gt;_</span>
    <span>{s.terminal}</span>
  </div>
</div>
<div class="sr-branches sr-branches-rich">
  <div class="sr-branch sr-branch-rich" class:is-dimmed={branchDimmed}>
    <div class="sr-exit-head-wrap">
      <button
        type="button"
        class="sr-exit-head"
        class:is-active={branchActive}
        class:is-linked={branchLinked && model.terminalSameExit}
        class:is-linked-warn={branchLinked && !model.terminalSameExit}
        data-sr-head={bKey}
        data-sr-origin="terminal"
        data-sr-dashed="false"
        onpointerenter={(e) => onEnterFocus(tf, e.currentTarget, e.pointerType)}
        onpointerleave={(e) => onLeaveFocus(tf, e.pointerType)}
        onclick={(e) => onTogglePin(tf, e.currentTarget, e)}
      >
        <span class="inline-flex items-center gap-1.5 min-w-0">
          {#if countryFlag(tg.countryCode)}
            <span class="emoji shrink-0">{countryFlag(tg.countryCode)}</span>
          {/if}
          <span class="font-medium text-(--slate-100) truncate">{tg.place}</span>
        </span>
        {#if tg.ip}<span class="sr-exit-ip font-mono">{displayIP(tg.ip, revealed)}</span>{/if}
        {#if tg.isIPv6}<span class="sr-exit-tag">IPv6</span>{/if}
        {#if model.terminalSameExit}
          <span class="sr-exit-tag is-same">{s.terminalSameExit}</span>
        {:else if model.hasBrowserExits}
          <span class="sr-exit-tag is-warn">{s.terminalSplitExit}</span>
        {/if}
        {#if proxyInfo}
          {@const rTag = shortRouteTag(proxyInfo, locale)}
          {#if rTag}<span class="sr-exit-tag is-route">{rTag}</span>{/if}
          {#if proxyInfo.cli_mismatch}<span class="sr-exit-tag is-warn">{tc.cliMismatchTag}</span>{/if}
        {/if}
      </button>
      {#if tg.ip && onCopyIP}
        <button
          type="button"
          class="sr-copy-ip-btn"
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

    {#if model.hasAIProbes}
      <div class="sr-cat-rows" class:is-en={isWide} class:is-dimmed={branchLinked}>
        {#each model.aiProbeGroups as pg (pg.key)}
          <div class="sr-cat-row">
            <span class="sr-cat-label">{pg.label}</span>
            <div class="sr-leaves">
              {#each pg.probes as item (item.id)}
                {@const af = focus.ai(tg, item)}
                {@const selected = Boolean(activeFocus && (activeFocus.id === af.id || activeFocus.id === `terminal-group:${tg.key}`))}
                <button
                  type="button"
                  class="sr-leaf-pill"
                  class:is-active={selected}
                  class:is-ai-fail={isAIFail(item.status)}
                  class:is-ai-warn={item.status === 'tls_error'}
                  class:is-muted={item.status === 'unknown'}
                  onpointerenter={(e) => onEnterFocus(af, e.currentTarget, e.pointerType)}
                  onpointerleave={(e) => onLeaveFocus(af, e.pointerType)}
                  onclick={(e) => onTogglePin(af, e.currentTarget, e)}
                >
                  <SplitBrandMark kind="ai" aiId={item.id} />
                  <span>{tc.diagProbeName[item.id] || item.id}</span>
                  {#if item.status === 'available'}
                    {#if item.latency_ms}<span class="sr-ai-lat font-mono tnum">{formatAILatency(item.latency_ms)}</span>{/if}
                  {:else}
                    <span class="sr-ai-status">· {tc.aiShortStatus[item.status] || item.status}</span>
                  {/if}
                </button>
              {/each}
            </div>
          </div>
        {/each}
        {#if model.platformRegions.length > 0}
          <div class="sr-cat-row">
            <span class="sr-cat-label">{tc.platformRegionRow}</span>
            <div class="sr-leaves">
              {#each model.platformRegions as item (item.id)}
                {@const rf = focus.region(tg, item)}
                {@const selected = Boolean(activeFocus && (activeFocus.id === rf.id || activeFocus.id === `terminal-group:${tg.key}`))}
                {@const regionLabel = item.country ? countryName(item.country, locale) : tc.platformRegionUnavailable}
                <button
                  type="button"
                  class="sr-leaf-pill"
                  class:is-active={selected}
                  class:is-region-mismatch={item.status === 'mismatch'}
                  class:is-region-ok={item.status === 'ok'}
                  class:is-muted={item.status === 'unavailable'}
                  onpointerenter={(e) => onEnterFocus(rf, e.currentTarget, e.pointerType)}
                  onpointerleave={(e) => onLeaveFocus(rf, e.pointerType)}
                  onclick={(e) => onTogglePin(rf, e.currentTarget, e)}
                >
                  <span>{tc.platformRegionName[item.id] || item.id}</span>
                  <span class="sr-ai-status">· {regionLabel}{item.status === 'mismatch' ? ' !' : ''}</span>
                </button>
              {/each}
            </div>
          </div>
        {/if}
      </div>
    {:else}
      <p class="sr-term-scope-note flex flex-wrap items-center gap-x-2 gap-y-1">
        <span>{s.terminalScopeNote}</span>
        {#if onUpgradeAI}
          <button type="button" onclick={onUpgradeAI} class="inline-flex items-center gap-1 font-medium text-(--radar-400) hover:underline underline-offset-4 cursor-pointer whitespace-nowrap">
            <span>{tc.upgradeAI}</span>
            <Icon name="chevron-right" class="text-[9px]" />
          </button>
        {/if}
      </p>
    {/if}
  </div>
</div>
