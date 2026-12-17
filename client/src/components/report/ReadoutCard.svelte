<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import type { ReadoutRow } from '../../lib/report';
  import { stateVar, stateSoft } from '../../lib/report';
  import { maskIPsInText } from '../../lib/ipDisplay';
  import { channelStateSoft, channelStateVar } from '../../lib/radarProjection';
  import type { ChannelState } from '../../lib/types';
  import { specialistToolFromHref, trackEvent } from '../../lib/analytics';
  import type { IconName } from '../../lib/icons';
  import Icon from '../Icon.svelte';

  interface Props {
    locale?: Locale;
    title: string;
    icon: IconName;
    rows: ReadoutRow[];
    secondaryRows?: ReadoutRow[];
    summaryRows?: ReadoutRow[];
    state: ChannelState;
    headerNote?: string;
    isScanning?: boolean;
    revealed?: boolean;
    settled?: boolean;
    active?: boolean;
    skeletonRows?: number;
  }
  let {
    locale = 'zh-CN',
    title,
    icon,
    rows,
    secondaryRows = [],
    summaryRows = [],
    state: cardState,
    headerNote,
    isScanning = false,
    revealed = true,
    settled = false,
    active = false,
    skeletonRows = 3,
  }: Props = $props();
  let m = $derived(getMessages(locale));
  let detailsOpen = $state(false);
  let hasSummary = $derived(summaryRows.length > 0);
  let hasAnyRows = $derived(summaryRows.length > 0 || rows.length > 0 || secondaryRows.length > 0);
</script>

{#snippet rowItem(r: ReadoutRow)}
  {@const displayValue = revealed ? r.value : maskIPsInText(r.value)}
  {@const showDot =
    r.state === 'leak' ||
    r.state === 'contradiction' ||
    (r.state === 'unknown' && r.key !== 'hardware')}
  <div class="flex items-center gap-2.5">
    <span class="text-sm text-(--slate-400) shrink-0">{r.label}</span>
    <div class="text-right flex-1 min-w-0 wrap-anywhere flex items-center justify-end gap-2">
      {#if showDot}
        <span
          class="dot shrink-0"
          style="background:{stateVar(r.state)}; --_soft:{r.state === 'unknown' ? 'transparent' : stateSoft(r.state)}"
        ></span>
      {/if}
      {#if r.compare}
        <span
          class="text-sm"
          style="color:{r.state === 'contradiction' ? 'var(--warn)' : r.state === 'unknown' ? 'var(--slate-400)' : 'var(--slate-200)'}"
        >
          <span class="inline-flex items-baseline gap-1">
            <span class="text-[10px] text-(--slate-500) font-mono shrink-0">{m.home.readout.browserTag}</span>
            <span>{r.compare.browser}</span>
          </span>
          <span class="text-(--slate-600) mx-1">↔</span>
          <span class="inline-flex items-baseline gap-1">
            <span class="text-[10px] text-(--slate-500) font-mono shrink-0">{m.home.readout.ipTag}</span>
            <span>{r.compare.ip}</span>
          </span>
        </span>
      {:else if r.href}
        <a
          href={r.href}
          aria-label={`${r.label} ${displayValue}`}
          onclick={() => {
            const to = specialistToolFromHref(r.href);
            if (to) trackEvent('tool-open', { from: 'home', to, source: 'readout' });
          }}
          class="group inline-flex items-center justify-end gap-1.5 text-sm leading-snug transition-colors {r.state === 'leak'
            ? 'font-medium underline decoration-red-400/50 underline-offset-4 hover:text-(--radar-400)'
            : r.state === 'unknown'
              ? 'underline decoration-dashed decoration-slate-600 underline-offset-4 hover:text-(--radar-400)'
              : 'hover:text-(--radar-400)'}"
          style="color:{r.state === 'leak' ? 'var(--leak)' : r.state === 'unknown' ? 'var(--slate-400)' : 'var(--slate-200)'}"
        >
          <span>{displayValue}</span>
          <Icon
            name={r.state === 'leak' ? 'arrow-right' : 'chevron-right'}
            class="text-[10px] shrink-0 transition-transform group-hover:translate-x-0.5 {r.state === 'leak'
              ? 'opacity-80'
              : 'text-(--slate-500) group-hover:text-(--radar-400)'}"
          />
        </a>
      {:else}
        <span
          class="text-sm tnum"
          style="color:{r.state === 'leak' ? 'var(--leak)' : r.state === 'contradiction' ? 'var(--warn)' : r.state === 'unknown' || r.key === 'hardware' ? 'var(--slate-400)' : 'var(--slate-200)'}"
        >{displayValue}</span>
      {/if}
    </div>
  </div>
{/snippet}

<div class="glass-card rounded-xl h-full flex flex-col" class:scan-focus={active}>
  <header class="px-6 py-4 border-b border-slate-800/90 flex items-center justify-between gap-2">
    <div class="flex items-center gap-2.5 min-w-0">
      <Icon name={icon} class="text-(--slate-400) text-sm shrink-0" />
      <p class="text-sm font-semibold text-white tracking-wide truncate">{title}</p>
    </div>
    <div class="flex items-center gap-2.5 shrink-0">
      {#if headerNote && !isScanning && hasAnyRows}
        <span class="text-[11px] font-mono text-(--slate-500)" data-nosnippet>{headerNote}</span>
      {/if}
      {#if hasSummary && !isScanning && hasAnyRows}
        <button
          type="button"
          aria-expanded={detailsOpen}
          onclick={() => (detailsOpen = !detailsOpen)}
          class="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-(--slate-400) hover:text-(--slate-200) hover:bg-white/5 transition-colors cursor-pointer"
          data-nosnippet
        >
          <span>{detailsOpen ? m.home.readout.detailsCollapse : m.home.readout.detailsExpand}</span>
          <Icon name="chevron-down" class="text-[9px] transition-transform {detailsOpen ? 'rotate-180' : ''}" />
        </button>
      {/if}
      <span class="dot" style="background:{channelStateVar(cardState)}; --_soft:{channelStateSoft(cardState)}"></span>
    </div>
  </header>

  <div class="px-6 py-4 flex-1">
    {#if isScanning && !settled}
      <div class="space-y-3.5">
        {#each Array(skeletonRows) as _}
          <div class="flex items-center justify-between">
            <div class="h-3.5 w-16 bg-slate-800 rounded animate-pulse"></div>
            <div class="h-3.5 w-20 bg-slate-800/60 rounded animate-pulse"></div>
          </div>
        {/each}
      </div>
    {:else if !hasAnyRows}
      <div class="text-sm text-(--slate-500)" data-nosnippet>{m.common.idle}</div>
    {:else}
      <div class:scan-settle={settled} data-nosnippet>
        {#if hasSummary && !detailsOpen}
          <div class="space-y-3">
            {#each summaryRows as r}
              {@render rowItem(r)}
            {/each}
          </div>
        {:else}
          {#if rows.length > 0}
            <div class="space-y-3">
              {#each rows as r}
                {@render rowItem(r)}
              {/each}
            </div>
          {/if}
          {#if secondaryRows.length > 0}
            <div class="space-y-3 {rows.length > 0 ? 'mt-3.5 pt-3.5 border-t border-slate-800' : ''}">
              {#each secondaryRows as r}
                {@render rowItem(r)}
              {/each}
            </div>
          {/if}
        {/if}
      </div>
    {/if}
  </div>
</div>
