<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import type { CompareCmdMode, CompareCmdOS } from '../../lib/compareCommand';
  import type { CompareUIStatus } from '../../lib/types';
  import Icon from '../Icon.svelte';

  interface Props {
    locale?: Locale;
    status: CompareUIStatus;
    command: string;
    autoCopied?: boolean;
    copiedFeedback?: boolean;
    remainingSec?: number;
    cmdOS?: CompareCmdOS;
    cmdMode?: CompareCmdMode;
    scriptSourceUrl?: string;
    completedLabel?: string;
    showIdleCopyIcon?: boolean;
    onStart: () => void;
    onClose: () => void;
    onCopyCommand: () => void;
    onChangeOS: (os: CompareCmdOS) => void;
    onChangeMode?: (mode: CompareCmdMode) => void;
  }

  let {
    locale = 'zh-CN',
    status,
    command,
    autoCopied = false,
    copiedFeedback = false,
    remainingSec = 0,
    cmdOS = 'unix',
    cmdMode = 'basic',
    scriptSourceUrl = '',
    completedLabel = '',
    showIdleCopyIcon = false,
    onStart,
    onClose,
    onCopyCommand,
    onChangeOS,
    onChangeMode,
  }: Props = $props();

  let tcCopy = $derived(getMessages(locale).home.identity.terminalCompare);
  let cmdPopoverOpen = $state(false);
  let popoverAbove = $state(false);
  let anchorEl = $state<HTMLDivElement | null>(null);

  function updatePopoverPlacement() {
    if (!anchorEl || typeof window === 'undefined') return;
    const rect = anchorEl.getBoundingClientRect();
    popoverAbove = window.innerHeight - rect.bottom < 250 && rect.top > 250;
  }

  $effect(() => {
    if (status !== 'waiting') {
      cmdPopoverOpen = false;
    } else if (command) {
      cmdPopoverOpen = true;
      updatePopoverPlacement();
    }
  });

  function formatCountdown(sec: number): string {
    const safe = Math.max(0, Math.floor(sec));
    const min = Math.floor(safe / 60);
    const rem = safe % 60;
    return `${min}:${String(rem).padStart(2, '0')}`;
  }

  let osGuideText = $derived.by(() => {
    if (cmdOS === 'windows') {
      if (onChangeMode && cmdMode === 'ai') {
        return `${tcCopy.osGuideWindowsPs} · ${tcCopy.osGuideScriptSafe}`;
      }
      return tcCopy.osGuideWindowsCmd;
    }
    if (onChangeMode && cmdMode === 'ai') {
      return `${tcCopy.osGuideUnix} · ${tcCopy.osGuideScriptSafe}`;
    }
    return tcCopy.osGuideUnix;
  });
</script>

<svelte:window
  onclick={(e) => {
    const target = e.target as Node;
    if (cmdPopoverOpen && anchorEl && !anchorEl.contains(target)) {
      cmdPopoverOpen = false;
    }
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape' && cmdPopoverOpen) {
      cmdPopoverOpen = false;
    }
  }}
/>

<div
  class="tc-anchor"
  class:is-idle={status === 'idle'}
  class:is-mobile-hidden={status === 'idle'}
  bind:this={anchorEl}
>
  {#if status === 'creating'}
    <div class="tc-charm is-listening" role="status" aria-live="polite">
      <span class="tc-sonar-dot" aria-hidden="true"></span>
      <span>{tcCopy.creating}</span>
    </div>
  {:else if status === 'waiting'}
    <div class="tc-listening-group" role="status" aria-live="polite">
      <button
        type="button"
        class="tc-listening-trigger"
        aria-expanded={cmdPopoverOpen}
        onclick={(e) => {
          e.stopPropagation();
          cmdPopoverOpen = !cmdPopoverOpen;
          if (cmdPopoverOpen) updatePopoverPlacement();
        }}
      >
        <span class="tc-sonar-dot" aria-hidden="true"></span>
        <span class="hidden sm:inline">
          {autoCopied ? tcCopy.listeningCopied : tcCopy.listeningManual}
        </span>
        <span class="sm:hidden">
          {autoCopied ? tcCopy.listeningCopiedCompact : tcCopy.listeningManualCompact}
        </span>
        {#if remainingSec > 0}
          <span class="font-mono tnum text-[11px] text-(--slate-400)">{formatCountdown(remainingSec)}</span>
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
        onclick={() => onClose()}
      >
        <Icon name="xmark" class="text-[11px]" />
      </button>
    </div>

    {#if cmdPopoverOpen && command}
      <div class="tc-cmd-popover" class:is-above={popoverAbove} role="dialog" aria-label={tcCopy.trigger}>
        <div class="flex items-center justify-between gap-2 mb-2">
          <span class="text-[11px] text-(--slate-400)">
            {autoCopied ? tcCopy.popoverHintCopied : tcCopy.popoverHintManual}
          </span>
          <div
            class="inline-flex items-center gap-0.5 rounded-md border border-white/10 bg-slate-950/80 p-0.5 shrink-0"
            role="group"
            aria-label={tcCopy.osSwitchAria}
          >
            {#each ([['unix', tcCopy.osUnix], ['windows', tcCopy.osWindows]] as const) as [key, label]}
              <button
                type="button"
                onclick={(e) => {
                  e.stopPropagation();
                  onChangeOS(key);
                }}
                class="px-1.5 py-0.5 rounded text-[10px] font-mono transition-colors cursor-pointer {cmdOS === key
                  ? 'bg-slate-800 text-white'
                  : 'text-(--slate-500) hover:text-slate-200'}"
              >{label}</button>
            {/each}
          </div>
        </div>

        {#if onChangeMode}
          <div class="tc-mode-grid" role="group" aria-label={tcCopy.modeSwitchAria}>
            {#each ([
              ['basic', tcCopy.modeBasic, tcCopy.modeBasicDesc],
              ['ai', tcCopy.modeAI, tcCopy.modeAIDesc],
            ] as const) as [key, label, desc]}
              <button
                type="button"
                class="tc-mode-card"
                class:is-active={cmdMode === key}
                onclick={(e) => {
                  e.stopPropagation();
                  onChangeMode(key);
                }}
              >
                <span class="tc-mode-title">{label}</span>
                <span class="tc-mode-desc">{desc}</span>
              </button>
            {/each}
          </div>
        {/if}

        <button
          type="button"
          class="tc-popover-cmd"
          onclick={() => onCopyCommand()}
          title={tcCopy.copyCommand}
        >
          <code>{command}</code>
          <span class="tc-popover-copy">
            <Icon name={copiedFeedback ? 'check' : 'copy'} class="text-[10px]" />
            <span>{copiedFeedback ? tcCopy.copiedShort : tcCopy.copyCommand}</span>
          </span>
        </button>

        {#if onChangeMode}
          <div class="tc-popover-foot">
            <span>{osGuideText}</span>
            {#if cmdMode === 'ai' && scriptSourceUrl}
              <a
                href={scriptSourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="tc-popover-link"
              >
                <span>{tcCopy.viewScript}</span>
                <Icon name="arrow-up-right-from-square" class="text-[9px]" />
              </a>
            {/if}
          </div>
        {:else}
          <p class="tc-os-guide">{osGuideText}</p>
        {/if}
      </div>
    {/if}
  {:else if status === 'completed'}
    {#if completedLabel}
      <div class="tc-listening-group">
        <button
          type="button"
          class="tc-listening-trigger"
          onclick={() => onStart()}
          title={tcCopy.recompare}
        >
          <span class="tc-charm-prompt" aria-hidden="true">&gt;_</span>
          <span>{completedLabel}</span>
          <Icon name="rotate-right" class="text-[10px] text-(--slate-400)" />
        </button>
        <button
          type="button"
          class="tc-listening-close"
          aria-label={tcCopy.close}
          onclick={() => onClose()}
        >
          <Icon name="xmark" class="text-[11px]" />
        </button>
      </div>
    {:else}
      <div class="flex items-center gap-1.5">
        <button
          type="button"
          class="tc-subtle-btn"
          onclick={() => onStart()}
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
          onclick={() => onClose()}
        >
          <Icon name="xmark" class="text-xs" />
        </button>
      </div>
    {/if}
  {:else if status === 'expired' || status === 'error'}
    <div class="flex items-center gap-1.5">
      <button
        type="button"
        class="tc-charm"
        onclick={() => onStart()}
      >
        <Icon name="rotate-right" class="text-[10px] text-(--slate-400)" />
        <span>{status === 'expired' ? tcCopy.expiredShort : tcCopy.failedShort}</span>
      </button>
      <button
        type="button"
        class="tc-icon-close"
        aria-label={tcCopy.close}
        onclick={() => onClose()}
      >
        <Icon name="xmark" class="text-xs" />
      </button>
    </div>
  {:else}
    <button
      type="button"
      class="tc-charm"
      title={tcCopy.charmTooltip}
      onclick={() => onStart()}
    >
      <span class="tc-charm-prompt" aria-hidden="true">&gt;_</span>
      <span>{tcCopy.trigger}</span>
      {#if showIdleCopyIcon}
        <Icon name="copy" class="text-[11px] text-(--slate-400) ml-0.5 hidden sm:inline-block" />
      {/if}
    </button>
  {/if}
</div>
