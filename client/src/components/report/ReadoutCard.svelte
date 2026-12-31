<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import type { ReadoutRow } from '../../lib/report';
  import { displayIPsInText } from '../../lib/ipDisplay';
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
    headerNote?: string;
    isScanning?: boolean;
    revealed?: boolean;
    settled?: boolean;
    pendingRowKey?: string | null;
    pendingText?: string;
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
    headerNote,
    isScanning = false,
    revealed = true,
    settled = false,
    pendingRowKey = null,
    pendingText = '',
    active = false,
    skeletonRows = 3,
  }: Props = $props();
  let m = $derived(getMessages(locale));
  let detailsOpen = $state(false);
  let hasSummary = $derived(summaryRows.length > 0);
  let hasAnyRows = $derived(summaryRows.length > 0 || rows.length > 0 || secondaryRows.length > 0);

  function splitReadoutValue(text: string): { head: string; tail: string } {
    const idx = text.indexOf(' · ');
    if (idx < 0) return { head: text, tail: '' };
    return { head: text.slice(0, idx), tail: text.slice(idx + 3) };
  }
</script>

{#snippet rowItem(r: ReadoutRow)}
  {@const displayValue = displayIPsInText(r.value, revealed)}
  {@const parts = r.key === 'locale' ? { head: displayValue, tail: '' } : splitReadoutValue(displayValue)}
  <div class="flex items-center gap-2.5">
    <span class="text-sm text-(--text-muted) shrink-0">{r.label}</span>
    <div class="text-right flex-1 min-w-0 wrap-anywhere flex items-center justify-end gap-2">
      {#if pendingRowKey && r.key === pendingRowKey}
        <span class="inline-flex items-center justify-end gap-1.5 text-xs font-mono text-(--text-muted) motion-safe:animate-pulse">
          <Icon name="spinner" class="text-[11px] text-(--accent) motion-safe:animate-spin shrink-0" />
          <span>{pendingText || displayValue}</span>
        </span>
      {:else if r.compare}
        <span
          class="ro-compare text-sm"
          data-state={r.state}
          style="color:{r.state === 'contradiction' ? 'var(--warn)' : r.state === 'unknown' ? 'var(--text-muted)' : 'var(--text-primary)'}"
        >
          <span class="inline-flex items-baseline gap-1">
            <span class="text-[10px] text-(--text-dim) font-mono shrink-0">{m.home.readout.browserTag}</span>
            <span class="ro-compare-val">{r.compare.browser}</span>
          </span>
          <span class="ro-compare-arrow text-(--text-faint) mx-1">↔</span>
          <span class="inline-flex items-baseline gap-1">
            <span class="text-[10px] text-(--text-dim) font-mono shrink-0">{m.home.readout.ipTag}</span>
            <span class="ro-compare-val">{r.compare.ip}</span>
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
          class="ro-val group py-1.5 -my-1 inline-flex items-center justify-end gap-1.5 text-sm leading-snug transition-colors hover:text-(--accent) {r.state === 'leak' ? 'font-medium' : ''}"
          data-state={r.state}
          style="color:{r.state === 'leak' ? 'var(--leak)' : r.state === 'unknown' ? 'var(--text-muted)' : 'var(--text-primary)'}"
        >
          <span><span class="ro-head">{parts.head}</span>{#if parts.tail}<span class="ro-sep" aria-hidden="true"> · </span><span class="ro-tail">{parts.tail}</span>{/if}</span>
          <Icon
            name="chevron-right"
            class="ro-chevron text-[10px] shrink-0 transition-transform group-hover:translate-x-0.5 {r.state === 'leak'
              ? 'opacity-80'
              : 'text-(--text-dim) group-hover:text-(--accent)'}"
          />
        </a>
      {:else}
        <span
          class="ro-val text-sm tnum"
          data-state={r.state}
          data-muted={r.key === 'hardware' ? 'true' : undefined}
          style="color:{r.state === 'leak' ? 'var(--leak)' : r.state === 'contradiction' ? 'var(--warn)' : r.state === 'unknown' || r.key === 'hardware' ? 'var(--text-muted)' : 'var(--text-primary)'}"
        ><span class="ro-head">{parts.head}</span>{#if parts.tail}<span class="ro-sep" aria-hidden="true"> · </span><span class="ro-tail">{parts.tail}</span>{/if}</span>
      {/if}
    </div>
  </div>
{/snippet}

<div class="glass-card rounded-xl h-full flex flex-col" class:scan-focus={active}>
  <header class="px-4 sm:px-6 py-4 border-b border-(--border-subtle) flex items-center justify-between gap-2">
    <div class="flex items-center gap-2.5 min-w-0">
      <Icon name={icon} class="text-(--text-muted) text-sm shrink-0" />
      <p class="text-sm font-semibold text-(--text-strong) tracking-wide truncate">{title}</p>
    </div>
    <div class="flex items-center gap-2.5 shrink-0">
      {#if headerNote && !isScanning && hasAnyRows}
        <span class="text-[11px] font-mono text-(--text-muted)" data-nosnippet>{headerNote}</span>
      {/if}
      {#if hasSummary && !isScanning && hasAnyRows}
        <button
          type="button"
          aria-expanded={detailsOpen}
          onclick={() => (detailsOpen = !detailsOpen)}
          class="inline-flex items-center gap-1 min-h-7 rounded px-2 py-0.5 text-[11px] text-(--text-muted) hover:text-(--text-primary) hover:bg-(--bg-hover-subtle) transition-colors cursor-pointer"
          data-nosnippet
        >
          <span>{detailsOpen ? m.home.readout.detailsCollapse : m.home.readout.detailsExpand}</span>
          <Icon name="chevron-down" class="text-[9px] transition-transform {detailsOpen ? 'rotate-180' : ''}" />
        </button>
      {/if}
    </div>
  </header>

  <div class="px-4 sm:px-6 py-4 flex-1">
    {#if isScanning && !settled}
      <div class="space-y-3.5">
        {#each Array(skeletonRows) as _}
          <div class="flex items-center justify-between">
            <div class="h-3.5 w-16 bg-(--bg-hover) rounded animate-pulse"></div>
            <div class="h-3.5 w-20 bg-(--bg-hover) rounded animate-pulse"></div>
          </div>
        {/each}
      </div>
    {:else if !hasAnyRows}
      <div class="text-sm text-(--text-muted)" data-nosnippet>{m.common.idle}</div>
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
            <div class="space-y-3 {rows.length > 0 ? 'mt-3.5 pt-3.5 border-t border-(--border-subtle)' : ''}">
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
