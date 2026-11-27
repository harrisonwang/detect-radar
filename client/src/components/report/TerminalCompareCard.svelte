<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import { formatCompareLocation, formatCompareOperator, formatCompareUsageType } from '../../lib/comparePresentation';
  import { maskIP } from '../../lib/ipDisplay';
  import type { CompareEndpoint, CompareSession, CompareState, CompareUIStatus } from '../../lib/types';

  interface Props {
    locale?: Locale;
    status: CompareUIStatus;
    session?: CompareSession | null;
    compareUrl?: string;
    remainingSec?: number;
    error?: string | null;
    revealed?: boolean;
    onRefresh?: () => void;
    onClose?: () => void;
    onCopyFeedback?: (message: string) => void;
  }

  let {
    locale = 'zh-CN',
    status,
    session = null,
    compareUrl = '',
    remainingSec = 0,
    error = null,
    revealed = true,
    onRefresh,
    onClose,
    onCopyFeedback,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let tc = $derived(m.home.identity.terminalCompare);

  const defaultOS = (): 'unix' | 'windows' => {
    if (typeof navigator === 'undefined') return 'unix';
    return /Windows/i.test(navigator.userAgent || '') ? 'windows' : 'unix';
  };

  let cmdOS = $state<'unix' | 'windows'>(defaultOS());
  let copied = $state(false);
  let copiedTimer: number | null = null;

  let displayCommand = $derived(
    compareUrl ? `${cmdOS === 'windows' ? 'curl.exe' : 'curl'} -s ${compareUrl}` : '',
  );

  function formatCountdown(sec: number): string {
    const safe = Math.max(0, Math.floor(sec));
    const min = Math.floor(safe / 60);
    const rem = safe % 60;
    return `${min}:${String(rem).padStart(2, '0')}`;
  }

  function stateDotColor(state: CompareState): { color: string; soft: string } {
    switch (state) {
      case 'same_ip':
        return { color: 'var(--sig)', soft: 'var(--sig-soft)' };
      case 'different_exit':
        return { color: 'var(--leak)', soft: 'var(--leak-soft)' };
      default:
        return { color: 'var(--unknown)', soft: 'var(--unknown-soft)' };
    }
  }

  function formatEndpointNetwork(ep: CompareEndpoint): string {
    const loc = formatCompareLocation(ep, locale);
    const op = formatCompareOperator(ep, locale);
    const asn = ep.asn ? ` (${ep.asn})` : '';
    return `${loc} · ${op}${asn}`;
  }

  function formatEndpointMeta(ep: CompareEndpoint): string {
    const parts = [formatCompareUsageType(ep, locale)];
    if (ep.connection?.est_mtu) {
      parts.push(tc.mtuLabel(ep.connection.est_mtu));
    }
    return parts.join(' · ');
  }

  async function copyCommand() {
    if (!displayCommand) return;
    try {
      await navigator.clipboard.writeText(displayCommand);
      copied = true;
      if (copiedTimer !== null) window.clearTimeout(copiedTimer);
      copiedTimer = window.setTimeout(() => {
        copied = false;
      }, 1600);
      onCopyFeedback?.(tc.commandCopied);
    } catch {
      onCopyFeedback?.(m.common.copyFailedShort);
    }
  }
</script>

<section class="glass-card rounded-xl p-5 sm:px-6 scan-settle" aria-live="polite" aria-label={tc.title}>
  <header class="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-slate-800">
    <div class="flex items-center gap-2.5 min-w-0">
      {#if status === 'completed' && session?.comparison}
        {@const pal = stateDotColor(session.comparison.state)}
        {@const reasonKey = session.comparison.reason as keyof typeof tc.verdict}
        <span class="dot" style="background:{pal.color}; --_soft:{pal.soft}"></span>
        <p class="text-sm font-semibold text-white tracking-wide">
          {tc.verdict[reasonKey] ?? tc.verdict.missing_endpoint}
        </p>
      {:else}
        <i class="fa-solid fa-terminal text-(--slate-400) text-xs" aria-hidden="true"></i>
        <p class="text-sm font-semibold text-white tracking-wide">{tc.title}</p>
        {#if status === 'waiting' && remainingSec > 0}
          <span class="text-xs font-mono tnum text-(--slate-500)">{formatCountdown(remainingSec)}</span>
        {/if}
      {/if}
    </div>

    <div class="flex items-center gap-3 shrink-0">
      {#if status === 'completed' && onRefresh}
        <button
          type="button"
          onclick={() => onRefresh?.()}
          class="text-xs text-(--slate-400) hover:text-white transition-colors cursor-pointer"
        >{tc.recompare}</button>
      {/if}
      {#if onClose}
        <button
          type="button"
          onclick={() => onClose?.()}
          aria-label={tc.close}
          class="w-6 h-6 inline-flex items-center justify-center rounded-md text-(--slate-400) hover:text-white hover:bg-white/8 transition-colors cursor-pointer"
        >
          <i class="fa-solid fa-xmark text-xs" aria-hidden="true"></i>
        </button>
      {/if}
    </div>
  </header>

  {#if status === 'creating'}
    <div class="pt-4 flex items-center gap-2.5 text-xs text-(--slate-400)">
      <span class="dot animate-pulse" style="background:var(--unknown); --_soft:var(--unknown-soft)"></span>
      <span>{tc.creating}</span>
    </div>
  {:else if status === 'waiting' && displayCommand}
    <div class="pt-3.5">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <p class="text-xs text-(--slate-400) leading-relaxed">{tc.instruction}</p>
        <div
          class="inline-flex items-center gap-0.5 rounded-md border border-white/10 bg-slate-950/60 p-0.5 shrink-0"
          role="group"
          aria-label={tc.osSwitchAria}
        >
          {#each ([['unix', tc.osUnix], ['windows', tc.osWindows]] as const) as [key, label]}
            <button
              type="button"
              onclick={() => {
                cmdOS = key;
                copied = false;
              }}
              class="px-2 py-0.5 rounded text-[11px] font-mono transition-colors cursor-pointer {cmdOS === key
                ? 'bg-slate-800 text-white'
                : 'text-(--slate-400) hover:text-slate-200'}"
            >{label}</button>
          {/each}
        </div>
      </div>

      <button
        type="button"
        class="tc-cmd-bar"
        onclick={copyCommand}
        title={tc.copyCommand}
      >
        <code>{displayCommand}</code>
        <span class="tc-copy-chip">
          <i class="{copied ? 'fa-solid fa-check' : 'fa-regular fa-copy'} text-[11px]" aria-hidden="true"></i>
          <span>{copied ? tc.copiedShort : tc.copyCommand}</span>
        </span>
      </button>

      <div class="mt-2.5 flex items-center gap-2 text-xs text-(--slate-500)">
        <span class="dot animate-pulse" style="background:var(--unknown); --_soft:var(--unknown-soft)"></span>
        <span>{tc.waiting}</span>
      </div>
    </div>
  {:else if status === 'completed' && session?.terminal && session.comparison}
    {@const diff = session.comparison}
    {@const reasonKey = diff.reason as keyof typeof tc.hint}
    {@const baseHint = tc.hint[reasonKey] ?? ''}
    {@const fullHint = diff.mtu_asymmetry && diff.browser_est_mtu && diff.terminal_est_mtu
      ? `${baseHint}${tc.mtuDiffSuffix(diff.browser_est_mtu, diff.terminal_est_mtu)}`
      : baseHint}
    {@const isDiff = diff.state === 'different_exit'}
    {@const netDiffers = isDiff && (!diff.same_region || !diff.same_asn)}

    <div class="pt-3 min-w-0">
      <div class="tc-diff-grid tc-diff-head">
        <span>{tc.colSide}</span>
        <span>{tc.colIP}</span>
        <span>{tc.colNetwork}</span>
        <span>{tc.colMeta}</span>
      </div>

      <div class="tc-diff-grid tc-diff-row">
        <span class="tc-side-label">{tc.browserLabel}</span>
        <span class="tc-ip text-(--slate-200)">{revealed ? session.browser.ip : maskIP(session.browser.ip)}</span>
        <span class="tc-network text-(--slate-300)">{formatEndpointNetwork(session.browser)}</span>
        <span class="tc-meta text-(--slate-400)">{formatEndpointMeta(session.browser)}</span>
      </div>

      <div class="tc-diff-grid tc-diff-row">
        <span class="tc-side-label">{tc.terminalLabel}</span>
        <span
          class="tc-ip"
          style={isDiff ? 'color:var(--leak)' : !diff.same_ip ? 'color:#ffffff' : 'color:var(--slate-300)'}
        >{revealed ? session.terminal.ip : maskIP(session.terminal.ip)}</span>
        <span
          class="tc-network"
          style={netDiffers ? 'color:var(--leak)' : 'color:var(--slate-300)'}
        >{formatEndpointNetwork(session.terminal)}</span>
        <span
          class="tc-meta"
          style={diff.mtu_asymmetry ? 'color:var(--slate-200)' : 'color:var(--slate-400)'}
        >{formatEndpointMeta(session.terminal)}</span>
      </div>

      {#if fullHint}
        <p class="mt-3 pt-2.5 border-t border-slate-800/80 text-xs text-(--slate-400) leading-relaxed">
          {fullHint}
        </p>
      {/if}
    </div>
  {:else if status === 'expired' || status === 'error'}
    <div class="pt-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-(--slate-400)">
      <span>{status === 'expired' ? tc.expired : (error ?? tc.failed)}</span>
      {#if onRefresh}
        <button
          type="button"
          onclick={() => onRefresh?.()}
          class="tc-copy-chip"
        >{tc.retry}</button>
      {/if}
    </div>
  {/if}
</section>
