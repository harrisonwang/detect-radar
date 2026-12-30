<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import { getMessages, type Locale } from '../../i18n';
  import { displayIP, displayIPsInText } from '../../lib/ipDisplay';
  import type { SplitDrift, SplitStatus, SplitView } from '../../lib/splitRoute';
  import type { TerminalDiagnostics } from '../../lib/types';
  import {
    createSplitFocusBuilders,
    deriveSplitStageModel,
    measureSplitConnectorLines,
    type SplitActiveFocus,
    type SplitConnectorLine,
  } from '../../features/split-route/splitStageViewModel';
  import SplitBrandMark from './SplitBrandMark.svelte';
  import SplitRouteDesktopBranches from './SplitRouteDesktopBranches.svelte';
  import SplitRouteMobileCards from './SplitRouteMobileCards.svelte';

  interface Props {
    locale?: Locale;
    status: SplitStatus;
    view: SplitView;
    hasTerminal?: boolean;
    terminalDiagnostics?: TerminalDiagnostics | null;
    revealed?: boolean;
    drifts?: Map<string, SplitDrift>;
    onCopyIP?: (ip: string) => void;
    onUpgradeAI?: () => void;
  }

  let {
    locale = 'zh-CN',
    status,
    view,
    hasTerminal = false,
    terminalDiagnostics = null,
    revealed = true,
    drifts = new Map(),
    onCopyIP,
    onUpgradeAI,
  }: Props = $props();

  let s = $derived(getMessages(locale).split);
  let model = $derived(deriveSplitStageModel(view, hasTerminal, terminalDiagnostics, locale));
  let focus = $derived(
    createSplitFocusBuilders({
      locale,
      view,
      hasTerminal,
      terminalDiagnostics,
      terminalMatchedGroup: model.terminalMatchedGroup,
      terminalSameExit: model.terminalSameExit,
      hasBrowserExits: model.hasBrowserExits,
      revealed,
      drifts,
    }),
  );

  let hoveredFocus = $state<SplitActiveFocus | null>(null);
  let pinnedFocus = $state<SplitActiveFocus | null>(null);
  let activeFocus = $derived(pinnedFocus || hoveredFocus);
  let expandedMobileGroups = $state<Record<string, boolean>>({});

  let stageEl = $state<HTMLDivElement | null>(null);
  let graphEl = $state<HTMLDivElement | null>(null);
  let browserOriginEl = $state<HTMLDivElement | null>(null);
  let terminalOriginEl = $state<HTMLDivElement | null>(null);
  let tipStyle = $state('left: 0px; top: 0px;');

  let svgW = $state(0);
  let svgH = $state(0);
  let lines = $state<SplitConnectorLine[]>([]);
  let measureRafId = 0;

  let orderedLines = $derived(
    [...lines].sort((a, b) => {
      const aAct = activeFocus && activeFocus.branchKey === a.branchKey && activeFocus.origin === a.origin ? 1 : 0;
      const bAct = activeFocus && activeFocus.branchKey === b.branchKey && activeFocus.origin === b.origin ? 1 : 0;
      return aAct - bAct;
    }),
  );

  function scheduleMeasureLines() {
    if (typeof window === 'undefined' || measureRafId) return;
    measureRafId = window.requestAnimationFrame(() => {
      measureRafId = 0;
      const next = measureSplitConnectorLines(graphEl, browserOriginEl, terminalOriginEl, model.browserBranchCount);
      svgW = next.svgW;
      svgH = next.svgH;
      lines = next.lines;
    });
  }

  function positionTip(anchor: HTMLElement | null) {
    if (!anchor || !stageEl) return;
    const sRect = stageEl.getBoundingClientRect();
    const aRect = anchor.getBoundingClientRect();
    const tipWidthEst = Math.min(384, sRect.width);
    const left = Math.max(0, Math.min(aRect.left - sRect.left, Math.max(0, sRect.width - tipWidthEst)));
    tipStyle = `left: ${Math.round(left)}px; top: ${Math.round(aRect.bottom - sRect.top + 6)}px;`;
  }

  function enterFocus(f: SplitActiveFocus, el: HTMLElement, pointerType?: string) {
    if (pointerType === 'touch') return;
    hoveredFocus = f;
    if (!pinnedFocus) positionTip(el);
  }

  function leaveFocus(f: SplitActiveFocus, pointerType?: string) {
    if (pointerType === 'touch') return;
    if (hoveredFocus && hoveredFocus.id === f.id) hoveredFocus = null;
  }

  function togglePin(f: SplitActiveFocus, el: HTMLElement, e: MouseEvent) {
    e.stopPropagation();
    if (pinnedFocus && pinnedFocus.id === f.id) {
      pinnedFocus = null;
      hoveredFocus = null;
      return;
    }
    pinnedFocus = f;
    positionTip(el);
  }

  function toggleMobileFocus(f: SplitActiveFocus, e: MouseEvent) {
    e.stopPropagation();
    if (pinnedFocus && pinnedFocus.id === f.id) {
      pinnedFocus = null;
      hoveredFocus = null;
      return;
    }
    pinnedFocus = f;
  }

  function toggleMobileExpand(groupKey: string) {
    expandedMobileGroups = { ...expandedMobileGroups, [groupKey]: !expandedMobileGroups[groupKey] };
  }

  onDestroy(() => {
    if (measureRafId) {
      window.cancelAnimationFrame(measureRafId);
      measureRafId = 0;
    }
  });

  $effect(() => {
    void view;
    void status;
    void hasTerminal;
    void terminalDiagnostics;
    void revealed;
    void drifts;
    if (status === 'idle') {
      pinnedFocus = null;
      hoveredFocus = null;
      expandedMobileGroups = {};
    }
    void tick().then(scheduleMeasureLines);
  });

  $effect(() => {
    if (!graphEl || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => scheduleMeasureLines());
    ro.observe(graphEl);
    return () => ro.disconnect();
  });
</script>

<svelte:window
  onclick={(e) => {
    if (pinnedFocus && stageEl && !stageEl.contains(e.target as Node)) pinnedFocus = null;
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape' && (pinnedFocus || hoveredFocus)) {
      pinnedFocus = null;
      hoveredFocus = null;
    }
  }}
/>

<div class="sr-stage" bind:this={stageEl}>
  <SplitRouteDesktopBranches
    {locale}
    {view}
    {model}
    {hasTerminal}
    {terminalDiagnostics}
    {revealed}
    {drifts}
    {activeFocus}
    {orderedLines}
    {svgW}
    {svgH}
    {focus}
    bind:graphEl
    bind:browserOriginEl
    bind:terminalOriginEl
    {onCopyIP}
    {onUpgradeAI}
    onEnterFocus={enterFocus}
    onLeaveFocus={leaveFocus}
    onTogglePin={togglePin}
  />

  <SplitRouteMobileCards
    {locale}
    {view}
    {model}
    {hasTerminal}
    {terminalDiagnostics}
    {revealed}
    {drifts}
    {pinnedFocus}
    {expandedMobileGroups}
    {focus}
    {onCopyIP}
    {onUpgradeAI}
    onToggleExpand={toggleMobileExpand}
    onToggleFocus={toggleMobileFocus}
    onCloseFocus={() => (pinnedFocus = null)}
  />

  {#if status === 'running' && view.pending.length > 0}
    <div class="mt-4 pt-3 border-t border-(--border-subtle) flex flex-wrap items-center gap-1.5 text-[11px] text-(--text-dim)">
      <span>⋯ {s.waiting}</span>
      {#each view.pending.slice(0, 8) as leaf (leaf.key)}
        <span class="sr-pending-pill">
          <SplitBrandMark kind="site" {leaf} />
          <span>{leaf.label}</span>
        </span>
      {/each}
      {#if view.pending.length > 8}
        <span class="text-(--text-faint) font-mono">+{view.pending.length - 8}</span>
      {/if}
    </div>
  {/if}

  {#if activeFocus}
    <div class="sr-tip" role="tooltip" style={tipStyle}>
      {#if activeFocus.headline || activeFocus.ip}
        <div class="flex flex-wrap items-baseline gap-1.5">
          {#if activeFocus.headline}<span class="text-(--text-muted)">{activeFocus.headline}</span>{/if}
          {#if activeFocus.ip}<span class="font-mono font-semibold text-(--text-strong) break-all">{displayIP(activeFocus.ip, revealed)}</span>{/if}
        </div>
      {/if}
      {#if activeFocus.meta}
        <div class="text-(--text-secondary) whitespace-pre-line" class:mt-1={Boolean(activeFocus.headline || activeFocus.ip)}>
          {displayIPsInText(activeFocus.meta, revealed)}
        </div>
      {/if}
      {#if activeFocus.explain}
        <div class="mt-1.5 text-xs text-(--text-secondary) leading-relaxed">{activeFocus.explain}</div>
      {/if}
      {#if activeFocus.subNote}
        <div class="mt-1.5 pt-1.5 border-t border-(--border-subtle) text-xs text-(--text-muted) whitespace-pre-line leading-relaxed">
          {activeFocus.subNote}
        </div>
      {/if}
      {#if activeFocus.driftNote}
        <div class="mt-1.5 pt-1.5 border-t border-(--border-subtle) text-xs" style="color: var(--warn)">
          {displayIPsInText(activeFocus.driftNote, revealed)}
        </div>
      {/if}
    </div>
  {/if}
</div>
