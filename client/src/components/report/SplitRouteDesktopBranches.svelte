<script lang="ts">
  import { getLocaleConfig, getMessages, localePath, type Locale } from '../../i18n';
  import { trackEvent } from '../../lib/analytics';
  import { displayIP } from '../../lib/ipDisplay';
  import { countryFlag, type SplitDrift, type SplitGroup, type SplitView } from '../../lib/splitRoute';
  import type { TerminalDiagnostics } from '../../lib/types';
  import {
    formatDriftTag,
    type createSplitFocusBuilders,
    type SplitActiveFocus,
    type SplitConnectorLine,
    type SplitStageModel,
  } from '../../features/split-route/splitStageViewModel';
  import Icon from '../Icon.svelte';
  import SplitBrandMark from './SplitBrandMark.svelte';
  import SplitRouteTerminalBranch from './SplitRouteTerminalBranch.svelte';

  interface Props {
    locale: Locale;
    view: SplitView;
    model: SplitStageModel;
    hasTerminal: boolean;
    terminalDiagnostics: TerminalDiagnostics | null;
    revealed: boolean;
    drifts: Map<string, SplitDrift>;
    activeFocus: SplitActiveFocus | null;
    orderedLines: SplitConnectorLine[];
    svgW: number;
    svgH: number;
    focus: ReturnType<typeof createSplitFocusBuilders>;
    graphEl?: HTMLDivElement | null;
    browserOriginEl?: HTMLDivElement | null;
    terminalOriginEl?: HTMLDivElement | null;
    onCopyIP?: (ip: string) => void;
    onUpgradeAI?: () => void;
    onEnterFocus: (f: SplitActiveFocus, el: HTMLElement, pointerType?: string) => void;
    onLeaveFocus: (f: SplitActiveFocus, pointerType?: string) => void;
    onTogglePin: (f: SplitActiveFocus, el: HTMLElement, e: MouseEvent) => void;
  }

  let {
    locale,
    view,
    model,
    terminalDiagnostics,
    revealed,
    drifts,
    activeFocus,
    orderedLines,
    svgW,
    svgH,
    focus,
    graphEl = $bindable(null),
    browserOriginEl = $bindable(null),
    terminalOriginEl = $bindable(null),
    onCopyIP,
    onUpgradeAI,
    onEnterFocus,
    onLeaveFocus,
    onTogglePin,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let s = $derived(m.split);
  let isWide = $derived(getLocaleConfig(locale).isWideLabels);
  let highlightBrowser = $derived(Boolean(activeFocus && activeFocus.origin === 'browser'));

  function isLineActive(line: SplitConnectorLine): boolean {
    return Boolean(activeFocus && activeFocus.branchKey === line.branchKey && activeFocus.origin === line.origin);
  }
</script>

{#snippet exitCopyBtn(ip: string)}
  {#if ip}
    {#if onCopyIP}
      <button
        type="button"
        class="sr-copy-ip-btn"
        title={s.page.copyIPTooltip}
        aria-label={s.page.copyIPTooltip}
        onclick={(e) => {
          e.stopPropagation();
          onCopyIP(ip);
        }}
      >
        <Icon name="copy" class="text-[11px]" />
      </button>
    {/if}
    <a
      href={`${localePath('/ip/', locale)}?q=${encodeURIComponent(ip)}`}
      class="sr-copy-ip-btn"
      title={m.common.lookupIpTooltip}
      aria-label={m.common.lookupIpTooltip}
      onclick={(e) => {
        e.stopPropagation();
        trackEvent('tool-open', { from: 'split', to: 'ip', source: 'exit' });
      }}
    >
      <Icon name="crosshairs" class="text-[11px]" />
    </a>
  {/if}
{/snippet}

{#snippet browserExitHead(g: SplitGroup)}
  {@const bKey = `browser:${g.key}`}
  {@const branchActive = Boolean(activeFocus && activeFocus.branchKey === bKey)}
  {@const branchLinked = Boolean(activeFocus && activeFocus.linkedBranchKey === bKey)}
  {@const bf = focus.browserGroup(g)}
  <button
    type="button"
    class="sr-exit-head"
    class:is-active={branchActive}
    class:is-linked={branchLinked && model.terminalSameExit}
    class:is-linked-warn={branchLinked && !model.terminalSameExit}
    data-sr-head={bKey}
    data-sr-origin="browser"
    data-sr-dashed="false"
    onpointerenter={(e) => onEnterFocus(bf, e.currentTarget, e.pointerType)}
    onpointerleave={(e) => onLeaveFocus(bf, e.pointerType)}
    onclick={(e) => onTogglePin(bf, e.currentTarget, e)}
  >
    <span class="inline-flex items-center gap-1.5 min-w-0">
      {#if countryFlag(g.countryCode)}
        <span class="emoji shrink-0">{countryFlag(g.countryCode)}</span>
      {/if}
      <span class="font-medium text-(--text-strong) truncate">{g.place}</span>
    </span>
    {#if g.ip}<span class="sr-exit-ip font-mono">{displayIP(g.ip, revealed)}</span>{/if}
    {#if g.isIPv6}<span class="sr-exit-tag">IPv6</span>{/if}
    {#if g.isWarp}<span class="sr-exit-tag is-warp" title={s.warpTooltip}>WARP</span>{/if}
    {#if g.bypassLeaves.length > 0 && !g.leaves.some((l) => l.kind !== 'terminal')}
      <span class="sr-exit-tag is-leak">{s.h3BypassLabel}</span>
    {/if}
    {#if typeof g.avgLatencyMs === 'number'}
      <span class="sr-exit-latency font-mono tnum">{s.page.latencyLabel(g.avgLatencyMs)}</span>
    {/if}
  </button>
{/snippet}

<div class="sr-desktop-graph" bind:this={graphEl}>
  {#if svgW > 0 && svgH > 0}
    <svg class="sr-svg" width={svgW} height={svgH} viewBox="0 0 {svgW} {svgH}" aria-hidden="true">
      {#each orderedLines as line (line.key)}
        {@const active = isLineActive(line)}
        {@const dimmed = Boolean(activeFocus) && !active}
        <g class="sr-connector" class:is-active={active} class:is-dimmed={dimmed}>
          <path d={line.d} fill="none" stroke-dasharray={line.dashed ? '3.5 3.5' : undefined} />
          {#if line.arrow}<path d={line.arrow} fill="none" />{/if}
        </g>
      {/each}
    </svg>
  {/if}

  <div class="sr-origin-slot" class:is-top={model.browserBranchCount <= 1}>
    <div class="sr-origin-pill" class:is-active={highlightBrowser} bind:this={browserOriginEl}>
      <Icon name="window-maximize" class="text-[10px] text-(--text-muted)" />
      <span>{s.browser}</span>
    </div>
  </div>

  <div class="sr-branches sr-branches-rich">
    {#each view.groups as g (g.key)}
      {@const bKey = `browser:${g.key}`}
      {@const branchActive = Boolean(activeFocus && activeFocus.branchKey === bKey)}
      {@const branchLinked = Boolean(activeFocus && activeFocus.linkedBranchKey === bKey)}
      {@const branchDimmed = Boolean(activeFocus) && !branchActive && !branchLinked}
      <div class="sr-branch sr-branch-rich" class:is-dimmed={branchDimmed}>
        <div class="sr-exit-head-wrap">
          {@render browserExitHead(g)}
          {@render exitCopyBtn(g.ip)}
        </div>
        {#if g.rows.length > 0 || g.bypassLeaves.length > 0}
          <div class="sr-cat-rows" class:is-en={isWide} class:is-dimmed={branchLinked}>
            {#each g.rows as row (row.key)}
              {@const visibleLeaves = row.leaves.filter((l) => l.kind !== 'terminal')}
              {#if visibleLeaves.length > 0}
                <div class="sr-cat-row">
                  <span class="sr-cat-label">{row.label}</span>
                  <div class="sr-leaves">
                    {#each visibleLeaves as leaf (leaf.key)}
                      {@const lf = focus.leaf(g, leaf)}
                      {@const drift = drifts.get(leaf.key)}
                      {@const selected = Boolean(activeFocus && (activeFocus.id === lf.id || activeFocus.id === `browser-group:${g.key}`))}
                      <button
                        type="button"
                        class="sr-leaf-pill"
                        class:is-active={selected}
                        class:is-self={leaf.kind === 'self'}
                        class:is-drifted={Boolean(drift)}
                        onpointerenter={(e) => onEnterFocus(lf, e.currentTarget, e.pointerType)}
                        onpointerleave={(e) => onLeaveFocus(lf, e.pointerType)}
                        onclick={(e) => onTogglePin(lf, e.currentTarget, e)}
                      >
                        <SplitBrandMark kind="site" {leaf} />
                        <span>{leaf.label}</span>
                        {#if drift}<span class="sr-drift-tag">{formatDriftTag(drift)}</span>{/if}
                      </button>
                    {/each}
                  </div>
                </div>
              {/if}
            {/each}
            {#if g.bypassLeaves.length > 0}
              <div class="sr-cat-row">
                <span class="sr-cat-label">{s.h3BypassLabel}</span>
                <div class="sr-leaves">
                  {#each g.bypassLeaves as leaf (`bypass:${leaf.key}`)}
                    {@const bf = focus.bypassLeaf(g, leaf)}
                    {@const selected = Boolean(activeFocus && (activeFocus.id === bf.id || activeFocus.id === `browser-group:${g.key}`))}
                    <button
                      type="button"
                      class="sr-leaf-pill is-ai-fail"
                      class:is-active={selected}
                      onpointerenter={(e) => onEnterFocus(bf, e.currentTarget, e.pointerType)}
                      onpointerleave={(e) => onLeaveFocus(bf, e.pointerType)}
                      onclick={(e) => onTogglePin(bf, e.currentTarget, e)}
                    >
                      <SplitBrandMark kind="site" {leaf} />
                      <span>{leaf.label}</span>
                      <span class="sr-ai-status font-mono">· HTTP/3</span>
                    </button>
                  {/each}
                </div>
              </div>
            {/if}
          </div>
        {/if}
      </div>
    {/each}

    {#if view.failed.length > 0}
      {@const failDimmed = Boolean(activeFocus) && activeFocus.branchKey !== 'browser:__failed__'}
      <div class="sr-branch sr-branch-rich" class:is-dimmed={failDimmed}>
        <span class="sr-exit-head is-muted" data-sr-head="browser:__failed__" data-sr-origin="browser" data-sr-dashed="true">
          <span class="sr-hollow-dot" aria-hidden="true"></span>
          <span>{s.unreachable}</span>
        </span>
        <div class="sr-cat-rows" class:is-en={isWide}>
          {#each model.failedRows as row (row.key)}
            <div class="sr-cat-row">
              <span class="sr-cat-label">{row.label}</span>
              <div class="sr-leaves">
                {#each row.leaves as leaf (leaf.key)}
                  {@const ff = focus.failed(leaf)}
                  {@const drift = drifts.get(leaf.key)}
                  <button
                    type="button"
                    class="sr-leaf-pill is-muted"
                    class:is-active={Boolean(activeFocus && activeFocus.id === ff.id)}
                    class:is-drifted={Boolean(drift)}
                    onpointerenter={(e) => onEnterFocus(ff, e.currentTarget, e.pointerType)}
                    onpointerleave={(e) => onLeaveFocus(ff, e.pointerType)}
                    onclick={(e) => onTogglePin(ff, e.currentTarget, e)}
                  >
                    <SplitBrandMark kind="site" {leaf} />
                    <span>{leaf.label}</span>
                    {#if drift}<span class="sr-drift-tag">{formatDriftTag(drift)}</span>{/if}
                  </button>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      </div>
    {/if}
  </div>

  {#if model.terminalExitGroup}
    <SplitRouteTerminalBranch
      {locale}
      group={model.terminalExitGroup}
      {model}
      {terminalDiagnostics}
      {revealed}
      {activeFocus}
      {focus}
      bind:terminalOriginEl
      {onCopyIP}
      {onUpgradeAI}
      {onEnterFocus}
      {onLeaveFocus}
      {onTogglePin}
    />
  {/if}
</div>
