<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from '../Icon.svelte';

  interface Props {
    mode: 'result' | 'waiting' | 'testing';
    cardLabel?: string;
    statusTitle?: string;
    verdictColor?: string;
    verdictSoft?: string;
    busy?: boolean;
    note?: string;
    extraNote?: string;
    rescanLabel?: string;
    rescanTitle?: string;
    onRescan?: () => void;
    mobileCompare?: {
      label: string;
      summary: string | null;
      previousTitle?: string;
      improved?: boolean;
      currentTitle: string;
      changeText: string;
    } | null;
    waitingTitle?: string;
    waitingDesc?: string;
    testingTitle?: string;
    testingDesc?: string;
    startLabel?: string;
    onStart?: () => void;
    actions?: Snippet;
  }

  let {
    mode,
    cardLabel = '',
    statusTitle = '',
    verdictColor = 'var(--sig)',
    verdictSoft = 'var(--sig-soft)',
    busy = false,
    note = '',
    extraNote = '',
    rescanLabel = '',
    rescanTitle = '',
    onRescan,
    mobileCompare = null,
    waitingTitle = '',
    waitingDesc = '',
    testingTitle = '',
    testingDesc = '',
    startLabel = '',
    onStart,
    actions,
  }: Props = $props();
</script>

{#if mode === 'result'}
  <header class="diagnosis" style:--verdict-color={verdictColor} style:--verdict-soft={verdictSoft}>
    <div class="flex items-start justify-between gap-3">
      <div class="min-w-0 flex-1">
        <p class="card-label">{cardLabel}</p>
        <p class="verdict-title">
          <span class="dot" class:loading-dot={busy} aria-hidden="true"></span>{statusTitle}
        </p>
      </div>
      {#if onRescan}
        <button
          type="button"
          onclick={onRescan}
          disabled={busy}
          class="inline-flex items-center gap-1.5 min-h-8 px-2.5 py-1 rounded-lg border border-white/10 bg-slate-900/75 text-xs font-medium text-(--slate-300) hover:text-white hover:border-white/25 transition-colors cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
          title={rescanTitle}
        >
          <Icon name="rotate-right" class={`text-[11px]${busy ? ' motion-safe:animate-spin' : ''}`} />
          <span class="whitespace-nowrap">{rescanLabel}</span>
        </button>
      {/if}
    </div>
    {#if note}<p class="diagnosis-note">{note}</p>{/if}
    {#if extraNote}<p class="diagnosis-note mtu-corroboration">{extraNote}</p>{/if}
    {#if mobileCompare}
      <p class="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-(--slate-400) lg:hidden">
        <Icon name="arrow-right-arrow-left" class="text-[10px]" />
        <span>{mobileCompare.label}</span>
        {#if mobileCompare.summary}
          <span class="text-(--slate-200) font-medium">{mobileCompare.summary}</span>
        {:else if mobileCompare.previousTitle}
          {#if mobileCompare.improved}
            <s>{mobileCompare.previousTitle}</s>
          {:else}
            <span>{mobileCompare.previousTitle}</span>
          {/if}
          <Icon name="arrow-right" class="text-[9px]" />
          <strong style:color={verdictColor}>{mobileCompare.currentTitle}</strong>
        {:else}
          <span class="text-(--slate-200)">{mobileCompare.changeText}</span>
        {/if}
      </p>
    {/if}
    {#if actions}{@render actions()}{/if}
  </header>
{:else if mode === 'waiting'}
  <header class="diagnosis">
    <p class="verdict-title"><span class="dot" aria-hidden="true"></span>{waitingTitle}</p>
    <p class="diagnosis-note">{waitingDesc}</p>
    {#if onStart}
      <button
        type="button"
        onclick={onStart}
        class="mt-3 text-sm px-3.5 py-1.5 rounded-lg transition-colors cursor-pointer"
        style="color:var(--radar-400); background:var(--sig-soft)"
      >{startLabel}</button>
    {/if}
  </header>
{:else}
  <header class="diagnosis">
    <p class="verdict-title"><span class="dot loading-dot" aria-hidden="true"></span>{testingTitle}</p>
    <p class="diagnosis-note">{testingDesc}</p>
  </header>
{/if}
