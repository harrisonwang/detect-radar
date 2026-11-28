<script lang="ts">
  import { getMessages, type Locale } from '../../i18n';
  import { maskIP } from '../../lib/ipDisplay';
  import { stateSoft, stateVar } from '../../lib/report';
  import { sortSnapshots, type HistorySortKey, type ScanSnapshot } from '../../lib/scanHistory';

  interface Props {
    locale?: Locale;
    open: boolean;
    history: ScanSnapshot[];
    currentScanId?: string;
    revealed?: boolean;
    onClose: () => void;
    onRemove: (id: string) => void;
    onClear: () => void;
  }

  let {
    locale = 'zh-CN',
    open,
    history,
    currentScanId = '',
    revealed = true,
    onClose,
    onRemove,
    onClear,
  }: Props = $props();

  let m = $derived(getMessages(locale));
  let h = $derived(m.home.history);

  let sortBy = $state<HistorySortKey>('best');
  let sorted = $derived(sortSnapshots(history, sortBy));

  function flag(code?: string): string {
    if (!code || code.length !== 2) return '';
    const cc = code.toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc)) return '';
    return String.fromCodePoint(...[...cc].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65));
  }

  function formatAgo(ts: number): string {
    const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
    if (diffSec < 45) return h.justNow;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return h.minsAgo(mins);
    const hours = Math.floor(mins / 60);
    if (hours < 24) return h.hoursAgo(hours);
    return h.daysAgo(Math.floor(hours / 24));
  }

  function leakLabels(s: ScanSnapshot): string[] {
    const out: string[] = [];
    if (s.leaks.dns === 'leak') out.push(h.leakItem('DNS'));
    if (s.leaks.webrtc === 'leak') out.push(h.leakItem('WebRTC'));
    if (s.leaks.ipv6 === 'leak') out.push(h.leakItem('IPv6'));
    return out;
  }

  function riskLabel(level: string): string {
    return m.home.riskLevel[level as keyof typeof m.home.riskLevel] ?? level;
  }

  function usageLabel(t: ScanSnapshot['ipType']): string {
    return m.common.usageType[t] ?? t;
  }
</script>

{#if open}
  <div
    class="history-backdrop"
    role="presentation"
    onclick={(e) => {
      if (e.target === e.currentTarget) onClose();
    }}
  >
    <div
      class="history-modal"
      role="dialog"
      aria-modal="true"
      aria-label={h.boardTitle}
    >
      <header class="history-modal-head">
        <div class="min-w-0">
          <p class="text-sm sm:text-base font-semibold text-white">{h.boardTitle}</p>
          <p class="text-xs text-(--slate-500) mt-0.5">{h.boardPrivacy}</p>
        </div>
        <button
          type="button"
          class="tc-icon-close shrink-0"
          aria-label={h.close}
          onclick={onClose}
        >
          <i class="fa-solid fa-xmark text-sm" aria-hidden="true"></i>
        </button>
      </header>

      <div class="history-toolbar">
        <div class="inline-flex items-center gap-0.5 rounded-lg border border-white/10 bg-slate-950/75 p-0.5" role="tablist">
          {#each ([
            ['best', h.sortBest],
            ['latest', h.sortLatest],
          ] as const) as [key, label]}
            <button
              type="button"
              role="tab"
              aria-selected={sortBy === key}
              onclick={() => (sortBy = key)}
              class="px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap transition-colors cursor-pointer {sortBy === key
                ? 'bg-slate-800 text-white'
                : 'text-(--slate-400) hover:text-slate-200'}"
            >{label}</button>
          {/each}
        </div>

        {#if history.length > 0}
          <button
            type="button"
            onclick={onClear}
            class="ml-auto text-xs text-(--slate-500) hover:text-(--leak) transition-colors cursor-pointer whitespace-nowrap"
          >{h.clearAll}</button>
        {/if}
      </div>

      <div class="history-list">
        {#if sorted.length === 0}
          <p class="text-xs text-(--slate-500) py-8 text-center">{h.empty}</p>
        {:else}
          {#each sorted as item, idx (item.id)}
            {@const leaks = leakLabels(item)}
            {@const isCurrent = item.id === currentScanId}
            {@const isBest = sortBy === 'best' && idx === 0 && sorted.length >= 2 && leaks.length === 0 && item.verdictState !== 'leak'}
            <div class="history-row" class:is-current={isCurrent}>
              <div class="history-row-main">
                <div class="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                  <span
                    class="dot shrink-0"
                    style="background:{stateVar(item.verdictState)}; --_soft:{stateSoft(item.verdictState)}"
                  ></span>
                  <span class="text-sm font-medium text-white break-words">
                    {#if flag(item.countryCode)}<span class="mr-1 emoji">{flag(item.countryCode)}</span>{/if}{item.geo}{item.org && item.org !== '—' ? ` · ${item.org}` : ''}
                  </span>
                  <span class="font-mono text-xs text-(--slate-400) break-all">
                    {revealed ? item.ip : maskIP(item.ip)}
                  </span>
                  {#if isCurrent}
                    <span class="history-chip">{h.currentBadge}</span>
                  {/if}
                  {#if isBest}
                    <span class="history-chip is-sig">{h.bestBadge}</span>
                  {/if}
                </div>

                <div class="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1.5 text-xs text-(--slate-400)">
                  <span>{usageLabel(item.ipType)}</span>
                  <span class="text-(--slate-600)">·</span>
                  <span>{h.riskText(riskLabel(item.riskLevel))}</span>
                  <span class="text-(--slate-600)">·</span>
                  {#if leaks.length > 0}
                    <span style="color:var(--leak)">{leaks.join(locale === 'en' ? ', ' : '、')}</span>
                  {:else}
                    <span>{h.noLeaks}</span>
                  {/if}
                  {#if item.rttMinMS != null}
                    <span class="text-(--slate-600)">·</span>
                    <span class="font-mono tnum">{h.rttLabel(item.rttMinMS.toFixed(0))}</span>
                  {/if}
                </div>
              </div>

              <div class="history-row-side">
                <span class="text-[11px] font-mono text-(--slate-500) whitespace-nowrap">{formatAgo(item.ts)}</span>
                <button
                  type="button"
                  class="tc-icon-close"
                  aria-label={h.deleteItem}
                  title={h.deleteItem}
                  onclick={() => onRemove(item.id)}
                >
                  <i class="fa-solid fa-xmark text-xs" aria-hidden="true"></i>
                </button>
              </div>
            </div>
          {/each}
        {/if}
      </div>
    </div>
  </div>
{/if}
